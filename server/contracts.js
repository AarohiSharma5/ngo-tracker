import { EXTERNAL_ORGANISATIONS, ROLES } from './identity.js';
import { ADMIN_CATEGORY, MILESTONE_STATUS, haversineMeters } from './programme-state.js';
import { db } from './store.js';

const VERIFIER_ROLES = ['INDEPENDENT_MONITOR', 'FIELD_OFFICE', 'REGIONAL_CHAPTER'];

/** Field evidence is only accepted inside the programme's working area. */
export function checkGeofence(programme, gps) {
  const distanceMeters = haversineMeters(programme.site, gps);
  return {
    distanceMeters,
    withinGeofence: distanceMeters <= programme.site.geofenceMeters,
    limit: programme.site.geofenceMeters,
  };
}

/**
 * Foreign contribution may not be passed on to another organisation
 * (FCRA 2010 §7, as amended in 2020). The grantee may buy goods and services,
 * but it may not sub-grant, so this is enforced before the money moves rather
 * than discovered in an annual return two years later.
 */
export function fcraTransferCheck(programme, receiver) {
  const foreign = programme.funding.type === 'FOREIGN_FCRA';
  const external = EXTERNAL_ORGANISATIONS.includes(receiver?.role);
  const isSubGrant = receiver?.role === 'IMPLEMENTING_PARTNER' || receiver?.role === 'BENEFICIARY_GROUP';
  return {
    applies: foreign,
    external,
    blocked: foreign && isSubGrant,
    reason: foreign && isSubGrant
      ? `${receiver.name} is a separate organisation. Foreign contribution cannot be transferred to it (FCRA §7).`
      : null,
  };
}

/**
 * The expenditure smart contract. Every condition is evaluated against
 * ledger-derived state, so money reaches a partner or vendor only when the
 * delivery has been independently proven and the donor's conditions still hold.
 */
export function expenditureGate(view, milestoneId, payerId, { claimRef = null, category = null } = {}) {
  const { programme, milestones, totals, balances } = view;
  const index = milestones.findIndex((m) => m.id === milestoneId);
  const milestone = milestones[index];
  if (!milestone) return { allowed: false, checks: [], error: 'Unknown milestone' };

  // Claims are settled in the order they were raised unless one is named.
  const claim = claimRef
    ? milestones[index].claims.find((c) => c.claimRef === claimRef) ?? null
    : milestone.unpaidClaims[0] ?? null;
  const alreadySettled = Boolean(claim) && !milestone.unpaidClaims.some((c) => c.claimRef === claim.claimRef);
  const outstanding = milestone.outstanding;
  const payable = claim ? Math.min(claim.amount, outstanding) : 0;
  const payerBalance = balances[payerId] ?? 0;
  const geoEvidence = milestone.evidence.filter((e) => e.geo?.withinGeofence);
  const verifier = milestone.verification ? db.actor(milestone.verification.verifiedBy) : null;
  const evidenceSubmitters = new Set(milestone.evidence.map((e) => e.submittedBy));
  const payee = claim ? db.actor(claim.raisedBy) : null;

  const spendCategory = category ?? claim?.category ?? null;
  const permitted = [...programme.funding.earmarks, ADMIN_CATEGORY];
  const adminAfter = spendCategory === ADMIN_CATEGORY ? totals.adminSpend + payable : totals.adminSpend;
  const utilisedAfter = totals.utilised + payable;
  const adminPercentAfter = utilisedAfter ? (adminAfter / utilisedAfter) * 100 : 0;
  const fcra = fcraTransferCheck(programme, payee);

  const checks = [
    {
      id: 'NOT_SETTLED',
      label: 'Milestone not already settled',
      ok: milestone.status !== MILESTONE_STATUS.SETTLED && outstanding > 0,
      detail: `₹${outstanding.toLocaleString('en-IN')} of the tranche still open`,
    },
    {
      id: 'SEQUENCE',
      label: 'Previous milestones fully settled',
      ok: milestones.slice(0, index).every((m) => m.status === MILESTONE_STATUS.SETTLED),
      detail: index === 0 ? 'First milestone' : `Checks milestones 1–${index}`,
    },
    {
      id: 'GEOTAG',
      label: 'Geotagged field evidence from inside the programme area',
      ok: geoEvidence.length > 0,
      detail: `${geoEvidence.length} of ${milestone.evidence.length} uploads within ${programme.site.geofenceMeters} m`,
    },
    {
      id: 'MONITORING',
      label: 'Delivery verified by an independent monitor',
      ok: Boolean(verifier) && VERIFIER_ROLES.includes(verifier.role),
      detail: verifier ? `${verifier.name} (${ROLES[verifier.role]?.label})` : 'Not yet verified',
    },
    {
      id: 'SEPARATION',
      label: 'Verifier is independent of whoever filed the evidence',
      ok: Boolean(verifier) && !evidenceSubmitters.has(verifier.id),
      detail: !verifier
        ? 'Awaiting an independent verification'
        : evidenceSubmitters.has(verifier.id)
          ? 'The same identity filed and approved the evidence'
          : 'Separation of duties satisfied',
    },
    {
      id: 'BENEFICIARIES',
      label: 'Beneficiary numbers claimed are backed by verified head count',
      ok: milestone.beneficiariesClaimed === 0 || milestone.beneficiariesClaimed <= Math.round(milestone.beneficiariesVerified * 1.15),
      detail: milestone.beneficiariesClaimed
        ? `${milestone.beneficiariesClaimed.toLocaleString('en-IN')} claimed against ${milestone.beneficiariesVerified.toLocaleString('en-IN')} verified on the ground`
        : 'No head count claimed on this milestone',
    },
    {
      id: 'CLAIM',
      label: 'Unpaid utilisation claim on record, within the tranche ceiling',
      ok: Boolean(claim) && !alreadySettled && claim.amount <= outstanding,
      detail: !claim
        ? 'No utilisation claim submitted'
        : alreadySettled
          ? `${claim.claimRef} has already been settled`
          : `${claim.claimRef} · ₹${claim.amount.toLocaleString('en-IN')} against ₹${outstanding.toLocaleString('en-IN')} still open`,
    },
    {
      id: 'EARMARK',
      label: "Spend falls inside the donor's earmarked purposes",
      ok: Boolean(spendCategory) && permitted.includes(spendCategory),
      detail: spendCategory
        ? `“${spendCategory}” ${permitted.includes(spendCategory) ? 'is' : 'is NOT'} covered by the grant agreement`
        : 'No expenditure category on the claim',
    },
    {
      id: 'ADMIN_CAP',
      label: `Administrative overhead stays within the ${programme.funding.adminCapPercent}% cap`,
      ok: adminPercentAfter <= programme.funding.adminCapPercent + 0.001,
      detail: `${adminPercentAfter.toFixed(1)}% of utilisation would be administrative (${programme.funding.adminCapRule})`,
    },
    {
      id: 'FCRA',
      label: 'Transfer permitted under the foreign contribution rules',
      ok: !fcra.blocked,
      detail: fcra.applies
        ? fcra.blocked
          ? fcra.reason
          : 'Foreign contribution: goods and services only, no onward grants'
        : 'Domestic funds, FCRA restrictions do not apply',
    },
    {
      id: 'FUNDS',
      label: 'Disbursing office actually holds the funds on-chain',
      ok: payerBalance >= payable && payable > 0,
      detail: `Available ₹${payerBalance.toLocaleString('en-IN')} · required ₹${Math.max(payable, 0).toLocaleString('en-IN')}`,
    },
    {
      id: 'BUDGET',
      label: 'Payment stays inside the committed funding',
      ok: totals.utilised + payable <= totals.committed,
      detail: `₹${(totals.utilised + Math.max(payable, 0)).toLocaleString('en-IN')} of ₹${totals.committed.toLocaleString('en-IN')}`,
    },
  ];

  return { allowed: checks.every((c) => c.ok), checks, payable, claim, milestone, category: spendCategory };
}

/**
 * Movement of money between organisations and offices. Funds may only travel
 * to a lower level of the chain, and a funder releasing the next tranche must
 * first see a utilisation certificate for what it already gave.
 */
export function transferGate(view, fromActor, toActor, amount, { milestoneId = null } = {}) {
  const fromTier = ROLES[fromActor?.role]?.tier ?? 9;
  const toTier = ROLES[toActor?.role]?.tier ?? 9;
  const balance = view.balances[fromActor.id] ?? 0;
  const isFunderRelease = fromTier === 0;
  const { totals, milestones, programme } = view;

  const checks = [
    {
      id: 'DIRECTION',
      label: 'Transfer moves down the funding chain',
      ok: toTier > fromTier,
      detail: `${ROLES[fromActor?.role]?.label ?? '?'} → ${ROLES[toActor?.role]?.label ?? '?'}`,
    },
    { id: 'AMOUNT', label: 'Amount is positive', ok: amount > 0, detail: `₹${amount.toLocaleString('en-IN')}` },
    {
      id: 'BALANCE',
      label: 'Sender actually holds this money on the programme ledger',
      ok: balance >= amount,
      detail: `Available ₹${balance.toLocaleString('en-IN')} of ₹${totals.committed.toLocaleString('en-IN')} committed`,
    },
  ];

  if (isFunderRelease) {
    // A funder should not keep pushing tranches into an organisation that has
    // not accounted for the last one.
    const settledWithoutCertificate = milestones.filter(
      (m) => m.status === MILESTONE_STATUS.SETTLED && !m.utilisationCertificate,
    );
    const utilisationOfDisbursed = totals.disbursedByFunder
      ? (totals.utilised / totals.disbursedByFunder) * 100
      : 100;

    checks.push(
      {
        id: 'UTILISATION_CERTIFICATE',
        label: 'Utilisation certificate on record for every settled milestone',
        ok: settledWithoutCertificate.length === 0,
        detail: settledWithoutCertificate.length
          ? `Missing for: ${settledWithoutCertificate.map((m) => m.name).join(', ')}`
          : 'All settled milestones certified',
      },
      {
        id: 'ABSORPTION',
        label: 'At least 70% of the funds already released have been utilised',
        ok: totals.disbursedByFunder === 0 || utilisationOfDisbursed >= 70,
        detail: `₹${totals.utilised.toLocaleString('en-IN')} utilised of ₹${totals.disbursedByFunder.toLocaleString('en-IN')} released (${utilisationOfDisbursed.toFixed(0)}%)`,
      },
      {
        id: 'DESIGNATED_ACCOUNT',
        label:
          programme.funding.type === 'FOREIGN_FCRA'
            ? 'Foreign contribution is going to the designated FCRA account'
            : 'Receiving account is the account named in the grant agreement',
        ok:
          programme.funding.type === 'FOREIGN_FCRA'
            ? Boolean(toActor?.accounts?.fcraDesignated)
            : Boolean(toActor?.accounts?.programmeAccount),
        detail:
          programme.funding.type === 'FOREIGN_FCRA'
            ? toActor?.accounts?.fcraDesignated ?? 'No designated FCRA account on record'
            : toActor?.accounts?.programmeAccount ?? 'No programme account on record',
      },
    );
  }

  if (milestoneId) {
    const milestone = milestones.find((m) => m.id === milestoneId);
    checks.push({
      id: 'TRANCHE_EARNED',
      label: 'Tranche milestone has been verified on the ground',
      ok: Boolean(milestone) && [MILESTONE_STATUS.VERIFIED, MILESTONE_STATUS.SETTLED].includes(milestone.status),
      detail: milestone ? `${milestone.name} is ${milestone.status.toLowerCase().replace(/_/g, ' ')}` : 'Unknown milestone',
    });
  }

  return { allowed: checks.every((c) => c.ok), checks };
}
