import fs from 'node:fs';
import path from 'node:path';
import { TX } from './blockchain.js';
import { checkGeofence, expenditureGate, fcraTransferCheck, transferGate } from './contracts.js';
import { randomId, sha256, sha256Buffer } from './crypto-utils.js';
import { can } from './identity.js';
import { ADMIN_CATEGORY, programmeView } from './programme-state.js';
import { UPLOAD_DIR, db } from './store.js';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function requirePermission(actor, permission) {
  if (!can(actor, permission)) {
    throw new HttpError(403, `Role "${actor?.role ?? 'anonymous'}" is not permitted to ${permission.replace(/_/g, ' ').toLowerCase()}.`);
  }
}

/**
 * Overridable clock. Only the seed script uses this, so that a freshly
 * installed prototype shows programmes with a plausible multi-month history
 * instead of two hundred events at the same second.
 */
let clockOverride = null;
export function setClock(iso) {
  clockOverride = iso;
}
const now = () => clockOverride ?? new Date().toISOString();

export function viewOf(programmeId) {
  const programme = db.programme(programmeId);
  if (!programme) throw new HttpError(404, `Programme ${programmeId} not found.`);
  return programmeView(programme, db.ledger.transactionsFor(programmeId));
}

/**
 * Signs each draft transaction with its own author's key and seals them into a
 * single block. Transaction hashes are threaded so the per-programme chain
 * stays continuous inside the block as well.
 */
function commit(drafts) {
  const txs = [];
  const prevByProgramme = new Map();
  for (const { signer, ...draft } of drafts) {
    const prev = prevByProgramme.get(draft.programmeId);
    const tx = db.ledger.createTransaction({ ...draft, prevTxHash: prev, timestamp: now() }, signer);
    prevByProgramme.set(draft.programmeId, tx.hash);
    txs.push(tx);
  }
  const block = db.ledger.commit(txs, db.validatorNode(), now());
  db.save();
  return { block: { index: block.index, hash: block.hash, validator: block.validator }, transactions: txs };
}

const FUNDING_RULES = {
  CSR: { label: 'Corporate CSR grant', adminCapPercent: 5, adminCapRule: 'Companies Act, CSR Rule 7(1): overheads capped at 5%' },
  FOREIGN_FCRA: { label: 'Foreign contribution (FCRA)', adminCapPercent: 20, adminCapRule: 'FCRA §8(1)(b): administrative expenses capped at 20%' },
  INSTITUTIONAL: { label: 'Institutional grant', adminCapPercent: 15, adminCapRule: 'Grant agreement: overheads capped at 15%' },
  PUBLIC_DONATIONS: { label: 'Public donations', adminCapPercent: 15, adminCapRule: 'Board policy: overheads capped at 15%' },
};

export const FUNDING_TYPES = Object.entries(FUNDING_RULES).map(([key, v]) => ({ key, ...v }));

/** A funder commits a grant, which opens the programme ledger. */
export function commitGrant(actor, payload) {
  requirePermission(actor, 'COMMIT_GRANT');
  const {
    name,
    theme = 'Community development',
    description = '',
    grantAmount,
    // Donation-funded programmes plan against the full expected budget while
    // the funder only commits the seed amount.
    plannedBudget,
    fundingType = 'CSR',
    grantee,
    site,
    targetBeneficiaries,
    benchmarkCostPerBeneficiary = null,
    earmarks = [],
    plannedStart,
    plannedEnd,
    grantAgreementRef = randomId('GRANT'),
    milestonePlan,
  } = payload;

  if (!name || !grantAmount || !site?.lat || !site?.lng) {
    throw new HttpError(400, 'name, grantAmount and programme area coordinates are required.');
  }
  if (!db.actor(grantee)) throw new HttpError(404, `Grantee organisation ${grantee} not found.`);
  const totalPercent = milestonePlan.reduce((s, m) => s + m.percentage, 0);
  if (totalPercent !== 100) {
    throw new HttpError(400, `Milestone percentages must add up to 100 (received ${totalPercent}).`);
  }
  const rules = FUNDING_RULES[fundingType];
  if (!rules) throw new HttpError(400, `Unknown funding type "${fundingType}".`);

  const budget = plannedBudget ?? grantAmount;
  const id = `PRG-${new Date(now()).getFullYear()}-${String(db.state.programmes.length + 1).padStart(4, '0')}`;
  const programme = db.addProgramme({
    id,
    name,
    theme,
    description,
    site: { geofenceMeters: 800, ...site },
    targetBeneficiaries,
    benchmarkCostPerBeneficiary,
    plannedStart,
    plannedEnd,
    grantee,
    funding: {
      type: fundingType,
      label: rules.label,
      funder: actor.id,
      grantAgreementRef,
      grantAmount,
      plannedBudget: budget,
      adminCapPercent: payload.adminCapPercent ?? rules.adminCapPercent,
      adminCapRule: rules.adminCapRule,
      earmarks,
      acceptsPublicDonations: payload.acceptsPublicDonations ?? true,
    },
    createdAt: now(),
    milestones: milestonePlan.map((m, i) => ({
      id: `${id}-MS${i + 1}`,
      name: m.name,
      percentage: m.percentage,
      amount: Math.round((budget * m.percentage) / 100),
      plannedDate: m.plannedDate,
      deliverable: m.deliverable ?? null,
      requiredEvidence: m.requiredEvidence ?? ['Geotagged field photographs', 'Beneficiary head count', 'Independent monitor sign-off'],
    })),
  });

  const result = commit([
    {
      signer: actor,
      type: TX.GRANT_COMMITTED,
      programmeId: id,
      from: null,
      to: actor.id,
      amount: grantAmount,
      data: {
        name,
        theme,
        grantAgreementRef,
        fundingType,
        grantee,
        site: programme.site,
        earmarks,
        adminCapPercent: programme.funding.adminCapPercent,
        milestones: programme.milestones.map((m) => ({ id: m.id, name: m.name, amount: m.amount })),
      },
    },
  ]);
  return { programme, ...result };
}

/** A member of the public donates to a programme. */
export function donate(actor, { programmeId, amount, message = '', anonymous = false, taxExemption = '80G' }) {
  requirePermission(actor, 'DONATE');
  const view = viewOf(programmeId);
  if (!(amount > 0)) throw new HttpError(400, 'Donation amount must be positive.');
  if (!view.programme.funding.acceptsPublicDonations) {
    throw new HttpError(422, 'This programme is funded by a restricted grant and does not accept public donations.');
  }
  if (view.programme.funding.type === 'FOREIGN_FCRA') {
    throw new HttpError(422, 'Foreign-contribution programmes cannot mix domestic donations into the same account (FCRA §17).');
  }

  return commit([
    {
      signer: actor,
      type: TX.DONATION,
      programmeId,
      from: actor.id,
      to: view.programme.grantee,
      amount,
      data: {
        receiptRef: randomId('RCPT'),
        taxExemption,
        message,
        anonymous,
        purpose: 'Public donation',
      },
    },
  ]);
}

/** Moves money down the chain: funder tranche, or an internal transfer. */
export function transferFunds(actor, { programmeId, to, amount, purpose, referenceNo, milestoneId = null }) {
  requirePermission(actor, 'MOVE_FUNDS');
  const view = viewOf(programmeId);
  const receiver = db.actor(to);
  if (!receiver) throw new HttpError(404, `Receiving organisation ${to} not found.`);

  const gate = transferGate(view, actor, receiver, amount, { milestoneId });
  if (!gate.allowed) {
    throw new HttpError(422, 'Transfer rejected by the programme rules.', { checks: gate.checks });
  }

  const isFunderRelease = actor.id === view.programme.funding.funder;
  return {
    gate,
    ...commit([
      {
        signer: actor,
        type: isFunderRelease ? TX.GRANT_TRANCHE : TX.INTERNAL_TRANSFER,
        programmeId,
        from: actor.id,
        to,
        amount,
        data: {
          purpose,
          referenceNo: referenceNo ?? randomId('UTR'),
          milestoneId,
          fromRole: actor.role,
          toRole: receiver.role,
          account: receiver.accounts?.fcraDesignated ?? receiver.accounts?.programmeAccount ?? null,
        },
      },
    ]),
  };
}

export function engagePartner(actor, { programmeId, partner, scope, value, agreementRef, dueDiligence = 'Completed' }) {
  requirePermission(actor, 'ENGAGE_PARTNER');
  const view = viewOf(programmeId);
  const receiver = db.actor(partner);
  if (!receiver) throw new HttpError(404, `Partner ${partner} not found.`);

  const fcra = fcraTransferCheck(view.programme, receiver);
  if (fcra.blocked) throw new HttpError(422, fcra.reason);

  return commit([
    {
      signer: actor,
      type: TX.PARTNER_AGREEMENT,
      programmeId,
      from: actor.id,
      to: partner,
      amount: 0,
      data: {
        agreementRef: agreementRef ?? randomId('MOU'),
        scope,
        value,
        partnerRole: receiver.role,
        dueDiligence,
        registration: receiver.governance?.registration ?? null,
      },
    },
  ]);
}

export function submitEvidence(actor, {
  programmeId,
  milestoneId,
  kind = 'PHOTO',
  note = '',
  gps,
  capturedAt,
  deviceId = 'field-app',
  photo = null,
  beneficiariesCounted = 0,
  beneficiaryRegister = null,
}) {
  requirePermission(actor, 'SUBMIT_EVIDENCE');
  const view = viewOf(programmeId);
  const milestone = view.milestones.find((m) => m.id === milestoneId);
  if (!milestone) throw new HttpError(404, `Milestone ${milestoneId} not found.`);
  if (typeof gps?.lat !== 'number' || typeof gps?.lng !== 'number') {
    throw new HttpError(400, 'GPS coordinates are required for field evidence.');
  }

  const geo = { ...checkGeofence(view.programme, gps), lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy ?? null };

  let stored = null;
  if (photo?.base64) {
    const buffer = Buffer.from(photo.base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    if (buffer.length > 6 * 1024 * 1024) throw new HttpError(413, 'Photograph exceeds the 6 MB limit.');
    const hash = sha256Buffer(buffer);
    const ext = (photo.name?.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const file = `${hash}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buffer);
    stored = { file, sha256: hash, bytes: buffer.length, originalName: photo.name ?? null };
  }

  // Only the hash of the beneficiary list goes on chain. That proves which list
  // existed at the time, and lets auditors spot the same list being reused,
  // without publishing anybody's name or Aadhaar reference.
  const registerHash = beneficiaryRegister ? sha256(String(beneficiaryRegister).trim().toLowerCase()) : null;

  return commit([
    {
      signer: actor,
      type: TX.FIELD_EVIDENCE,
      programmeId,
      from: null,
      to: null,
      amount: 0,
      data: {
        milestoneId,
        kind,
        note,
        geo,
        capturedAt: capturedAt ?? now(),
        deviceId,
        photo: stored,
        beneficiariesCounted,
        beneficiaryRegisterHash: registerHash,
      },
    },
  ]);
}

export function verifyDelivery(actor, { programmeId, milestoneId, decision = 'VERIFIED', remarks = '', beneficiariesConfirmed = null }) {
  requirePermission(actor, 'VERIFY_DELIVERY');
  const view = viewOf(programmeId);
  const milestone = view.milestones.find((m) => m.id === milestoneId);
  if (!milestone) throw new HttpError(404, `Milestone ${milestoneId} not found.`);
  if (milestone.evidence.length === 0) {
    throw new HttpError(422, 'Nothing to verify: no field evidence has been filed for this milestone.');
  }

  return commit([
    {
      signer: actor,
      type: decision === 'VERIFIED' ? TX.DELIVERY_VERIFIED : TX.DELIVERY_REJECTED,
      programmeId,
      from: null,
      to: null,
      amount: 0,
      data: {
        milestoneId,
        decision,
        remarks,
        beneficiariesConfirmed: beneficiariesConfirmed ?? milestone.beneficiariesVerified,
        evidenceHashes: milestone.evidence.map((e) => e.photo?.sha256).filter(Boolean),
        verifiedAt: now(),
      },
    },
  ]);
}

/** A partner or vendor claims reimbursement for delivered work. */
export function submitClaim(actor, { programmeId, milestoneId, claimRef, category, items = [], beneficiariesClaimed = 0, gstin = null }) {
  requirePermission(actor, 'SUBMIT_CLAIM');
  const view = viewOf(programmeId);
  const amount = items.reduce((s, it) => s + Math.round(it.qty * it.rate), 0);
  if (amount <= 0) throw new HttpError(400, 'A claim must contain at least one billable line item.');
  if (!category) throw new HttpError(400, 'Every claim must state the expenditure category it belongs to.');

  return commit([
    {
      signer: actor,
      type: TX.UTILISATION_CLAIM,
      programmeId,
      from: actor.id,
      to: null,
      amount,
      data: {
        claimRef: claimRef ?? randomId('CLM'),
        milestoneId,
        category,
        items,
        beneficiariesClaimed,
        gstin,
        claimantRole: actor.role,
      },
    },
  ]);
}

/** Programme expenditure: only executes if every condition still holds. */
export function releaseExpenditure(actor, { programmeId, milestoneId, to, claimRef = null, mode = 'BANK', override = false }) {
  requirePermission(actor, 'AUTHORISE_PAYMENT');
  const view = viewOf(programmeId);
  const gate = expenditureGate(view, milestoneId, actor.id, { claimRef });

  if (!gate.allowed && !override) {
    throw new HttpError(422, 'Payment blocked by the programme smart contract.', { checks: gate.checks });
  }
  const receiver = gate.claim?.raisedBy ?? to;
  if (!receiver) throw new HttpError(400, 'No payee: submit a utilisation claim or name the payee explicitly.');
  const payee = db.actor(receiver);
  const amount = gate.payable > 0 ? gate.payable : gate.milestone.outstanding;
  if (amount <= 0) throw new HttpError(422, 'Nothing outstanding on this milestone.');

  const isBeneficiaryGroup = payee?.role === 'BENEFICIARY_GROUP';

  return {
    gate,
    override: !gate.allowed && override,
    ...commit([
      {
        signer: actor,
        type: isBeneficiaryGroup ? TX.BENEFICIARY_TRANSFER : TX.PROGRAMME_EXPENDITURE,
        programmeId,
        from: actor.id,
        to: receiver,
        amount,
        data: {
          milestoneId,
          claimRef: gate.claim?.claimRef ?? null,
          category: gate.category ?? 'Uncategorised',
          mode,
          purpose: `${gate.milestone.name} — ${gate.category ?? 'expenditure'}`,
          utr: randomId('UTR'),
          payeeRole: payee?.role ?? null,
          // Recorded so an auditor can see a forced payment years later.
          overrideUsed: !gate.allowed,
          failedChecks: gate.checks.filter((c) => !c.ok).map((c) => c.id),
        },
      },
    ]),
  };
}

export function subGrant(actor, { programmeId, to, amount, scope, agreementRef, override = false }) {
  requirePermission(actor, 'SUB_GRANT');
  const view = viewOf(programmeId);
  const receiver = db.actor(to);
  if (!receiver) throw new HttpError(404, `Sub-grantee ${to} not found.`);

  const fcra = fcraTransferCheck(view.programme, receiver);
  if (fcra.blocked && !override) throw new HttpError(422, fcra.reason);
  if ((view.balances[actor.id] ?? 0) < amount) {
    throw new HttpError(422, 'Cannot sub-grant more than the funds received on this programme.');
  }

  return commit([
    {
      signer: actor,
      type: TX.SUB_GRANT,
      programmeId,
      from: actor.id,
      to,
      amount,
      data: {
        scope,
        agreementRef: agreementRef ?? randomId('SUB'),
        toRole: receiver.role,
        purpose: scope,
        overrideUsed: fcra.blocked,
      },
    },
  ]);
}

export function recordProcurement(actor, { programmeId, to, item, qty, unitRate, invoiceRef, category }) {
  requirePermission(actor, 'RECORD_PROCUREMENT');
  const view = viewOf(programmeId);
  const amount = Math.round(qty * unitRate);
  if ((view.balances[actor.id] ?? 0) < amount) {
    throw new HttpError(422, 'Procurement exceeds the funds received on this programme.');
  }
  return commit([
    {
      signer: actor,
      type: TX.PROCUREMENT,
      programmeId,
      from: actor.id,
      to,
      amount,
      data: { item, qty, unitRate, category: category ?? 'Uncategorised', invoiceRef: invoiceRef ?? randomId('PINV'), purpose: item },
    },
  ]);
}

/** The grantee certifies to the funder how a settled tranche was spent. */
export function submitUtilisationCertificate(actor, { programmeId, milestoneId, amountUtilised, beneficiariesReached, certificateRef, remarks = '' }) {
  requirePermission(actor, 'SUBMIT_UTILISATION_CERTIFICATE');
  const view = viewOf(programmeId);
  const milestone = view.milestones.find((m) => m.id === milestoneId);
  if (!milestone) throw new HttpError(404, `Milestone ${milestoneId} not found.`);
  if (milestone.paidAmount <= 0) {
    throw new HttpError(422, 'Nothing has been spent against this milestone yet, so it cannot be certified.');
  }

  const stated = amountUtilised ?? milestone.paidAmount;
  if (stated > milestone.paidAmount) {
    throw new HttpError(422, `Certificate claims ₹${stated.toLocaleString('en-IN')} but only ₹${milestone.paidAmount.toLocaleString('en-IN')} was actually disbursed on the ledger.`);
  }

  return commit([
    {
      signer: actor,
      type: TX.UTILISATION_CERTIFICATE,
      programmeId,
      from: null,
      to: null,
      amount: 0,
      data: {
        milestoneId,
        certificateRef: certificateRef ?? randomId('UC'),
        amountUtilised: stated,
        beneficiariesReached: beneficiariesReached ?? milestone.beneficiariesVerified,
        adminShare: view.totals.adminPercent,
        remarks,
      },
    },
  ]);
}

export function addAuditNote(actor, { programmeId, severity = 'OBSERVATION', note, refTx = null }) {
  requirePermission(actor, 'ADD_AUDIT_NOTE');
  viewOf(programmeId);
  if (!note) throw new HttpError(400, 'Audit note text is required.');
  return commit([
    {
      signer: actor,
      type: TX.AUDIT_NOTE,
      programmeId,
      from: null,
      to: null,
      amount: 0,
      data: { severity, note, refTx, authorRole: actor.role },
    },
  ]);
}

export { ADMIN_CATEGORY };
