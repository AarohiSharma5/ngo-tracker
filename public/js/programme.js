import {
  api, bar, checklist, date, dateTime, el, gauge, loading, money, moneyShort, mount,
  riskBadge, shortHash, siteMap, stat, statusBadge, titleCase, toast, topbar,
} from './app.js';
import { fundFlowDiagram } from './fund-flow.js';

mount('#topbar', topbar('/'));

const programmeId = new URLSearchParams(location.search).get('id');
const actorsById = new Map();

const nameOf = (id) => (id ? actorsById.get(id)?.name ?? id : 'Outside the programme');

const TX_TONE = {
  GRANT_COMMITTED: 'violet',
  DONATION: 'ok',
  GRANT_TRANCHE: 'info',
  INTERNAL_TRANSFER: 'info',
  PARTNER_AGREEMENT: 'muted',
  FIELD_EVIDENCE: 'warn',
  DELIVERY_VERIFIED: 'ok',
  DELIVERY_REJECTED: 'danger',
  UTILISATION_CLAIM: 'muted',
  PROGRAMME_EXPENDITURE: 'ok',
  BENEFICIARY_TRANSFER: 'ok',
  SUB_GRANT: 'violet',
  PROCUREMENT: 'warn',
  UTILISATION_CERTIFICATE: 'info',
  AUDIT_NOTE: 'info',
};

/* -------------------------------- header -------------------------------- */

function renderHeader(data) {
  const { programme, risk, totals, funder, grantee } = data;
  const f = programme.funding;
  mount(
    '#header',
    el(
      'div',
      { class: 'card' },
      el(
        'div',
        { class: 'row between', style: { alignItems: 'flex-start' } },
        el(
          'div',
          {},
          el('div', { class: 'tiny faint mono' }, `${programme.id} · ${programme.theme} · agreement ${f.grantAgreementRef}`),
          el('h1', { style: { marginTop: '4px' } }, programme.name),
          el('p', { class: 'muted', style: { maxWidth: '78ch' } }, programme.description),
          el(
            'div',
            { class: 'row', style: { marginTop: '8px' } },
            el('span', { class: f.type === 'FOREIGN_FCRA' ? 'badge warn' : 'badge info' }, f.label),
            el('span', { class: 'badge muted' }, programme.site.address),
            el('span', { class: 'badge muted' }, `${programme.site.lat.toFixed(5)}, ${programme.site.lng.toFixed(5)}`),
            el('span', { class: 'badge muted' }, `Ends ${date(programme.plannedEnd)}`),
          ),
          el(
            'div',
            { class: 'row small muted', style: { marginTop: '8px', gap: '14px' } },
            el('span', {}, 'Funder: ', el('strong', {}, funder?.name ?? '—')),
            el('span', {}, 'Grantee: ', el('strong', {}, grantee?.name ?? '—')),
            data.disbursingOffice ? el('span', {}, 'Disbursing office: ', el('strong', {}, data.disbursingOffice.name)) : null,
          ),
        ),
        el(
          'div',
          { class: 'row', style: { gap: '10px' } },
          riskBadge(risk),
          el('button', { class: 'btn small', onclick: verifyNow }, 'Verify ledger now'),
        ),
      ),
      el('div', { class: 'divider' }),
      el(
        'div',
        { class: 'row between' },
        el('span', { class: 'small muted' }, `Delivery progress ${totals.progressPercent}%`),
        el('span', { class: 'small muted' }, `Funds utilised ${totals.utilisationPercent}%`),
      ),
      el('div', { style: { marginTop: '6px' } }, bar(totals.progressPercent)),
    ),
  );
}

async function verifyNow() {
  try {
    const result = await api('/api/chain/verify');
    const evidenceFailures = result.evidence.failures.length;
    if (result.valid && evidenceFailures === 0) {
      toast(`Ledger verified independently: ${result.blocks} blocks and ${result.transactions} signatures recomputed, ${result.evidence.checked} evidence files re-hashed. No discrepancy.`, 'ok', 8000);
    } else {
      toast(`Integrity failure detected. ${result.issues.length} ledger issue(s), ${evidenceFailures} evidence file(s) altered. See the audit console.`, 'err', 9000);
    }
  } catch (error) {
    toast(error.message, 'err');
  }
}

/* --------------------------------- stats -------------------------------- */

function renderStats({ totals }) {
  const overheadOk = totals.adminPercent <= totals.adminCapPercent;
  mount(
    '#stats',
    stat(
      'Committed',
      moneyShort(totals.committed),
      totals.donationsReceived
        ? `includes ${moneyShort(totals.donationsReceived)} from ${totals.donorCount} donors`
        : money(totals.committed),
    ),
    stat('Reached the field', moneyShort(totals.utilised), `${totals.utilisationPercent}% of everything committed`),
    stat(
      'People reached',
      totals.beneficiariesReached.toLocaleString('en-IN'),
      totals.costPerBeneficiary ? `${money(totals.costPerBeneficiary)} per person so far` : 'Awaiting verified head count',
    ),
    stat(
      'Overheads',
      `${totals.adminPercent}%`,
      `${overheadOk ? 'within' : 'above'} the ${totals.adminCapPercent}% cap · ${moneyShort(totals.adminSpend)}`,
    ),
  );
  const overhead = document.querySelector('#stats .stat:last-child .value');
  if (overhead) overhead.style.color = overheadOk ? 'var(--accent)' : 'var(--danger)';
}

/* ------------------------------- fund flow ------------------------------ */

function renderFlow(data) {
  const { svg, legend } = fundFlowDiagram(data, actorsById);
  mount(
    '#flow',
    el(
      'div',
      { class: 'card-head' },
      el('h2', {}, 'Where the money went'),
      el('span', { class: 'hint' }, 'Every arrow is one or more signed ledger transactions'),
    ),
    el('div', { class: 'flow-wrap' }, svg),
    el(
      'div',
      { class: 'row', style: { marginTop: '10px' } },
      legend.map((l) =>
        el(
          'span',
          { class: 'row tiny faint', style: { gap: '6px' } },
          el('span', { style: { width: '14px', height: '3px', borderRadius: '2px', background: l.colour ?? '#97a6c4', display: 'inline-block' } }),
          l.label ?? titleCase(l.type),
        ),
      ),
    ),
  );
}

/* ------------------------------- milestones ----------------------------- */

function evidenceCard(item, index) {
  return el(
    'div',
    { class: 'evidence-card' },
    item.photoUrl
      ? el('a', { href: item.photoUrl, target: '_blank' }, el('img', { src: item.photoUrl, alt: item.note ?? 'Field evidence' }))
      : el('div', { class: 'noimg' }, `${titleCase(item.kind)} reading — no photograph`),
    el(
      'div',
      { class: 'meta' },
      el(
        'div',
        { class: 'row between' },
        el('span', { class: 'chip' }, `#${index + 1} ${item.kind}`),
        item.geo.withinGeofence
          ? el('span', { class: 'badge ok' }, `${item.geo.distanceMeters} m`)
          : el('span', { class: 'badge danger' }, `${item.geo.distanceMeters} m away`),
      ),
      el('div', { class: 'tiny', style: { marginTop: '6px' } }, item.note),
      item.beneficiariesCounted
        ? el('div', { class: 'tiny', style: { marginTop: '4px' } }, `${item.beneficiariesCounted.toLocaleString('en-IN')} people counted`)
        : null,
      el('div', { class: 'tiny faint', style: { marginTop: '6px' } }, `${nameOf(item.submittedBy)} · ${dateTime(item.capturedAt)}`),
      el('div', { class: 'tiny faint mono' }, `${item.geo.lat.toFixed(5)}, ${item.geo.lng.toFixed(5)}`),
      item.photo ? el('div', { class: 'hash', title: item.photo.sha256 }, `photo sha256 ${shortHash(item.photo.sha256)}`) : null,
      item.beneficiaryRegisterHash
        ? el('div', { class: 'hash', title: item.beneficiaryRegisterHash }, `register sha256 ${shortHash(item.beneficiaryRegisterHash)}`)
        : null,
    ),
  );
}

/**
 * A settled milestone shows how it was settled — cleanly, or forced through
 * against a failing gate. An open milestone shows the live conditions instead.
 */
function settlementNote(m, gate) {
  if (m.status === 'SETTLED') {
    const forced = m.payments.filter((p) => p.overrideUsed);
    if (!forced.length) {
      return el('div', { class: 'callout', style: { marginTop: '10px' } }, el('strong', {}, 'Settled with every condition satisfied.'));
    }
    return el(
      'div',
      { class: 'callout danger', style: { marginTop: '10px' } },
      el('strong', {}, 'Settled through an administrative override. '),
      el(
        'div',
        { class: 'small', style: { marginTop: '4px' } },
        `Conditions bypassed at the time of payment: ${[...new Set(forced.flatMap((p) => p.failedChecks ?? []))].map(titleCase).join(', ')}.`,
      ),
    );
  }
  if (!gate) return null;
  return el(
    'details',
    { style: { marginTop: '10px' }, open: 'open' },
    el(
      'summary',
      { class: 'small', style: { cursor: 'pointer' } },
      'Conditions the smart contract checks before releasing money ',
      gate.allowed ? el('span', { class: 'badge ok' }, 'All conditions met') : el('span', { class: 'badge danger' }, `${gate.checks.filter((c) => !c.ok).length} blocking`),
    ),
    el('div', { style: { marginTop: '8px' } }, checklist(gate.checks)),
  );
}

function milestoneCard(m, index, gate) {
  const cls = { SETTLED: 'paid', VERIFIED: 'verified', EVIDENCE_SUBMITTED: 'evidence', PENDING: 'pending' }[m.status];
  const points = m.evidence.map((e) => ({ ...e.geo }));

  return el(
    'div',
    { class: `ms ${cls}` },
    el(
      'div',
      { class: 'ms-head' },
      el('span', { class: 'idx' }, String(index + 1)),
      el('strong', {}, m.name),
      el('span', { class: 'badge muted' }, `${m.percentage}% · ${moneyShort(m.amount)}`),
      statusBadge(m.status),
      el('span', { class: 'spacer' }),
      el('span', { class: 'tiny faint' }, `Planned ${date(m.plannedDate)}`),
    ),
    m.deliverable ? el('div', { class: 'tiny faint', style: { marginTop: '6px' } }, m.deliverable) : null,
    m.paidAmount > 0
      ? el(
          'div',
          { class: 'small muted', style: { marginTop: '8px' } },
          `Spent ${money(m.paidAmount)} against the ${money(m.amount)} tranche ceiling`,
          m.status === 'SETTLED'
            ? m.outstanding > 0
              ? ` · closed with ${money(m.outstanding)} unspent`
              : ' · fully drawn'
            : ` · ${money(m.outstanding)} still open`,
        )
      : null,
    m.beneficiariesVerified || m.beneficiariesClaimed
      ? el(
          'div',
          { class: 'small', style: { marginTop: '6px' } },
          el('span', { class: 'muted' }, 'Beneficiaries: '),
          `${m.beneficiariesVerified.toLocaleString('en-IN')} verified on the ground`,
          m.beneficiariesClaimed
            ? el(
                'span',
                { class: m.beneficiariesClaimed > Math.round(m.beneficiariesVerified * 1.15) ? 'danger-text' : 'muted' },
                ` · ${m.beneficiariesClaimed.toLocaleString('en-IN')} billed`,
              )
            : null,
        )
      : null,

    settlementNote(m, gate),

    m.utilisationCertificate
      ? el(
          'div',
          { class: 'callout', style: { marginTop: '10px' } },
          el('strong', {}, 'Utilisation certificate filed '),
          el('span', { class: 'tiny faint mono' }, m.utilisationCertificate.certificateRef),
          el(
            'div',
            { class: 'small', style: { marginTop: '4px' } },
            `${money(m.utilisationCertificate.amountUtilised)} certified by ${nameOf(m.utilisationCertificate.certifiedBy)}. ${m.utilisationCertificate.remarks ?? ''}`,
          ),
        )
      : null,

    m.verification
      ? el(
          'div',
          { class: 'callout', style: { marginTop: '10px' } },
          el('strong', {}, 'Delivery verified '),
          el('span', { class: 'tiny faint' }, `${nameOf(m.verification.verifiedBy)} · ${dateTime(m.verification.timestamp)}`),
          el('div', { class: 'small', style: { marginTop: '4px' } }, m.verification.remarks),
        )
      : null,
    m.rejections.map((r) =>
      el(
        'div',
        { class: 'callout danger', style: { marginTop: '10px' } },
        el('strong', {}, 'Delivery rejected '),
        el('span', { class: 'tiny faint' }, `${nameOf(r.rejectedBy)} · ${dateTime(r.timestamp)}`),
        el('div', { class: 'small', style: { marginTop: '4px' } }, r.remarks),
      ),
    ),

    m.evidence.length
      ? el(
          'div',
          { class: 'row', style: { marginTop: '12px', alignItems: 'flex-start', gap: '14px' } },
          el('div', { class: 'gallery', style: { flex: '1' } }, m.evidence.map(evidenceCard)),
          el('div', {}, siteMap(currentProgramme.site, points, 200)),
        )
      : null,

    m.claims.length
      ? el(
          'div',
          { style: { marginTop: '12px' } },
          el('div', { class: 'tiny faint', style: { marginBottom: '4px' } }, 'Utilisation claims & payments'),
          el(
            'div',
            { class: 'table-scroll' },
            el(
              'table',
              {},
              el('thead', {}, el('tr', {}, ['Claim', 'Raised by', 'Purpose', 'Amount', 'Status'].map((h) => el('th', {}, h)))),
              el(
                'tbody',
                {},
                m.claims.map((claim) => {
                  const payment = m.payments.find((p) => p.claimRef === claim.claimRef);
                  return el(
                    'tr',
                    {},
                    el('td', { class: 'mono' }, claim.claimRef, el('div', { class: 'tiny faint' }, `${claim.items?.length ?? 0} line items`)),
                    el('td', {}, nameOf(claim.raisedBy)),
                    el('td', { class: 'small' }, claim.category),
                    el('td', { class: 'nowrap' }, money(claim.amount)),
                    el(
                      'td',
                      {},
                      payment
                        ? el(
                            'span',
                            {},
                            el('span', { class: 'badge ok' }, payment.mode === 'CASH' ? 'Paid in cash' : 'Paid'),
                            el('div', { class: 'tiny faint mono' }, payment.utr),
                          )
                        : el('span', { class: 'badge warn' }, 'Awaiting release'),
                    ),
                  );
                }),
              ),
            ),
          ),
        )
      : null,
  );
}

function renderMilestones(data) {
  mount(
    '#milestones',
    el(
      'div',
      { class: 'card-head' },
      el('h2', {}, 'Milestones, proof from the field and payment gates'),
      el('span', { class: 'hint' }, `${data.milestones.filter((m) => m.status === 'SETTLED').length} of ${data.milestones.length} settled`),
    ),
    el('div', { class: 'timeline' }, data.milestones.map((m, i) => milestoneCard(m, i, data.gates[m.id]))),
  );
}

/* --------------------------------- ledger ------------------------------- */

function renderLedger(data) {
  const rows = [...data.transactions].reverse();
  mount(
    '#ledger',
    el(
      'div',
      { class: 'card-head' },
      el('h2', {}, 'Programme ledger'),
      el('span', { class: 'hint' }, `${rows.length} signed transactions · newest first`),
    ),
    el(
      'div',
      { class: 'table-scroll' },
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, ['When', 'Event', 'From → To', 'Amount', 'Reference', 'Block / hash'].map((h) => el('th', {}, h)))),
        el(
          'tbody',
          {},
          rows.map((tx) =>
            el(
              'tr',
              {},
              el('td', { class: 'nowrap tiny' }, dateTime(tx.timestamp)),
              el('td', {}, el('span', { class: `badge ${TX_TONE[tx.type] ?? 'muted'}` }, titleCase(tx.type))),
              el(
                'td',
                { class: 'small' },
                tx.from || tx.to
                  ? el(
                      'span',
                      {},
                      tx.data?.anonymous ? 'Anonymous donor' : nameOf(tx.from),
                      el('span', { class: 'faint' }, ' → '),
                      tx.to ? nameOf(tx.to) : '—',
                    )
                  : el('span', { class: 'faint' }, `signed by ${nameOf(tx.signedBy)}`),
              ),
              el('td', { class: 'nowrap' }, tx.amount ? money(tx.amount) : '—'),
              el(
                'td',
                { class: 'small' },
                tx.data?.purpose ?? tx.data?.scope ?? tx.data?.note ?? tx.data?.remarks ?? tx.data?.item ?? tx.data?.category ?? '—',
                el(
                  'div',
                  { class: 'tiny faint mono' },
                  tx.data?.referenceNo ?? tx.data?.claimRef ?? tx.data?.agreementRef ?? tx.data?.certificateRef ?? tx.data?.receiptRef ?? tx.data?.utr ?? '',
                ),
              ),
              el('td', {}, el('span', { class: 'chip' }, `#${tx.blockIndex}`), el('div', { class: 'hash', title: tx.hash }, shortHash(tx.hash))),
            ),
          ),
        ),
      ),
    ),
  );
}

/* ---------------------------------- risk -------------------------------- */

function renderRisk({ risk }) {
  const tone = { LOW: 'ok', MEDIUM: 'warn', HIGH: 'danger', CRITICAL: 'danger' };
  mount(
    '#risk',
    el('div', { class: 'card-head' }, el('h2', {}, 'Diversion-risk analysis'), el('span', { class: 'hint' }, `${risk.rulesEvaluated} rules`)),
    el(
      'div',
      { class: 'row', style: { gap: '14px' } },
      gauge(risk.score, risk.band),
      el(
        'div',
        {},
        el('div', { class: 'value', style: { fontSize: '1.1rem', fontWeight: 700 } }, `${titleCase(risk.band)} risk`),
        el('div', { class: 'small muted' }, risk.findings.length ? `${risk.findings.length} pattern(s) flagged for audit` : 'No suspicious pattern detected'),
      ),
    ),
    risk.findings.length ? el('div', { class: 'divider' }) : null,
    el(
      'div',
      { class: 'list' },
      risk.findings.map((f) =>
        el(
          'div',
          { class: 'list-item', style: { flexDirection: 'column', gap: '4px' } },
          el('div', { class: 'row', style: { gap: '8px' } }, el('span', { class: `badge ${tone[f.severity]}` }, titleCase(f.severity)), el('strong', { class: 'small' }, f.title)),
          el('div', { class: 'tiny muted' }, f.details.join(' ')),
        ),
      ),
    ),
  );
}

/* ------------------------------- compliance ------------------------------ */

function renderCompliance(data) {
  const { programme, totals, categorySpend } = data;
  const f = programme.funding;
  const permitted = [...f.earmarks, 'Administration'];
  const spend = Object.entries(categorySpend).sort((a, b) => b[1] - a[1]);
  const overheadOk = totals.adminPercent <= totals.adminCapPercent;

  mount(
    '#compliance',
    el('div', { class: 'card-head' }, el('h2', {}, 'Donor conditions'), el('span', { class: 'hint' }, f.label)),
    el(
      'div',
      { class: 'list' },
      el(
        'div',
        { class: 'list-item', style: { flexDirection: 'column', gap: '4px' } },
        el(
          'div',
          { class: 'row between' },
          el('strong', { class: 'small' }, 'Administrative overhead'),
          el('span', { class: `badge ${overheadOk ? 'ok' : 'danger'}` }, `${totals.adminPercent}% of ${totals.adminCapPercent}%`),
        ),
        el('div', { class: 'tiny muted' }, f.adminCapRule),
      ),
      f.type === 'FOREIGN_FCRA'
        ? el(
            'div',
            { class: 'list-item', style: { flexDirection: 'column', gap: '4px' } },
            el('div', { class: 'row between' }, el('strong', { class: 'small' }, 'Onward transfer of foreign funds'), el('span', { class: 'badge warn' }, 'Prohibited')),
            el('div', { class: 'tiny muted' }, 'FCRA §7: foreign contribution may buy goods and services but cannot be granted on to another organisation.'),
          )
        : null,
    ),
    el('div', { class: 'divider' }),
    el('div', { class: 'tiny faint', style: { marginBottom: '6px' } }, 'What the money was spent on'),
    spend.length
      ? el(
          'div',
          { class: 'list' },
          spend.map(([category, amount]) => {
            const allowed = permitted.includes(category);
            return el(
              'div',
              { class: 'list-item', style: { flexDirection: 'column', gap: '4px' } },
              el(
                'div',
                { class: 'row between' },
                el('span', { class: 'small' }, category, allowed ? null : el('span', { class: 'badge danger', style: { marginLeft: '6px' } }, 'Outside the grant')),
                el('span', { class: 'small nowrap' }, moneyShort(amount)),
              ),
              bar((amount / totals.utilised) * 100, allowed ? '' : 'danger'),
            );
          }),
        )
      : el('div', { class: 'empty small' }, 'Nothing spent yet.'),
    el('div', { class: 'divider' }),
    el('div', { class: 'tiny faint', style: { marginBottom: '6px' } }, 'Purposes the grant was given for'),
    el('div', { class: 'row' }, f.earmarks.map((e) => el('span', { class: 'badge muted' }, e))),
  );
}

/* -------------------------------- donations ------------------------------ */

function renderDonations(data) {
  const { donations, totals } = data;
  mount(
    '#donations',
    el(
      'div',
      { class: 'card-head' },
      el('h2', {}, 'Donations'),
      el('span', { class: 'hint' }, donations.length ? `${totals.donorCount} donors · ${moneyShort(totals.donationsReceived)}` : 'grant funded'),
    ),
    donations.length
      ? el(
          'div',
          { class: 'list' },
          [...donations].reverse().map((d) =>
            el(
              'div',
              { class: 'list-item', style: { flexDirection: 'column', gap: '3px' } },
              el(
                'div',
                { class: 'row between' },
                el('strong', { class: 'small' }, d.anonymous ? 'Anonymous donor' : nameOf(d.donor)),
                el('span', { class: 'small nowrap' }, money(d.amount)),
              ),
              d.message ? el('div', { class: 'tiny muted' }, `“${d.message}”`) : null,
              el('div', { class: 'tiny faint mono' }, `${d.receiptRef} · ${d.taxExemption ?? '—'} · ${date(d.timestamp)}`),
            ),
          ),
        )
      : el('div', { class: 'empty small' }, 'This programme is funded by a restricted grant rather than public donations.'),
  );
}

/* -------------------------------- parties ------------------------------- */

function renderParties(data) {
  const participants = new Map();
  for (const flow of data.flows) {
    for (const id of [flow.from, flow.to]) {
      if (!id) continue;
      if (!participants.has(id)) participants.set(id, { id, received: 0, sent: 0 });
    }
    if (flow.from) participants.get(flow.from).sent += flow.amount;
    if (flow.to) participants.get(flow.to).received += flow.amount;
  }

  mount(
    '#parties',
    el('div', { class: 'card-head' }, el('h2', {}, 'Who handled the money')),
    el(
      'div',
      { class: 'table-scroll' },
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, ['Organisation', 'Received', 'Still holding'].map((h) => el('th', {}, h)))),
        el(
          'tbody',
          {},
          [...participants.values()]
            .sort((a, b) => b.received - a.received)
            .map((p) =>
              el(
                'tr',
                {},
                el('td', { class: 'small' }, nameOf(p.id), el('div', { class: 'tiny faint' }, actorsById.get(p.id)?.roleLabel ?? '')),
                el('td', { class: 'nowrap small' }, moneyShort(p.received)),
                el('td', { class: 'nowrap small' }, moneyShort(data.balances[p.id] ?? 0)),
              ),
            ),
        ),
      ),
    ),
    data.partnerships.length
      ? el(
          'div',
          { style: { marginTop: '12px' } },
          el('div', { class: 'tiny faint', style: { marginBottom: '6px' } }, 'Partner and vendor agreements'),
          el(
            'div',
            { class: 'list' },
            data.partnerships.map((a) =>
              el(
                'div',
                { class: 'list-item', style: { flexDirection: 'column', gap: '2px' } },
                el('div', { class: 'row between' }, el('strong', { class: 'small' }, nameOf(a.partner)), el('span', { class: 'small' }, moneyShort(a.value))),
                el('div', { class: 'tiny muted' }, a.scope),
                el('div', { class: 'tiny faint mono' }, `${a.agreementRef}${a.registration ? ` · ${a.registration}` : ''} · due diligence: ${a.dueDiligence}`),
              ),
            ),
          ),
        )
      : null,
  );
}

function renderNotes(data) {
  mount(
    '#notes',
    el('div', { class: 'card-head' }, el('h2', {}, 'Audit & compliance trail')),
    data.auditNotes.length
      ? el(
          'div',
          { class: 'list' },
          data.auditNotes.map((n) =>
            el(
              'div',
              { class: `callout ${n.severity === 'OBSERVATION' ? 'warn' : 'danger'}` },
              el('div', { class: 'row between' }, el('strong', { class: 'small' }, titleCase(n.severity)), el('span', { class: 'tiny faint' }, date(n.timestamp))),
              el('div', { class: 'small', style: { marginTop: '4px' } }, n.note),
              el('div', { class: 'tiny faint' }, nameOf(n.author)),
            ),
          ),
        )
      : el('div', { class: 'empty small' }, 'No auditor or regulator observation recorded yet.'),
  );
}

/* --------------------------------- boot --------------------------------- */

let currentProgramme = null;

async function load() {
  mount('#header', loading());
  const [{ actors }, data] = await Promise.all([api('/api/actors'), api(`/api/programmes/${programmeId}`)]);
  actors.forEach((a) => actorsById.set(a.id, a));
  currentProgramme = data.programme;

  renderHeader(data);
  renderStats(data);
  renderFlow(data);
  renderMilestones(data);
  renderLedger(data);
  renderRisk(data);
  renderCompliance(data);
  renderDonations(data);
  renderParties(data);
  renderNotes(data);
}

if (!programmeId) {
  mount('#header', el('div', { class: 'card empty' }, 'No programme selected. ', el('a', { href: '/' }, 'Back to the portal')));
} else {
  load().catch((error) => mount('#header', el('div', { class: 'card empty' }, error.message)));
}
