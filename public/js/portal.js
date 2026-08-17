import { api, bar, date, el, loading, money, moneyShort, mount, riskBadge, statusBadge, stat, titleCase, topbar } from './app.js';

mount('#topbar', topbar('/'));
mount('#programmes', loading('Loading programmes…'));

const state = { programmes: [], query: '' };

const FUNDING_TONE = { CSR: 'info', FOREIGN_FCRA: 'warn', PUBLIC_DONATIONS: 'ok', INSTITUTIONAL: 'muted' };

function programmeCard(p) {
  const reach = p.totals.targetBeneficiaries
    ? Math.round((p.totals.beneficiariesReached / p.totals.targetBeneficiaries) * 100)
    : 0;
  return el(
    'a',
    { class: 'card programme-card', href: `/programme?id=${p.id}` },
    el(
      'div',
      { class: 'row between', style: { alignItems: 'flex-start' } },
      el(
        'div',
        {},
        el('div', { class: 'tiny faint mono' }, p.id, ' · ', p.theme),
        el('h2', { style: { marginTop: '3px' } }, p.name),
        el('div', { class: 'small muted' }, p.site.address),
      ),
      riskBadge(p.risk),
    ),
    el(
      'div',
      { class: 'row', style: { marginTop: '10px', gap: '6px' } },
      el('span', { class: `badge ${FUNDING_TONE[p.funding.type] ?? 'muted'}` }, p.funding.label),
      el('span', { class: 'small muted' }, 'funded by ', el('strong', {}, p.funderName)),
    ),
    el('div', { class: 'divider' }),
    el(
      'div',
      { class: 'grid cols-3', style: { gap: '10px' } },
      el('div', { class: 'stat' }, el('div', { class: 'label' }, 'Committed'), el('div', { class: 'value', style: { fontSize: '1.15rem' } }, moneyShort(p.totals.committed))),
      el('div', { class: 'stat' }, el('div', { class: 'label' }, 'Reached the field'), el('div', { class: 'value', style: { fontSize: '1.15rem' } }, moneyShort(p.totals.utilised))),
      el(
        'div',
        { class: 'stat' },
        el('div', { class: 'label' }, 'People reached'),
        el('div', { class: 'value', style: { fontSize: '1.15rem' } }, p.totals.beneficiariesReached.toLocaleString('en-IN')),
        el('div', { class: 'sub' }, `${reach}% of ${p.totals.targetBeneficiaries.toLocaleString('en-IN')} targeted`),
      ),
    ),
    el('div', { style: { marginTop: '12px' } }, bar(p.totals.progressPercent)),
    el(
      'div',
      { class: 'row', style: { marginTop: '10px', gap: '8px' } },
      el('span', { class: 'small muted' }, 'Current stage:'),
      el('span', { class: 'small' }, p.currentMilestone),
    ),
    el('div', { class: 'row', style: { marginTop: '10px' } }, p.milestones.map((m) => statusBadge(m.status))),
    el(
      'div',
      { class: 'row between', style: { marginTop: '12px' } },
      el(
        'span',
        { class: 'tiny faint' },
        `${p.totals.utilisationPercent}% utilised · overheads ${p.totals.adminPercent}% of a ${p.totals.adminCapPercent}% cap · ends ${date(p.plannedEnd)}`,
      ),
      p.delays.length
        ? el('span', { class: 'badge warn' }, `${p.delays.length} milestone${p.delays.length > 1 ? 's' : ''} overdue`)
        : el('span', { class: 'badge ok' }, 'On schedule'),
    ),
  );
}

function render() {
  const q = state.query.trim().toLowerCase();
  const matches = state.programmes.filter(
    (p) =>
      !q ||
      [p.id, p.name, p.theme, p.site.address, p.funderName, p.granteeName, titleCase(p.funding.type), p.currentMilestone]
        .join(' ')
        .toLowerCase()
        .includes(q),
  );
  mount('#programmes', matches.length ? matches.map(programmeCard) : el('div', { class: 'card empty' }, `No programme matches “${state.query}”.`));
}

async function load() {
  const [{ programmes }, analytics] = await Promise.all([api('/api/programmes'), api('/api/analytics')]);
  state.programmes = programmes;
  const t = analytics.totals;

  mount(
    '#network',
    stat('Programmes on the network', String(t.programmes), `${t.overdueMilestones} milestone(s) overdue`),
    stat('Committed by funders & donors', moneyShort(t.committed), `${t.donorCount} individual donors gave ${moneyShort(t.donationsReceived)}`),
    stat('Reached the field', moneyShort(t.utilised), `${Math.round((t.utilised / t.committed) * 100)}% of everything committed`),
    stat(
      'Ledger integrity',
      analytics.verification.valid ? 'Verified' : 'Failed',
      `${analytics.verification.blocks} blocks · ${analytics.verification.transactions} signed transactions`,
    ),
  );

  const integrityCard = document.querySelector('#network .stat:last-child .value');
  if (integrityCard) integrityCard.style.color = analytics.verification.valid ? 'var(--accent)' : 'var(--danger)';

  render();
}

document.querySelector('#q').addEventListener('input', (event) => {
  state.query = event.target.value;
  render();
});

load().catch((error) => mount('#programmes', el('div', { class: 'card empty' }, error.message)));
