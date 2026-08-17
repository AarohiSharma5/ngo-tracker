import { TX } from './blockchain.js';
import { EXTERNAL_ORGANISATIONS } from './identity.js';
import { ADMIN_CATEGORY, MILESTONE_STATUS } from './programme-state.js';

const SEVERITY_ORDER = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Rule ensemble that produces a diversion-risk score for an NGO programme.
 * In production these hand-tuned weights are the bootstrap labelling function
 * for a model trained on audited historical grants; the rules stay in place as
 * the explainable layer, because a donor or regulator must be told *why* a
 * programme is flagged, not merely that a model disliked it.
 */
const RULES = [
  {
    code: 'PAYMENT_BEFORE_VERIFICATION',
    title: 'Money released before delivery was verified',
    weight: 30,
    severity: 'CRITICAL',
    run: ({ view, transactions }) => {
      const verifiedAt = new Map();
      const hits = [];
      for (const tx of transactions) {
        const mid = tx.data?.milestoneId;
        if (tx.type === TX.DELIVERY_VERIFIED && mid) verifiedAt.set(mid, tx.timestamp);
        if ((tx.type === TX.PROGRAMME_EXPENDITURE || tx.type === TX.BENEFICIARY_TRANSFER) && mid) {
          const v = verifiedAt.get(mid);
          if (!v || v > tx.timestamp) {
            const name = view.milestones.find((m) => m.id === mid)?.name ?? mid;
            hits.push({ txId: tx.id, detail: `${inr(tx.amount)} paid for "${name}" with no prior field verification.` });
          }
        }
      }
      return hits;
    },
  },
  {
    code: 'GHOST_BENEFICIARIES',
    title: 'Beneficiary numbers claimed far exceed the verified head count',
    weight: 30,
    severity: 'CRITICAL',
    run: ({ view }) =>
      view.milestones
        .filter((m) => m.beneficiariesClaimed > Math.round(m.beneficiariesVerified * 1.15))
        .map((m) => ({
          detail: `"${m.name}": ${m.beneficiariesClaimed.toLocaleString('en-IN')} beneficiaries billed against ${m.beneficiariesVerified.toLocaleString('en-IN')} actually counted on the ground.`,
        })),
  },
  {
    code: 'REUSED_BENEFICIARY_REGISTER',
    title: 'The same beneficiary list is being reused across programmes',
    weight: 25,
    severity: 'HIGH',
    // Only the programme that reused an existing list is flagged, not the one
    // that filed it first and legitimately.
    run: ({ view, registerIndex }) => {
      const hits = [];
      for (const m of view.milestones) {
        for (const e of m.evidence) {
          const hash = e.beneficiaryRegisterHash;
          if (!hash) continue;
          const earlier = (registerIndex.get(hash) ?? []).filter(
            (f) => f.programmeId !== view.programme.id && f.timestamp < e.timestamp,
          );
          if (earlier.length) {
            const where = [...new Set(earlier.map((f) => f.programmeId))].join(', ');
            hits.push({ txId: e.txId, detail: `The beneficiary register filed for "${m.name}" is byte-for-byte the list already used on ${where}.` });
          }
        }
      }
      return hits;
    },
  },
  {
    code: 'MISSING_FIELD_EVIDENCE',
    title: 'Milestone settled without geotagged proof of delivery',
    weight: 25,
    severity: 'HIGH',
    run: ({ view }) =>
      view.milestones
        .filter((m) => m.paidAmount > 0 && !m.evidence.some((e) => e.geo?.withinGeofence))
        .map((m) => ({ detail: `"${m.name}" was paid but has no accepted geotagged evidence from the programme area.` })),
  },
  {
    code: 'FCRA_ONWARD_TRANSFER',
    title: 'Foreign contribution passed on to another organisation',
    weight: 35,
    severity: 'CRITICAL',
    run: ({ view, transactions, nameOf }) => {
      if (view.programme.funding.type !== 'FOREIGN_FCRA') return [];
      return transactions
        .filter(
          (tx) =>
            (tx.type === TX.SUB_GRANT && tx.amount > 0) ||
            ((tx.type === TX.PROGRAMME_EXPENDITURE || tx.type === TX.BENEFICIARY_TRANSFER) &&
              ['IMPLEMENTING_PARTNER', 'BENEFICIARY_GROUP'].includes(tx.data?.payeeRole ?? tx.data?.toRole)),
        )
        .map((tx) => ({
          txId: tx.id,
          detail: `${inr(tx.amount)} of foreign contribution transferred to ${nameOf(tx.to)}, which FCRA §7 prohibits.`,
        }));
    },
  },
  {
    code: 'ADMIN_OVERHEAD_BREACH',
    title: 'Administrative overhead above the permitted cap',
    weight: 25,
    severity: 'HIGH',
    run: ({ view }) => {
      const { adminPercent, adminCapPercent, adminSpend } = view.totals;
      return adminPercent > adminCapPercent
        ? [{ detail: `${adminPercent}% of utilisation (${inr(adminSpend)}) is administrative, against a ${adminCapPercent}% cap. ${view.programme.funding.adminCapRule}.` }]
        : [];
    },
  },
  {
    code: 'OUTSIDE_EARMARK',
    title: "Spending outside the donor's earmarked purposes",
    weight: 25,
    severity: 'HIGH',
    run: ({ view }) => {
      const permitted = [...view.programme.funding.earmarks, ADMIN_CATEGORY];
      return Object.entries(view.categorySpend)
        .filter(([category]) => !permitted.includes(category))
        .map(([category, amount]) => ({
          detail: `${inr(amount)} spent on “${category}”, which is not among the purposes the grant was given for (${permitted.join(', ')}).`,
        }));
    },
  },
  {
    code: 'RELATED_PARTY_VENDOR',
    title: 'Money paid to a vendor connected to the organisation itself',
    weight: 25,
    severity: 'HIGH',
    run: ({ view, relatedParty, nameOf }) => {
      const hits = [];
      const seen = new Set();
      for (const flow of view.flows) {
        if (!flow.to || seen.has(flow.to)) continue;
        const link = relatedParty(flow.to, view.programme);
        if (link) {
          seen.add(flow.to);
          hits.push({ detail: `${nameOf(flow.to)} ${link}.` });
        }
      }
      return hits;
    },
  },
  {
    code: 'DUPLICATE_CLAIM_REF',
    title: 'Same claim reference billed more than once',
    weight: 25,
    severity: 'HIGH',
    run: ({ view }) => {
      const seen = new Map();
      const hits = [];
      for (const claim of view.milestones.flatMap((m) => m.claims)) {
        if (seen.has(claim.claimRef)) {
          hits.push({ txId: claim.txId, detail: `Claim ${claim.claimRef} appears ${seen.get(claim.claimRef) + 1} times.` });
        }
        seen.set(claim.claimRef, (seen.get(claim.claimRef) ?? 0) + 1);
      }
      return hits;
    },
  },
  {
    code: 'PASS_THROUGH_PARTNER',
    title: 'Implementing partner is passing the work further down',
    weight: 20,
    severity: 'HIGH',
    run: ({ view, nameOf }) => {
      const received = new Map();
      const passedOn = new Map();
      for (const f of view.flows) {
        if (f.type === TX.PROGRAMME_EXPENDITURE) received.set(f.to, (received.get(f.to) ?? 0) + f.amount);
        if (f.type === TX.SUB_GRANT) passedOn.set(f.from, (passedOn.get(f.from) ?? 0) + f.amount);
      }
      const hits = [];
      for (const [actor, out] of passedOn) {
        const inflow = received.get(actor) ?? 0;
        const share = inflow ? out / inflow : 1;
        if (share >= 0.7) {
          hits.push({ detail: `${nameOf(actor)} sub-granted ${Math.round(share * 100)}% of what it received instead of delivering the work.` });
        }
      }
      return hits;
    },
  },
  {
    code: 'HIGH_CASH_SPEND',
    title: 'Unusually high share of spending in cash',
    weight: 15,
    severity: 'MEDIUM',
    run: ({ view }) =>
      view.totals.cashPercent > 10
        ? [{ detail: `${view.totals.cashPercent}% of utilisation (${inr(view.totals.cashSpend)}) was disbursed in cash, which leaves no independent bank trail.` }]
        : [],
  },
  {
    code: 'COST_PER_BENEFICIARY',
    title: 'Cost per beneficiary far above the sector benchmark',
    weight: 20,
    severity: 'HIGH',
    run: ({ view }) => {
      const { costPerBeneficiary } = view.totals;
      const benchmark = view.programme.benchmarkCostPerBeneficiary;
      if (!costPerBeneficiary || !benchmark) return [];
      const excess = (costPerBeneficiary - benchmark) / benchmark;
      return excess > 0.25
        ? [{ detail: `${inr(costPerBeneficiary)} per beneficiary is ${Math.round(excess * 100)}% above the ${inr(benchmark)} benchmark for comparable programmes.` }]
        : [];
    },
  },
  {
    code: 'EVIDENCE_OUTSIDE_AREA',
    title: 'Field evidence captured away from the programme area',
    weight: 15,
    severity: 'MEDIUM',
    run: ({ view }) =>
      view.milestones.flatMap((m) =>
        m.evidence
          .filter((e) => e.geo && !e.geo.withinGeofence)
          .map((e) => ({ txId: e.txId, detail: `Upload for "${m.name}" was ${e.geo.distanceMeters.toLocaleString('en-IN')} m from the programme area (limit ${e.geo.limit} m).` })),
      ),
  },
  {
    code: 'ROUND_NUMBER_CLAIM',
    title: 'Suspiciously round claim amounts',
    weight: 10,
    severity: 'LOW',
    run: ({ view }) =>
      view.milestones
        .flatMap((m) => m.claims)
        .filter((c) => c.amount >= 500000 && c.amount % 250000 === 0)
        .map((c) => ({ txId: c.txId, detail: `${c.claimRef} is exactly ${inr(c.amount)} with no itemised variance.` })),
  },
  {
    code: 'UNCERTIFIED_TRANCHE',
    title: 'Settled tranche without a utilisation certificate',
    weight: 15,
    severity: 'MEDIUM',
    run: ({ view }) =>
      view.milestones
        .filter((m) => m.status === MILESTONE_STATUS.SETTLED && !m.utilisationCertificate)
        .map((m) => ({ detail: `"${m.name}" was fully spent but no utilisation certificate has been filed with the funder.` })),
  },
  {
    code: 'VENDOR_ACROSS_PROGRAMMES',
    title: 'Same vendor concentrated across unrelated programmes',
    weight: 15,
    severity: 'MEDIUM',
    run: ({ view, vendorIndex, nameOf }) => {
      const paid = new Set(view.flows.filter((f) => f.amount > 0 && f.to).map((f) => f.to));
      return [...paid]
        .filter((v) => (vendorIndex.get(v)?.size ?? 0) >= 3)
        .map((v) => ({ detail: `${nameOf(v)} is being paid on ${vendorIndex.get(v).size} separate programmes.` }));
    },
  },
  {
    code: 'SCHEDULE_SLIPPAGE',
    title: 'Repeated milestone delays',
    weight: 10,
    severity: 'MEDIUM',
    run: ({ view }) =>
      view.delays.length
        ? [{ detail: `${view.delays.length} milestone(s) overdue, worst by ${Math.max(...view.delays.map((d) => d.daysLate))} days.` }]
        : [],
  },
  {
    code: 'REJECTED_THEN_PAID',
    title: 'Milestone paid despite a rejected verification',
    weight: 20,
    severity: 'HIGH',
    run: ({ view }) =>
      view.milestones
        .filter((m) => m.rejections.length > 0 && m.paidAmount > 0)
        .map((m) => ({ detail: `"${m.name}" was rejected ${m.rejections.length} time(s) by the monitor and still paid.` })),
  },
  {
    code: 'IDLE_FUNDS',
    title: 'Funds parked without reaching the field',
    weight: 10,
    severity: 'LOW',
    run: ({ view, nameOf }) => {
      const ageDays = (Date.now() - new Date(view.programme.createdAt)) / 86400000;
      if (ageDays < 45 || view.totals.utilisationPercent >= 10) return [];
      return Object.entries(view.balances)
        .filter(([, balance]) => balance > view.totals.committed * 0.6)
        .map(([actor, balance]) => ({
          detail: `${nameOf(actor)} has held ${inr(balance)} for ${Math.round(ageDays)} days with almost nothing reaching the field.`,
        }));
    },
  },
  {
    code: 'LEDGER_TAMPERED',
    title: 'Ledger integrity failure on this programme',
    weight: 40,
    severity: 'CRITICAL',
    run: ({ chainIssues, transactions }) => {
      const ids = new Set(transactions.map((t) => t.id));
      return chainIssues
        .filter((i) => !i.txId || ids.has(i.txId))
        .map((i) => ({ txId: i.txId, detail: i.message }));
    },
  },
];

export function assessProgramme({
  view,
  transactions,
  vendorIndex = new Map(),
  registerIndex = new Map(),
  chainIssues = [],
  nameOf = (id) => id,
  relatedParty = () => null,
}) {
  const findings = [];
  for (const rule of RULES) {
    const hits = rule.run({ view, transactions, vendorIndex, registerIndex, chainIssues, nameOf, relatedParty });
    if (hits.length === 0) continue;
    findings.push({
      code: rule.code,
      title: rule.title,
      severity: rule.severity,
      weight: rule.weight,
      occurrences: hits.length,
      details: hits.map((h) => h.detail),
      transactions: hits.map((h) => h.txId).filter(Boolean),
    });
  }

  const score = Math.min(100, findings.reduce((s, f) => s + f.weight, 0));
  const band = score >= 70 ? 'CRITICAL' : score >= 45 ? 'HIGH' : score >= 20 ? 'MEDIUM' : 'LOW';

  return {
    score,
    band,
    rulesEvaluated: RULES.length,
    findings: findings.sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] || b.weight - a.weight),
  };
}

/** Which vendors and partners appear on which programmes. */
export function buildVendorIndex(programmes, transactionsFor) {
  const index = new Map();
  const paidTypes = [TX.PROGRAMME_EXPENDITURE, TX.BENEFICIARY_TRANSFER, TX.SUB_GRANT, TX.PROCUREMENT];
  for (const p of programmes) {
    for (const tx of transactionsFor(p.id)) {
      if (paidTypes.includes(tx.type) && tx.to) {
        if (!index.has(tx.to)) index.set(tx.to, new Set());
        index.get(tx.to).add(p.id);
      }
    }
  }
  return index;
}

/** When each beneficiary register was filed, and against which programme. */
export function buildRegisterIndex(programmes, transactionsFor) {
  const index = new Map();
  for (const p of programmes) {
    for (const tx of transactionsFor(p.id)) {
      const hash = tx.data?.beneficiaryRegisterHash;
      if (tx.type !== TX.FIELD_EVIDENCE || !hash) continue;
      if (!index.has(hash)) index.set(hash, []);
      index.get(hash).push({ programmeId: p.id, timestamp: tx.timestamp });
    }
  }
  return index;
}

/**
 * Detects a governance link between a payee and the organisations running the
 * programme: a shared trustee, a shared PAN, or the same registered address.
 * This is the classic NGO leakage route — the "vendor" is the trustee's cousin.
 */
export function buildRelatedPartyCheck(db) {
  return (payeeId, programme) => {
    const payee = db.actor(payeeId);
    if (!payee?.governance) return null;
    // Chapters and field offices legitimately share the head office's PAN and
    // trustees: they are the same legal entity. Only outside organisations can
    // be a related party.
    if (!EXTERNAL_ORGANISATIONS.includes(payee.role)) return null;
    const insiders = [db.actor(programme.grantee), db.actor(programme.funding.funder)]
      .concat(db.state.actors.filter((a) => ['REGIONAL_CHAPTER', 'FIELD_OFFICE'].includes(a.role)))
      .filter((a) => a?.governance && a.id !== payeeId);

    for (const insider of insiders) {
      const sharedTrustees = (payee.governance.trustees ?? []).filter((t) => (insider.governance.trustees ?? []).includes(t));
      if (sharedTrustees.length) {
        return `shares trustee ${sharedTrustees.join(', ')} with ${insider.name}`;
      }
      if (payee.governance.pan && payee.governance.pan === insider.governance.pan) {
        return `is registered under the same PAN as ${insider.name}`;
      }
      if (payee.governance.registeredAddress && payee.governance.registeredAddress === insider.governance.registeredAddress) {
        return `is registered at the same address as ${insider.name} (${payee.governance.registeredAddress})`;
      }
    }
    return null;
  };
}
