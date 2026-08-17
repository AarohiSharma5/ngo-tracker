import { MONEY_TX, TX } from './blockchain.js';

export const MILESTONE_STATUS = {
  PENDING: 'PENDING',
  EVIDENCE_SUBMITTED: 'EVIDENCE_SUBMITTED',
  VERIFIED: 'VERIFIED',
  SETTLED: 'SETTLED',
};

export const ADMIN_CATEGORY = 'Administration';

export function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

const MONEY = new Set(MONEY_TX);

/** Spend that counts as programme utilisation at the grantee's level. */
const UTILISATION = new Set([TX.PROGRAMME_EXPENDITURE, TX.BENEFICIARY_TRANSFER]);

/**
 * Rebuilds the current state of a programme purely by replaying its ledger,
 * the same way a Fabric peer rebuilds world state from the block log. Nothing
 * is stored separately, so the donor dashboard can never disagree with the chain.
 */
export function programmeView(programme, transactions) {
  const milestones = programme.milestones.map((m) => ({
    ...m,
    status: MILESTONE_STATUS.PENDING,
    evidence: [],
    verification: null,
    rejections: [],
    claims: [],
    payments: [],
    paidAmount: 0,
    beneficiariesVerified: 0,
    beneficiariesClaimed: 0,
    utilisationCertificate: null,
  }));
  const byId = new Map(milestones.map((m) => [m.id, m]));

  const flows = [];
  const balances = new Map();
  const partnerships = [];
  const donations = [];
  const auditNotes = [];
  const categorySpend = new Map();

  let grantCommitted = 0;
  let donationsReceived = 0;
  let disbursedByFunder = 0;
  let utilised = 0;
  let adminSpend = 0;
  let cashSpend = 0;

  const move = (from, to, amount) => {
    if (from) balances.set(from, (balances.get(from) ?? 0) - amount);
    if (to) balances.set(to, (balances.get(to) ?? 0) + amount);
  };

  const pushFlow = (tx, purpose) =>
    flows.push({
      txId: tx.id,
      type: tx.type,
      from: tx.from,
      to: tx.to,
      amount: tx.amount,
      purpose,
      category: tx.data?.category ?? null,
      mode: tx.data?.mode ?? null,
      milestoneId: tx.data?.milestoneId ?? null,
      timestamp: tx.timestamp,
      blockIndex: tx.blockIndex,
    });

  for (const tx of transactions) {
    const milestone = tx.data?.milestoneId ? byId.get(tx.data.milestoneId) : null;

    if (MONEY.has(tx.type)) {
      // A donation is new money arriving from outside the programme, so the
      // donor is credited nothing and debited nothing: only the receiving
      // office's balance moves. The flow still records who gave it.
      move(tx.type === TX.DONATION ? null : tx.from, tx.to, tx.amount);
      pushFlow(tx, tx.data?.purpose ?? tx.data?.scope ?? tx.data?.item ?? tx.data?.category ?? '');
    }

    switch (tx.type) {
      // The commitment credits the grant to the funder's programme wallet, so
      // every rupee downstream is traceable back to a named funder.
      case TX.GRANT_COMMITTED:
        grantCommitted += tx.amount;
        move(null, tx.to, tx.amount);
        pushFlow(tx, `Grant commitment ${tx.data?.grantAgreementRef ?? ''}`.trim());
        break;
      case TX.DONATION:
        donationsReceived += tx.amount;
        donations.push({
          donor: tx.from,
          amount: tx.amount,
          receiptRef: tx.data?.receiptRef,
          taxExemption: tx.data?.taxExemption ?? null,
          anonymous: Boolean(tx.data?.anonymous),
          timestamp: tx.timestamp,
          txId: tx.id,
        });
        break;
      case TX.GRANT_TRANCHE:
        disbursedByFunder += tx.amount;
        break;
      case TX.PARTNER_AGREEMENT:
        partnerships.push({ ...tx.data, engagedBy: tx.from, partner: tx.to, timestamp: tx.timestamp });
        break;
      case TX.FIELD_EVIDENCE:
        if (milestone) {
          milestone.evidence.push({ ...tx.data, submittedBy: tx.signedBy, txId: tx.id, timestamp: tx.timestamp });
          // Reach for a phase is the largest verified head count seen, not the
          // sum: the same children are photographed at several camps.
          milestone.beneficiariesVerified = Math.max(milestone.beneficiariesVerified, tx.data?.beneficiariesCounted ?? 0);
          if (milestone.status === MILESTONE_STATUS.PENDING) milestone.status = MILESTONE_STATUS.EVIDENCE_SUBMITTED;
        }
        break;
      case TX.DELIVERY_VERIFIED:
        if (milestone) {
          milestone.verification = { ...tx.data, verifiedBy: tx.signedBy, txId: tx.id, timestamp: tx.timestamp };
          if (milestone.status !== MILESTONE_STATUS.SETTLED) milestone.status = MILESTONE_STATUS.VERIFIED;
        }
        break;
      case TX.DELIVERY_REJECTED:
        if (milestone) {
          milestone.rejections.push({ ...tx.data, rejectedBy: tx.signedBy, timestamp: tx.timestamp });
          milestone.verification = null;
          milestone.status = MILESTONE_STATUS.PENDING;
        }
        break;
      case TX.UTILISATION_CLAIM:
        if (milestone) {
          milestone.claims.push({ ...tx.data, amount: tx.amount, raisedBy: tx.from, timestamp: tx.timestamp, txId: tx.id });
          milestone.beneficiariesClaimed = Math.max(milestone.beneficiariesClaimed, tx.data?.beneficiariesClaimed ?? 0);
        }
        break;
      case TX.UTILISATION_CERTIFICATE:
        if (milestone) {
          milestone.utilisationCertificate = { ...tx.data, certifiedBy: tx.signedBy, timestamp: tx.timestamp, txId: tx.id };
        }
        break;
      case TX.AUDIT_NOTE:
        auditNotes.push({ ...tx.data, author: tx.signedBy, timestamp: tx.timestamp, txId: tx.id });
        break;
      default:
        break;
    }

    if (UTILISATION.has(tx.type)) {
      utilised += tx.amount;
      const category = tx.data?.category ?? 'Uncategorised';
      categorySpend.set(category, (categorySpend.get(category) ?? 0) + tx.amount);
      if (category === ADMIN_CATEGORY) adminSpend += tx.amount;
      if (tx.data?.mode === 'CASH') cashSpend += tx.amount;
      if (milestone) {
        milestone.payments.push({ ...tx.data, amount: tx.amount, to: tx.to, type: tx.type, timestamp: tx.timestamp, txId: tx.id });
        milestone.paidAmount += tx.amount;
      }
    }
  }

  // A milestone is settled once every approved claim against it has been paid.
  // Delivery often costs less than the tranche ceiling, and those savings must
  // not leave the milestone permanently open.
  for (const m of milestones) {
    m.claimedAmount = m.claims.reduce((s, c) => s + c.amount, 0);
    m.outstanding = Math.max(0, m.amount - m.paidAmount);
    m.unpaidClaims = m.claims.filter((c) => !m.payments.some((p) => p.claimRef === c.claimRef));
    if (m.paidAmount > 0 && m.unpaidClaims.length === 0) m.status = MILESTONE_STATUS.SETTLED;
  }

  const committed = grantCommitted + donationsReceived;
  const progressPercent = milestones
    .filter((m) => m.status === MILESTONE_STATUS.SETTLED || m.status === MILESTONE_STATUS.VERIFIED)
    .reduce((sum, m) => sum + m.percentage, 0);

  const today = new Date();
  const delayed = milestones.filter((m) => m.status !== MILESTONE_STATUS.SETTLED && new Date(m.plannedDate) < today);
  const beneficiariesReached = Math.max(0, ...milestones.map((m) => m.beneficiariesVerified));

  return {
    programme,
    milestones,
    flows,
    partnerships,
    donations,
    auditNotes,
    balances: Object.fromEntries(balances),
    categorySpend: Object.fromEntries(categorySpend),
    totals: {
      committed,
      grantCommitted,
      donationsReceived,
      donorCount: new Set(donations.map((d) => d.donor)).size,
      disbursedByFunder,
      utilised,
      unspent: committed - utilised,
      utilisationPercent: committed ? Math.round((utilised / committed) * 1000) / 10 : 0,
      adminSpend,
      adminPercent: utilised ? Math.round((adminSpend / utilised) * 1000) / 10 : 0,
      adminCapPercent: programme.funding.adminCapPercent,
      cashSpend,
      cashPercent: utilised ? Math.round((cashSpend / utilised) * 1000) / 10 : 0,
      progressPercent,
      beneficiariesReached,
      targetBeneficiaries: programme.targetBeneficiaries,
      costPerBeneficiary: beneficiariesReached ? Math.round(utilised / beneficiariesReached) : null,
      evidenceCount: milestones.reduce((n, m) => n + m.evidence.length, 0),
    },
    delays: delayed.map((m) => ({
      milestoneId: m.id,
      name: m.name,
      plannedDate: m.plannedDate,
      daysLate: Math.max(0, Math.round((today - new Date(m.plannedDate)) / 86400000)),
    })),
    currentMilestone:
      milestones.find((m) => m.status !== MILESTONE_STATUS.SETTLED)?.name ?? 'All milestones complete',
  };
}
