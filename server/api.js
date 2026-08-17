import fs from 'node:fs';
import path from 'node:path';
import * as actions from './actions.js';
import { FUNDING_TYPES, HttpError } from './actions.js';
import { assessProgramme, buildRegisterIndex, buildRelatedPartyCheck, buildVendorIndex } from './analytics.js';
import { MONEY_TX, TX } from './blockchain.js';
import { expenditureGate } from './contracts.js';
import { sha256Buffer } from './crypto-utils.js';
import { ROLES, can, issueToken, publicActor, readToken } from './identity.js';
import { seed } from './seed.js';
import { UPLOAD_DIR, db } from './store.js';

const txFor = (id) => db.ledger.transactionsFor(id);
const nameOf = (id) => db.actor(id)?.name ?? id;

function verificationContext() {
  const verification = db.ledger.verify();
  return { verification, issues: verification.issues };
}

function indexes() {
  return {
    vendorIndex: buildVendorIndex(db.state.programmes, txFor),
    registerIndex: buildRegisterIndex(db.state.programmes, txFor),
    relatedParty: buildRelatedPartyCheck(db),
  };
}

/** The office that actually disburses money on this programme. */
function disbursingOffice(view) {
  const candidates = Object.keys(view.balances)
    .map((id) => db.actor(id))
    .filter((a) => a && can(a, 'AUTHORISE_PAYMENT'));
  return candidates.sort((a, b) => (view.balances[b.id] ?? 0) - (view.balances[a.id] ?? 0))[0] ?? null;
}

function withPhotoUrls(view) {
  return {
    ...view,
    milestones: view.milestones.map((m) => ({
      ...m,
      evidence: m.evidence.map((e) => ({ ...e, photoUrl: e.photo ? `/api/evidence/${e.photo.file}` : null })),
    })),
    // Donors who asked to stay anonymous are never named to the public.
    donations: view.donations.map((d) => ({ ...d, donor: d.anonymous ? null : d.donor })),
  };
}

function programmePayload(programme, { issues }) {
  const view = actions.viewOf(programme.id);
  const transactions = txFor(programme.id);
  const risk = assessProgramme({ view, transactions, ...indexes(), chainIssues: issues, nameOf });
  const payer = disbursingOffice(view);

  const gates = Object.fromEntries(
    view.milestones.map((m) => [m.id, payer ? expenditureGate(view, m.id, payer.id) : null]),
  );

  return {
    ...withPhotoUrls(view),
    risk,
    disbursingOffice: publicActor(payer),
    funder: publicActor(db.actor(programme.funding.funder)),
    grantee: publicActor(db.actor(programme.grantee)),
    gates,
    transactions,
  };
}

function programmeSummary(programme, ctx) {
  const view = actions.viewOf(programme.id);
  const risk = assessProgramme({
    view,
    transactions: txFor(programme.id),
    vendorIndex: ctx.vendorIndex,
    registerIndex: ctx.registerIndex,
    relatedParty: ctx.relatedParty,
    chainIssues: ctx.issues,
    nameOf,
  });
  return {
    id: programme.id,
    name: programme.name,
    theme: programme.theme,
    site: programme.site,
    plannedEnd: programme.plannedEnd,
    funding: programme.funding,
    funderName: nameOf(programme.funding.funder),
    granteeName: nameOf(programme.grantee),
    totals: view.totals,
    currentMilestone: view.currentMilestone,
    milestones: view.milestones.map((m) => ({ id: m.id, name: m.name, status: m.status, percentage: m.percentage, amount: m.amount, plannedDate: m.plannedDate })),
    delays: view.delays,
    risk: { score: risk.score, band: risk.band, findings: risk.findings.length },
  };
}

/* -------------------------------- routes -------------------------------- */

const routes = [
  {
    method: 'GET',
    path: /^\/api\/meta$/,
    handler: () => ({
      network: 'SevaChain (permissioned, proof-of-authority)',
      roles: Object.entries(ROLES).map(([key, r]) => ({ key, ...r })),
      transactionTypes: Object.values(TX),
      fundingTypes: FUNDING_TYPES,
      validators: db.state.validators.map((v) => publicActor(db.actor(v))),
      blocks: db.ledger.blocks.length,
      transactions: db.ledger.allTransactions().length,
      programmes: db.state.programmes.length,
    }),
  },
  {
    method: 'GET',
    path: /^\/api\/actors$/,
    handler: () => ({ actors: db.state.actors.map(publicActor) }),
  },
  {
    method: 'POST',
    path: /^\/api\/session\/login$/,
    handler: ({ body }) => {
      const actor = db.actor(body.actorId);
      if (!actor || actor.pin !== String(body.pin ?? '')) {
        throw new HttpError(401, 'Digital identity or PIN is incorrect.');
      }
      return { token: issueToken(actor.id), actor: publicActor(actor) };
    },
  },
  {
    method: 'GET',
    path: /^\/api\/session$/,
    handler: ({ actor }) => ({ actor: publicActor(actor) }),
  },
  {
    method: 'GET',
    path: /^\/api\/programmes$/,
    handler: () => {
      const { issues } = verificationContext();
      const ctx = { issues, ...indexes() };
      return { programmes: db.state.programmes.map((p) => programmeSummary(p, ctx)) };
    },
  },
  {
    method: 'POST',
    path: /^\/api\/programmes$/,
    handler: ({ actor, body }) => actions.commitGrant(actor, body),
  },
  {
    method: 'GET',
    path: /^\/api\/programmes\/([\w-]+)$/,
    handler: ({ params }) => {
      const programme = db.programme(params[0]);
      if (!programme) throw new HttpError(404, `Programme ${params[0]} not found.`);
      return programmePayload(programme, verificationContext());
    },
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/donate$/,
    handler: ({ actor, body, params }) => actions.donate(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/transfer$/,
    handler: ({ actor, body, params }) => actions.transferFunds(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/partners$/,
    handler: ({ actor, body, params }) => actions.engagePartner(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/evidence$/,
    handler: ({ actor, body, params }) => actions.submitEvidence(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/verify$/,
    handler: ({ actor, body, params }) => actions.verifyDelivery(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/claims$/,
    handler: ({ actor, body, params }) => actions.submitClaim(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/pay$/,
    handler: ({ actor, body, params }) => actions.releaseExpenditure(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/sub-grant$/,
    handler: ({ actor, body, params }) => actions.subGrant(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/procurement$/,
    handler: ({ actor, body, params }) => actions.recordProcurement(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/utilisation-certificate$/,
    handler: ({ actor, body, params }) => actions.submitUtilisationCertificate(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'POST',
    path: /^\/api\/programmes\/([\w-]+)\/audit-notes$/,
    handler: ({ actor, body, params }) => actions.addAuditNote(actor, { ...body, programmeId: params[0] }),
  },
  {
    method: 'GET',
    path: /^\/api\/chain$/,
    handler: ({ url }) => {
      const programmeId = url.searchParams.get('programmeId');
      const blocks = db.ledger.blocks
        .filter((b) => !programmeId || b.transactions.some((t) => t.programmeId === programmeId))
        .map((b) => ({
          index: b.index,
          timestamp: b.timestamp,
          prevHash: b.prevHash,
          hash: b.hash,
          merkleRoot: b.merkleRoot,
          validator: b.validator,
          signature: b.signature,
          transactions: b.transactions,
        }));
      return { blocks: blocks.reverse(), total: db.ledger.blocks.length };
    },
  },
  {
    method: 'GET',
    path: /^\/api\/chain\/verify$/,
    handler: () => ({ ...db.ledger.verify(), evidence: evidenceIntegrity() }),
  },
  {
    method: 'POST',
    path: /^\/api\/chain\/tamper$/,
    handler: ({ body }) => tamper(body),
  },
  {
    method: 'POST',
    path: /^\/api\/chain\/restore$/,
    handler: () => restore(),
  },
  {
    method: 'GET',
    path: /^\/api\/analytics$/,
    handler: () => portfolioAnalytics(),
  },
  {
    method: 'POST',
    path: /^\/api\/admin\/reseed$/,
    handler: () => {
      db.reset();
      seed();
      return { ok: true, programmes: db.state.programmes.length, blocks: db.ledger.blocks.length };
    },
  },
];

/** Every route that mutates state requires a signed-in digital identity. */
const PUBLIC_ROUTES = new Set([
  'GET /api/meta',
  'GET /api/actors',
  'POST /api/session/login',
  'GET /api/programmes',
  'GET /api/chain',
  'GET /api/chain/verify',
  'GET /api/analytics',
]);

function isPublic(method, pathname) {
  if (method === 'GET' && /^\/api\/programmes\/[\w-]+$/.test(pathname)) return true;
  return PUBLIC_ROUTES.has(`${method} ${pathname}`);
}

/* ----------------------------- integrity demo ---------------------------- */

/**
 * Re-hashes every stored evidence file and compares it with the hash anchored
 * on chain, so swapping a photograph on the file server is detectable.
 */
function evidenceIntegrity() {
  const results = [];
  for (const tx of db.ledger.allTransactions()) {
    if (tx.type !== TX.FIELD_EVIDENCE || !tx.data?.photo) continue;
    const file = path.join(UPLOAD_DIR, tx.data.photo.file);
    if (!fs.existsSync(file)) {
      results.push({ txId: tx.id, file: tx.data.photo.file, status: 'MISSING' });
      continue;
    }
    const actual = sha256Buffer(fs.readFileSync(file));
    results.push({
      txId: tx.id,
      programmeId: tx.programmeId,
      file: tx.data.photo.file,
      status: actual === tx.data.photo.sha256 ? 'OK' : 'MODIFIED',
      anchoredHash: tx.data.photo.sha256,
      actualHash: actual,
    });
  }
  return { checked: results.length, failures: results.filter((r) => r.status !== 'OK'), results };
}

function locateTamperTarget(programmeId) {
  for (const block of db.state.blocks) {
    for (const tx of block.transactions) {
      if (MONEY_TX.includes(tx.type) && tx.amount > 0 && (!programmeId || tx.programmeId === programmeId)) {
        if (tx.type === TX.PROGRAMME_EXPENDITURE || tx.type === TX.BENEFICIARY_TRANSFER) return { block, tx };
      }
    }
  }
  return null;
}

/**
 * Demo endpoint: edits history the way an insider with database access would.
 * The record changes, but the hash and signature no longer match, so the next
 * verification pass names the exact transaction that was touched.
 */
function tamper({ programmeId = null, mode = 'AMOUNT' } = {}) {
  if (db.state.tamper) throw new HttpError(409, 'A tamper demonstration is already active. Restore the ledger first.');

  if (mode === 'EVIDENCE') {
    const tx = db.ledger
      .allTransactions()
      .find((t) => t.type === TX.FIELD_EVIDENCE && t.data?.photo && (!programmeId || t.programmeId === programmeId));
    if (!tx) throw new HttpError(404, 'No photographic evidence available to tamper with.');
    const file = path.join(UPLOAD_DIR, tx.data.photo.file);
    const original = fs.readFileSync(file);
    fs.writeFileSync(file, Buffer.concat([original, Buffer.from('<!-- photograph swapped after upload -->')]));
    db.state.tamper = { mode, file: tx.data.photo.file, originalBase64: original.toString('base64'), txId: tx.id, programmeId: tx.programmeId };
    db.save();
    return {
      mode,
      description: `Field photograph for ${tx.id} was replaced on the file server.`,
      verification: { ...db.ledger.verify(), evidence: evidenceIntegrity() },
    };
  }

  const target = locateTamperTarget(programmeId);
  if (!target) throw new HttpError(404, 'No programme expenditure available to tamper with.');
  const { block, tx } = target;
  const original = tx.amount;
  tx.amount = Math.round(original * 1.35);
  db.state.tamper = { mode: 'AMOUNT', blockIndex: block.index, txId: tx.id, programmeId: tx.programmeId, field: 'amount', original, modified: tx.amount };
  db.save();
  return {
    mode: 'AMOUNT',
    description: `Expenditure ${tx.id} in block ${block.index} was silently inflated from ₹${original.toLocaleString('en-IN')} to ₹${tx.amount.toLocaleString('en-IN')}.`,
    verification: { ...db.ledger.verify(), evidence: evidenceIntegrity() },
  };
}

function restore() {
  const t = db.state.tamper;
  if (!t) throw new HttpError(409, 'Nothing to restore: the ledger has not been tampered with.');

  if (t.mode === 'EVIDENCE') {
    fs.writeFileSync(path.join(UPLOAD_DIR, t.file), Buffer.from(t.originalBase64, 'base64'));
  } else {
    const block = db.state.blocks.find((b) => b.index === t.blockIndex);
    const tx = block?.transactions.find((x) => x.id === t.txId);
    if (tx) tx[t.field] = t.original;
  }
  delete db.state.tamper;
  db.save();
  return { restored: true, verification: { ...db.ledger.verify(), evidence: evidenceIntegrity() } };
}

/* ------------------------------- analytics ------------------------------- */

function portfolioAnalytics() {
  const { verification, issues } = verificationContext();
  const ctx = indexes();

  const programmes = db.state.programmes.map((programme) => {
    const view = actions.viewOf(programme.id);
    const risk = assessProgramme({ view, transactions: txFor(programme.id), ...ctx, chainIssues: issues, nameOf });
    return { programme, view, risk };
  });

  const byCode = new Map();
  for (const { programme, risk } of programmes) {
    for (const f of risk.findings) {
      if (!byCode.has(f.code)) byCode.set(f.code, { code: f.code, title: f.title, severity: f.severity, programmes: [], occurrences: 0 });
      const entry = byCode.get(f.code);
      entry.programmes.push(programme.id);
      entry.occurrences += f.occurrences;
    }
  }

  const payoutTypes = [TX.PROGRAMME_EXPENDITURE, TX.BENEFICIARY_TRANSFER, TX.SUB_GRANT, TX.PROCUREMENT];
  const vendors = [...ctx.vendorIndex.entries()]
    .map(([id, programmeIds]) => {
      const actor = db.actor(id);
      const received = db.ledger
        .allTransactions()
        .filter((t) => t.to === id && payoutTypes.includes(t.type))
        .reduce((s, t) => s + t.amount, 0);
      const links = [...programmeIds]
        .map((pid) => ctx.relatedParty(id, db.programme(pid)))
        .filter(Boolean);
      return {
        id,
        name: actor?.name ?? id,
        role: actor?.role ?? 'UNKNOWN',
        programmes: [...programmeIds],
        programmeCount: programmeIds.size,
        received,
        relatedParty: links[0] ?? null,
      };
    })
    .sort((a, b) => b.received - a.received);

  const sum = (key) => programmes.reduce((s, p) => s + (p.view.totals[key] ?? 0), 0);

  return {
    verification: { valid: verification.valid, blocks: verification.blocks, transactions: verification.transactions, issues: verification.issues },
    tampered: Boolean(db.state.tamper),
    totals: {
      programmes: programmes.length,
      committed: sum('committed'),
      utilised: sum('utilised'),
      donationsReceived: sum('donationsReceived'),
      donorCount: sum('donorCount'),
      beneficiariesReached: sum('beneficiariesReached'),
      flagged: programmes.filter((p) => p.risk.band === 'HIGH' || p.risk.band === 'CRITICAL').length,
      overdueMilestones: programmes.reduce((s, p) => s + p.view.delays.length, 0),
    },
    programmes: programmes
      .map(({ programme, view, risk }) => ({
        id: programme.id,
        name: programme.name,
        fundingLabel: programme.funding.label,
        committed: view.totals.committed,
        utilised: view.totals.utilised,
        adminPercent: view.totals.adminPercent,
        adminCapPercent: view.totals.adminCapPercent,
        beneficiariesReached: view.totals.beneficiariesReached,
        progressPercent: view.totals.progressPercent,
        risk,
      }))
      .sort((a, b) => b.risk.score - a.risk.score),
    findings: [...byCode.values()].sort((a, b) => b.occurrences - a.occurrences),
    vendors,
  };
}

/* -------------------------------- dispatch ------------------------------- */

export async function handleApi(req, res, { url, body }) {
  const route = routes.find((r) => r.method === req.method && r.path.test(url.pathname));
  if (!route) return false;

  const actorId = readToken((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
  const actor = actorId ? db.actor(actorId) : null;

  if (!isPublic(req.method, url.pathname) && !actor) {
    throw new HttpError(401, 'Sign in with a digital identity to perform this action.');
  }

  const params = url.pathname.match(route.path).slice(1);
  const payload = await route.handler({ req, res, url, body, params, actor });
  const status = req.method === 'POST' && payload?.block ? 201 : 200;
  const result = payload && typeof payload === 'object' ? payload : { ok: true };
  return { status, payload: { ...result, chainValid: db.ledger.verify().valid } };
}
