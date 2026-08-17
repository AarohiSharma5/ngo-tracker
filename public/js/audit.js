import {
  api, bar, dateTime, el, gauge, loading, money, moneyShort, mount, session,
  shortHash, stat, titleCase, toast, topbar,
} from './app.js';

mount('#topbar', topbar('/audit'));

const state = { verification: null, analytics: null, chain: null, filter: '' };
const me = () => session.get()?.actor ?? null;

/* ----------------------------- verification ----------------------------- */

function renderVerification() {
  const v = state.verification;
  const evidenceFailures = v.evidence.failures.length;
  const healthy = v.valid && evidenceFailures === 0;

  mount(
    '#verification',
    stat('Ledger integrity', healthy ? 'Verified' : 'Compromised', healthy ? 'Every hash and signature recomputed' : `${v.issues.length} ledger issue(s), ${evidenceFailures} file(s) altered`),
    stat('Blocks re-hashed', String(v.blocks), `${v.transactions} signed transactions`),
    stat('Evidence files re-hashed', String(v.evidence.checked), evidenceFailures ? `${evidenceFailures} do not match the chain` : 'All match their on-chain hash'),
    stat('Programmes flagged', String(state.analytics.totals.flagged), `of ${state.analytics.totals.programmes} on the network`),
  );

  const valueNode = document.querySelector('#verification .stat:first-child .value');
  if (valueNode) valueNode.style.color = healthy ? 'var(--accent)' : 'var(--danger)';
}

function renderIssues() {
  const v = state.verification;
  const failures = v.evidence.failures;

  mount(
    '#issues',
    el(
      'div',
      { class: 'card-head' },
      el('h2', {}, 'Verification report'),
      el('span', { class: 'hint' }, dateTime(v.checkedAt)),
      el('button', { class: 'btn small', style: { marginLeft: '10px' }, onclick: refresh }, 'Re-run verification'),
    ),
    v.valid && failures.length === 0
      ? el(
          'div',
          { class: 'callout' },
          el('strong', {}, 'No discrepancy found. '),
          `Recomputed ${v.blocks} block hashes, ${v.blocks - 1} validator signatures, ${v.transactions} transaction signatures and ${v.evidence.checked} evidence file hashes. The chain of previous-hash references is unbroken from the genesis block onwards.`,
        )
      : el(
          'div',
          { class: 'list' },
          v.issues.map((issue) =>
            el(
              'div',
              { class: 'callout danger' },
              el('div', { class: 'row between' }, el('strong', { class: 'small' }, titleCase(issue.code)), el('span', { class: 'chip' }, `block #${issue.blockIndex}`)),
              el('div', { class: 'small', style: { marginTop: '3px' } }, issue.message),
              issue.txId ? el('div', { class: 'tiny faint mono' }, issue.txId) : null,
            ),
          ),
          failures.map((f) =>
            el(
              'div',
              { class: 'callout danger' },
              el('strong', { class: 'small' }, `Evidence file ${f.status.toLowerCase()}`),
              el('div', { class: 'small' }, `${f.file} no longer hashes to the value anchored on chain.`),
              el('div', { class: 'tiny faint mono' }, `on-chain ${shortHash(f.anchoredHash)} · on-disk ${shortHash(f.actualHash)}`),
            ),
          ),
        ),
  );
}

/* -------------------------------- tamper -------------------------------- */

function renderTamper() {
  const actor = me();
  const active = state.analytics.tampered;

  const body = actor
    ? el(
        'div',
        {},
        el('p', { class: 'small muted' }, 'Simulate an insider with direct database access editing history, then re-run verification to see how the network exposes it.'),
        el(
          'div',
          { class: 'grid', style: { gap: '8px' } },
          el('button', { class: 'btn danger block', disabled: active ? 'disabled' : null, onclick: () => tamper({ mode: 'AMOUNT' }) }, 'Silently inflate a payment to a partner'),
          el('button', { class: 'btn danger block', disabled: active ? 'disabled' : null, onclick: () => tamper({ mode: 'EVIDENCE' }) }, 'Swap a field photograph on the file server'),
          el('button', { class: 'btn block', disabled: active ? null : 'disabled', onclick: restore }, 'Restore the ledger'),
        ),
        active ? el('div', { class: 'callout danger', style: { marginTop: '10px' } }, 'A tamper demonstration is currently active. The verification report above names the exact record that was touched.') : null,
      )
    : el(
        'div',
        {},
        el('p', { class: 'small muted' }, 'Sign in as the statutory auditor to run the tamper demonstration.'),
        el(
          'button',
          {
            class: 'btn primary block',
            onclick: async () => {
              try {
                session.set(await api('/api/session/login', { method: 'POST', body: { actorId: 'AUD-SRB-ASSOCIATES', pin: '1234' } }));
                location.reload();
              } catch (error) {
                toast(error.message, 'err');
              }
            },
          },
          'Sign in as S.R. Bhatia & Associates',
        ),
      );

  mount('#tamper', el('div', { class: 'card-head' }, el('h2', {}, 'Tamper demonstration')), body);
}

async function tamper(body) {
  try {
    const result = await api('/api/chain/tamper', { method: 'POST', body });
    toast(result.description, 'err', 10000);
    await refresh();
  } catch (error) {
    toast(error.message, 'err');
  }
}

async function restore() {
  try {
    await api('/api/chain/restore', { method: 'POST' });
    toast('Original record restored; the chain verifies again.', 'ok');
    await refresh();
  } catch (error) {
    toast(error.message, 'err');
  }
}

/* -------------------------------- analytics ----------------------------- */

function renderRisk() {
  const a = state.analytics;
  mount(
    '#risk',
    el('div', { class: 'card-head' }, el('h2', {}, 'Diversion-risk ranking'), el('span', { class: 'hint' }, 'Highest score first')),
    el(
      'div',
      { class: 'list' },
      a.programmes.map((p) =>
        el(
          'div',
          { class: 'list-item', style: { gap: '16px' } },
          gauge(p.risk.score, p.risk.band),
          el(
            'div',
            { style: { flex: '1' } },
            el(
              'div',
              { class: 'row between' },
              el('a', { href: `/programme?id=${p.id}`, style: { fontWeight: 650 } }, p.name),
              el(
                'span',
                { class: 'small muted nowrap' },
                `${moneyShort(p.utilised)} of ${moneyShort(p.committed)} spent · overheads ${p.adminPercent}%/${p.adminCapPercent}%`,
              ),
            ),
            el('div', { style: { margin: '6px 0' } }, bar(p.progressPercent, p.risk.band === 'LOW' ? '' : p.risk.band === 'MEDIUM' ? 'warn' : 'danger')),
            p.risk.findings.length
              ? el(
                  'div',
                  { class: 'list', style: { gap: '4px' } },
                  p.risk.findings.map((f) =>
                    el(
                      'div',
                      { class: 'tiny' },
                      el('span', { class: `badge ${f.severity === 'CRITICAL' || f.severity === 'HIGH' ? 'danger' : f.severity === 'MEDIUM' ? 'warn' : 'muted'}` }, f.title),
                      el('span', { class: 'faint' }, ` ${f.details[0]}`),
                    ),
                  ),
                )
              : el('div', { class: 'tiny faint' }, 'No suspicious pattern detected.'),
          ),
        ),
      ),
    ),
  );
}

function renderFindings() {
  const a = state.analytics;
  mount(
    '#findings',
    el('div', { class: 'card-head' }, el('h2', {}, 'Patterns across the network')),
    a.findings.length
      ? el(
          'table',
          {},
          el('thead', {}, el('tr', {}, ['Pattern', 'Hits', 'Programmes'].map((h) => el('th', {}, h)))),
          el(
            'tbody',
            {},
            a.findings.map((f) =>
              el(
                'tr',
                {},
                el('td', { class: 'small' }, f.title),
                el('td', { class: 'small' }, String(f.occurrences)),
                el('td', { class: 'tiny mono' }, [...new Set(f.programmes)].join(', ')),
              ),
            ),
          ),
        )
      : el('div', { class: 'empty small' }, 'No pattern flagged.'),
  );
}

function renderVendors() {
  mount(
    '#vendors',
    el('div', { class: 'card-head' }, el('h2', {}, 'Who receives the money'), el('span', { class: 'hint' }, 'Across all programmes')),
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ['Organisation', 'Programmes', 'Received'].map((h) => el('th', {}, h)))),
      el(
        'tbody',
        {},
        state.analytics.vendors.map((v) =>
          el(
            'tr',
            {},
            el(
              'td',
              { class: 'small' },
              v.name,
              el('div', { class: 'tiny faint' }, titleCase(v.role)),
              v.relatedParty ? el('div', { class: 'tiny', style: { color: 'var(--danger)' } }, `Related party: ${v.relatedParty}`) : null,
            ),
            el('td', {}, v.programmeCount >= 3 ? el('span', { class: 'badge warn' }, String(v.programmeCount)) : el('span', { class: 'small' }, String(v.programmeCount))),
            el('td', { class: 'small nowrap' }, moneyShort(v.received)),
          ),
        ),
      ),
    ),
  );
}

/* -------------------------------- explorer ------------------------------ */

function renderExplorer() {
  const blocks = state.chain.blocks.filter(
    (b) => !state.filter || JSON.stringify(b).toLowerCase().includes(state.filter.toLowerCase()),
  );

  mount(
    '#explorer',
    el(
      'div',
      { class: 'card-head' },
      el('h2', {}, 'Block explorer'),
      el('span', { class: 'hint' }, `${state.chain.total} blocks · newest first`),
    ),
    el('input', {
      placeholder: 'Filter by programme ID, transaction type, identity or hash…',
      value: state.filter,
      oninput: (event) => {
        state.filter = event.target.value;
        renderExplorer();
      },
    }),
    el(
      'div',
      { style: { marginTop: '12px', maxHeight: '620px', overflowY: 'auto' } },
      blocks.slice(0, 60).map((b) =>
        el(
          'div',
          { class: 'block-item' },
          el(
            'div',
            { class: 'row between' },
            el(
              'div',
              { class: 'row', style: { gap: '8px' } },
              el('span', { class: 'chip' }, `block #${b.index}`),
              el('span', { class: 'tiny faint' }, dateTime(b.timestamp)),
            ),
            el('span', { class: 'badge muted' }, b.validator),
          ),
          el('div', { class: 'hash', style: { marginTop: '6px' }, title: b.hash }, `hash      ${shortHash(b.hash)}`),
          el('div', { class: 'hash', title: b.prevHash }, `prev      ${shortHash(b.prevHash)}`),
          el('div', { class: 'hash', title: b.merkleRoot }, `merkle    ${shortHash(b.merkleRoot)}`),
          b.transactions.map((tx) =>
            el(
              'div',
              { style: { marginTop: '8px', paddingLeft: '10px', borderLeft: '2px solid var(--line)' } },
              el(
                'div',
                { class: 'row', style: { gap: '8px' } },
                el('span', { class: 'badge info' }, titleCase(tx.type)),
                tx.amount ? el('span', { class: 'small' }, money(tx.amount)) : null,
                el('span', { class: 'tiny faint mono' }, tx.programmeId),
              ),
              el('div', { class: 'tiny faint', style: { marginTop: '3px' } }, `signed by ${tx.signedBy}${tx.to ? ` · to ${tx.to}` : ''}`),
              el('div', { class: 'hash' }, `tx ${shortHash(tx.hash)} · prev tx ${shortHash(tx.prevTxHash)}`),
            ),
          ),
        ),
      ),
    ),
  );
}

/* ---------------------------------- boot -------------------------------- */

async function refresh() {
  const [verification, analytics, chain] = await Promise.all([
    api('/api/chain/verify'),
    api('/api/analytics'),
    api('/api/chain'),
  ]);
  state.verification = verification;
  state.analytics = analytics;
  state.chain = chain;

  renderVerification();
  renderIssues();
  renderTamper();
  renderRisk();
  renderFindings();
  renderVendors();
  renderExplorer();
}

mount('#issues', loading('Verifying the ledger…'));
refresh().catch((error) => mount('#issues', el('div', { class: 'card empty' }, error.message)));
