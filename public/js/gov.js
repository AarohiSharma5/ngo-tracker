import {
  api, checklist, dateTime, el, loading, money, moneyShort, mount,
  session, shortHash, statusBadge, titleCase, toast, topbar,
} from './app.js';
import { form, parseItems, parseMilestones } from './forms.js';

mount('#topbar', topbar('/gov'));

const state = {
  actors: [],
  programmes: [],
  programmeId: localStorage.getItem('sevachain.programme') ?? null,
  detail: null,
};

const actorsById = () => new Map(state.actors.map((a) => [a.id, a]));
const nameOf = (id) => actorsById().get(id)?.name ?? id ?? '—';
const me = () => session.get()?.actor ?? null;
const has = (permission) => Boolean(me()?.permissions?.includes(permission));

/* -------------------------------- sign in ------------------------------- */

function signInCard() {
  const selectable = state.actors.filter((a) => !['VALIDATOR', 'PUBLIC'].includes(a.role));
  const grouped = new Map();
  for (const a of selectable) {
    if (!grouped.has(a.roleLabel)) grouped.set(a.roleLabel, []);
    grouped.get(a.roleLabel).push(a);
  }

  const select = el(
    'select',
    { id: 'who' },
    [...grouped].map(([label, actors]) => el('optgroup', { label }, actors.map((a) => el('option', { value: a.id }, a.name)))),
  );

  return el(
    'div',
    {},
    el('div', { class: 'card-head' }, el('h2', {}, 'Digital identity sign-in')),
    el(
      'p',
      { class: 'small muted' },
      'Each identity holds an Ed25519 key pair issued by the network CA and bound to a registration number — Darpan, FCRA, CSR-1 or GSTIN. Actions are signed with that key, so they cannot be disowned later.',
    ),
    el('label', { class: 'field' }, el('span', {}, 'Identity'), select),
    el(
      'label',
      { class: 'field' },
      el('span', {}, 'PIN', el('span', { class: 'faint' }, ' — 1234 for every demo identity')),
      el('input', { id: 'pin', type: 'password', value: '1234' }),
    ),
    el(
      'button',
      {
        class: 'btn primary block',
        onclick: async () => {
          try {
            const result = await api('/api/session/login', { method: 'POST', body: { actorId: select.value, pin: document.querySelector('#pin').value } });
            session.set(result);
            toast(`Signed in as ${result.actor.name}.`);
            location.reload();
          } catch (error) {
            toast(error.message, 'err');
          }
        },
      },
      'Sign in',
    ),
  );
}

function identityCard() {
  const actor = me();
  if (!actor) return signInCard();
  return el(
    'div',
    {},
    el('div', { class: 'card-head' }, el('h2', {}, 'Signed in'), el('span', { class: 'badge info' }, actor.roleLabel)),
    el('div', { style: { fontWeight: 650 } }, actor.name),
    el('div', { class: 'small muted' }, actor.org, actor.district ? ` · ${actor.district}` : ''),
    el('div', { class: 'divider' }),
    el(
      'dl',
      { class: 'kv' },
      el('dt', {}, 'Identity ID'), el('dd', { class: 'mono' }, actor.id),
      el('dt', {}, 'Key fingerprint'), el('dd', { class: 'mono' }, actor.fingerprint),
      el('dt', {}, 'Position in the chain'), el('dd', {}, `Tier ${actor.tier}`),
      actor.governance?.registration ? el('dt', {}, 'Registration') : null,
      actor.governance?.registration ? el('dd', { class: 'small' }, actor.governance.registration) : null,
      actor.accounts?.fcraDesignated ? el('dt', {}, 'FCRA account') : null,
      actor.accounts?.fcraDesignated ? el('dd', { class: 'small' }, actor.accounts.fcraDesignated) : null,
    ),
    el('div', { class: 'divider' }),
    el('div', { class: 'tiny faint', style: { marginBottom: '6px' } }, 'Permissions granted by role'),
    el('div', { class: 'tag-list' }, (actor.permissions ?? []).map((p) => el('span', { class: 'badge muted' }, titleCase(p)))),
  );
}

/* ------------------------------- snapshot ------------------------------- */

function snapshotCard() {
  const data = state.detail;
  if (!data) return el('div', { class: 'empty' }, 'Select a programme to see its live ledger state.');
  const t = data.totals;

  return el(
    'div',
    {},
    el('div', { class: 'card-head' }, el('h2', {}, 'Live ledger state'), el('a', { class: 'hint', href: `/programme?id=${data.programme.id}` }, 'Public view →')),
    el('div', { class: 'small muted' }, data.programme.name),
    el('div', { class: 'divider' }),
    el(
      'dl',
      { class: 'kv' },
      el('dt', {}, 'Committed'), el('dd', {}, money(t.committed)),
      el('dt', {}, 'Reached the field'), el('dd', {}, money(t.utilised)),
      el('dt', {}, 'Overheads'), el('dd', {}, `${t.adminPercent}% of a ${t.adminCapPercent}% cap`),
      el('dt', {}, 'People reached'), el('dd', {}, t.beneficiariesReached.toLocaleString('en-IN')),
    ),
    el('div', { class: 'divider' }),
    el('div', { class: 'tiny faint', style: { marginBottom: '6px' } }, 'On-chain balances'),
    el(
      'table',
      {},
      el(
        'tbody',
        {},
        Object.entries(data.balances)
          .filter(([, v]) => v !== 0)
          .sort((a, b) => b[1] - a[1])
          .map(([id, v]) => el('tr', {}, el('td', { class: 'small' }, nameOf(id)), el('td', { class: 'right small nowrap' }, moneyShort(v)))),
      ),
    ),
    el('div', { class: 'divider' }),
    el('div', { class: 'tiny faint', style: { marginBottom: '6px' } }, 'Milestones'),
    el(
      'div',
      { class: 'list' },
      data.milestones.map((m) => el('div', { class: 'row between', style: { gap: '8px' } }, el('span', { class: 'small' }, m.name), statusBadge(m.status))),
    ),
  );
}

/* -------------------------------- actions ------------------------------- */

async function afterWrite(result, message) {
  toast(`${message} Sealed in block #${result.block.index} (${shortHash(result.block.hash)}).`, 'ok', 7000);
  await loadDetail();
  render();
}

function handle(error) {
  if (error.checks) {
    const failed = error.checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`);
    toast(`${error.message} ${failed.join(' · ')}`, 'err', 12000);
  } else {
    toast(error.message, 'err', 9000);
  }
}

/** Offices further down the chain that this identity may transfer money to. */
const downstreamOffices = () =>
  state.actors
    .filter((a) => a.tier > (me()?.tier ?? 9) && a.tier <= 3 && a.permissions?.includes('MOVE_FUNDS'))
    .map((a) => ({ value: a.id, label: `${a.name} (${a.roleLabel})` }));

const externalOrgs = (roles = ['IMPLEMENTING_PARTNER', 'VENDOR', 'BENEFICIARY_GROUP']) =>
  state.actors.filter((a) => roles.includes(a.role)).map((a) => ({ value: a.id, label: `${a.name} (${a.roleLabel})` }));

const milestoneOptions = () =>
  (state.detail?.milestones ?? []).map((m) => ({ value: m.id, label: `${m.name} — ${moneyShort(m.amount)} (${titleCase(m.status)})` }));

const categoryOptions = () => {
  const f = state.detail?.programme?.funding;
  return [...(f?.earmarks ?? []), 'Administration'].map((c) => ({ value: c, label: c }));
};

const PANELS = [
  {
    permission: 'DONATE',
    title: 'Donate to this programme',
    description: 'Your donation is its own signed transaction. You can follow it from this page all the way to the people it reaches.',
    build: () =>
      form(
        [
          { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, placeholder: '5000' },
          { name: 'message', label: 'Message to the NGO', hint: 'optional', placeholder: 'For the kitchen gardens.' },
          { name: 'anonymous', label: 'Do not publish my name on the portal', type: 'checkbox' },
        ],
        {
          submitLabel: 'Sign & donate',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/donate`, { method: 'POST', body: values });
              await afterWrite(result, `Donation of ${money(values.amount)} recorded with an 80G receipt.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'MOVE_FUNDS',
    title: 'Move funds down the chain',
    description:
      'Money can only travel to a level below this one, and only if this office actually holds it on the programme ledger. A funder releasing a further tranche must also see a utilisation certificate for the last one.',
    build: () => {
      const receivers = downstreamOffices();
      if (!receivers.length) {
        return el(
          'div',
          { class: 'callout small' },
          'There is no office below this one on the network. Money leaves here as programme expenditure to a partner, vendor or community group rather than as an internal transfer.',
        );
      }
      return form(
        [
          { name: 'to', label: 'Receiving office', type: 'select', options: receivers },
          { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, placeholder: '2500000' },
          { name: 'purpose', label: 'Purpose', required: true, placeholder: 'Second tranche against the grant agreement' },
          { name: 'referenceNo', label: 'Bank / UTR reference', hint: 'optional', placeholder: 'UTR/2026/…' },
        ],
        {
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/transfer`, { method: 'POST', body: values });
              await afterWrite(result, `Transferred ${money(values.amount)} to ${nameOf(values.to)}.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      );
    },
  },
  {
    permission: 'ENGAGE_PARTNER',
    title: 'Engage an implementing partner or vendor',
    description: 'Records the agreement and the due-diligence position on chain, together with the partner\'s registration number.',
    build: () =>
      form(
        [
          { name: 'partner', label: 'Organisation', type: 'select', options: externalOrgs() },
          { name: 'scope', label: 'Scope of the agreement', required: true, placeholder: 'Community mobilisation and beneficiary tracking' },
          { name: 'value', label: 'Agreement value (₹)', type: 'number', required: true },
          { name: 'agreementRef', label: 'Agreement reference', placeholder: 'MOU/ASH-…/2026/…' },
          {
            name: 'dueDiligence',
            label: 'Due diligence',
            type: 'select',
            options: [
              { value: 'Completed', label: 'Completed' },
              { value: 'In progress', label: 'In progress' },
              { value: 'Waived by field office', label: 'Waived' },
            ],
          },
        ],
        {
          submitLabel: 'Sign & record agreement',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/partners`, { method: 'POST', body: values });
              await afterWrite(result, `Agreement with ${nameOf(values.partner)} recorded.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'SUBMIT_CLAIM',
    title: 'Submit a utilisation claim',
    description:
      'Itemised claims only, one line per item as "description | quantity | rate", so unit costs can be compared across programmes. The expenditure category decides which donor conditions apply.',
    build: () =>
      form(
        [
          { name: 'milestoneId', label: 'Against milestone', type: 'select', options: milestoneOptions() },
          { name: 'category', label: 'Expenditure category', type: 'select', options: categoryOptions() },
          { name: 'claimRef', label: 'Claim reference', placeholder: 'GVS/2026/084' },
          { name: 'beneficiariesClaimed', label: 'Beneficiaries covered by this claim', type: 'number', value: 0 },
          {
            name: 'items',
            label: 'Line items',
            type: 'textarea',
            rows: 4,
            placeholder: 'Hot cooked meals served (meal-day) | 24000 | 21.4\nCook training (person) | 40 | 6200',
          },
        ],
        {
          submitLabel: 'Sign & submit claim',
          onSubmit: async (values) => {
            const items = parseItems(values.items);
            if (!items.length) return toast('Add at least one line as "description | quantity | rate".', 'err');
            try {
              const result = await api(`/api/programmes/${state.programmeId}/claims`, {
                method: 'POST',
                body: {
                  milestoneId: values.milestoneId,
                  category: values.category,
                  claimRef: values.claimRef || undefined,
                  beneficiariesClaimed: values.beneficiariesClaimed,
                  items,
                },
              });
              await afterWrite(result, `Claim for ${money(items.reduce((s, i) => s + i.qty * i.rate, 0))} recorded.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'AUTHORISE_PAYMENT',
    title: 'Release programme expenditure',
    description:
      'Every condition is re-evaluated at the moment of payment: field proof, independent verification, beneficiary numbers, the donor\'s earmarks, the overhead cap and the foreign-contribution rules. A blocked payment can only proceed as a recorded override.',
    build: () => {
      const open = state.detail?.milestones.find((m) => m.status !== 'SETTLED') ?? state.detail?.milestones[0];
      const gateBox = el('div', {});

      const showGate = (milestoneId) => {
        const gate = state.detail?.gates?.[milestoneId];
        mount(
          gateBox,
          gate
            ? el(
                'div',
                { style: { margin: '4px 0 14px' } },
                el(
                  'div',
                  { class: 'row between', style: { marginBottom: '8px' } },
                  el('span', { class: 'small muted' }, 'Conditions checked by the contract'),
                  gate.allowed
                    ? el('span', { class: 'badge ok' }, `Ready to pay ${moneyShort(gate.payable)}`)
                    : el('span', { class: 'badge danger' }, `${gate.checks.filter((c) => !c.ok).length} condition(s) failing`),
                ),
                checklist(gate.checks),
              )
            : el('div', { class: 'empty small' }, 'No gate available.'),
        );
      };

      const node = form(
        [
          { name: 'milestoneId', label: 'Milestone', type: 'select', options: milestoneOptions(), value: open?.id, onChange: showGate },
          {
            name: 'claimRef',
            label: 'Claim to settle',
            hint: 'leave as "oldest unpaid" to follow the queue',
            type: 'select',
            options: [
              { value: '', label: 'Oldest unpaid claim' },
              ...(state.detail?.milestones ?? []).flatMap((m) =>
                m.unpaidClaims.map((c) => ({ value: c.claimRef, label: `${c.claimRef} · ${nameOf(c.raisedBy)} · ${moneyShort(c.amount)}` })),
              ),
            ],
          },
          {
            name: 'mode',
            label: 'Payment mode',
            type: 'select',
            options: [
              { value: 'BANK', label: 'Bank transfer' },
              { value: 'UPI', label: 'UPI' },
              { value: 'CASH', label: 'Cash (flagged by the risk engine)' },
            ],
          },
          { name: 'override', label: 'Force the payment despite failing conditions (recorded on chain as an override)', type: 'checkbox' },
        ],
        {
          submitLabel: 'Execute payment',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/pay`, {
                method: 'POST',
                body: { ...values, claimRef: values.claimRef || null },
              });
              const tx = result.transactions[0];
              await afterWrite(result, `${result.override ? 'OVERRIDDEN payment' : 'Payment'} of ${money(tx.amount)} to ${nameOf(tx.to)} released.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      );

      node.insertBefore(gateBox, node.querySelector('label:nth-of-type(1)')?.nextSibling ?? null);
      showGate(open?.id);
      return node;
    },
  },
  {
    permission: 'VERIFY_DELIVERY',
    title: 'Record a verification outcome',
    description:
      'Delivery can only be verified once geotagged field evidence exists, and the payment gate will refuse a verification signed by whoever uploaded that evidence.',
    build: () =>
      form(
        [
          { name: 'milestoneId', label: 'Milestone', type: 'select', options: milestoneOptions() },
          {
            name: 'decision',
            label: 'Decision',
            type: 'select',
            options: [
              { value: 'VERIFIED', label: 'Verified — delivery found as claimed' },
              { value: 'REJECTED', label: 'Rejected — not delivered or not as claimed' },
            ],
          },
          { name: 'beneficiariesConfirmed', label: 'Beneficiaries confirmed on the ground', type: 'number', hint: 'blank uses the field head count' },
          { name: 'remarks', label: 'Remarks', type: 'textarea', placeholder: 'Sampled 6 of 40 sites; registers tally with the head count …' },
        ],
        {
          submitLabel: 'Sign verification',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/verify`, { method: 'POST', body: values });
              await afterWrite(result, `Delivery recorded as ${values.decision.toLowerCase()}.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'SUBMIT_UTILISATION_CERTIFICATE',
    title: 'File a utilisation certificate',
    description:
      'Certifies to the funder how a tranche was spent. The certificate cannot claim more than the ledger actually shows, and the funder\'s next tranche is gated on it.',
    build: () =>
      form(
        [
          { name: 'milestoneId', label: 'Milestone', type: 'select', options: milestoneOptions() },
          { name: 'amountUtilised', label: 'Amount utilised (₹)', type: 'number', hint: 'blank certifies exactly what the ledger shows' },
          { name: 'certificateRef', label: 'Certificate reference', placeholder: 'UC/ASH/2026/03' },
          { name: 'remarks', label: 'Remarks', type: 'textarea', rows: 2 },
        ],
        {
          submitLabel: 'Sign & file certificate',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/utilisation-certificate`, { method: 'POST', body: values });
              await afterWrite(result, 'Utilisation certificate filed with the funder.');
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'SUB_GRANT',
    title: 'Sub-grant to another organisation',
    description:
      'Passing money to another organisation is allowed on domestic funds but always visible. On a foreign-contribution programme the ledger refuses it outright under FCRA §7.',
    build: () =>
      form(
        [
          { name: 'to', label: 'Sub-grantee', type: 'select', options: externalOrgs(['IMPLEMENTING_PARTNER', 'BENEFICIARY_GROUP']) },
          { name: 'amount', label: 'Amount (₹)', type: 'number', required: true },
          { name: 'scope', label: 'Scope passed on', required: true },
          { name: 'agreementRef', label: 'Sub-grant agreement reference' },
        ],
        {
          submitLabel: 'Sign & record sub-grant',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/sub-grant`, { method: 'POST', body: values });
              await afterWrite(result, `Sub-grant of ${money(values.amount)} to ${nameOf(values.to)} recorded.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'RECORD_PROCUREMENT',
    title: 'Record procurement',
    description: 'Links onward buying to the programme so that quantities can be reconciled against what was actually distributed.',
    build: () =>
      form(
        [
          { name: 'to', label: 'Supplier', type: 'select', options: externalOrgs(['VENDOR']) },
          { name: 'item', label: 'Item', required: true, placeholder: 'Fortified rice (quintal)' },
          { name: 'qty', label: 'Quantity', type: 'number', required: true },
          { name: 'unitRate', label: 'Unit rate (₹)', type: 'number', required: true },
          { name: 'category', label: 'Expenditure category', type: 'select', options: categoryOptions() },
          { name: 'invoiceRef', label: 'Supplier invoice reference' },
        ],
        {
          submitLabel: 'Sign & record procurement',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/procurement`, { method: 'POST', body: values });
              await afterWrite(result, `Procurement of ${money(values.qty * values.unitRate)} recorded.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'ADD_AUDIT_NOTE',
    title: 'Record an audit or compliance observation',
    description: 'Auditors and regulators cannot alter transactions. They append signed observations that stay attached to the programme forever.',
    build: () =>
      form(
        [
          {
            name: 'severity',
            label: 'Severity',
            type: 'select',
            options: [
              { value: 'OBSERVATION', label: 'Observation' },
              { value: 'SERIOUS', label: 'Serious irregularity' },
            ],
          },
          { name: 'note', label: 'Observation', type: 'textarea', required: true },
        ],
        {
          submitLabel: 'Sign & append note',
          onSubmit: async (values) => {
            try {
              const result = await api(`/api/programmes/${state.programmeId}/audit-notes`, { method: 'POST', body: values });
              await afterWrite(result, 'Observation appended.');
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
  {
    permission: 'COMMIT_GRANT',
    title: 'Commit a new grant',
    description:
      'Opens a programme ledger and holds the committed amount in the funder\'s wallet until tranches are released. Milestone percentages must total 100.',
    collapsed: true,
    build: () =>
      form(
        [
          { name: 'name', label: 'Programme name', required: true, placeholder: 'Adolescent health & anaemia programme' },
          { name: 'theme', label: 'Theme', value: 'Community development' },
          { name: 'description', label: 'Description', type: 'textarea', rows: 2 },
          {
            name: 'fundingType',
            label: 'Source of funds',
            type: 'select',
            options: [
              { value: 'CSR', label: 'Corporate CSR grant — 5% overhead cap' },
              { value: 'FOREIGN_FCRA', label: 'Foreign contribution (FCRA) — 20% cap, no onward grants' },
              { value: 'INSTITUTIONAL', label: 'Institutional grant — 15% cap' },
              { value: 'PUBLIC_DONATIONS', label: 'Public donations — 15% cap' },
            ],
          },
          { name: 'grantee', label: 'Grantee organisation', type: 'select', options: state.actors.filter((a) => a.role === 'NGO_HEAD_OFFICE').map((a) => ({ value: a.id, label: a.name })) },
          { name: 'grantAmount', label: 'Grant committed (₹)', type: 'number', required: true, placeholder: '5000000' },
          { name: 'targetBeneficiaries', label: 'Target beneficiaries', type: 'number', required: true, placeholder: '2500' },
          { name: 'benchmarkCostPerBeneficiary', label: 'Sector benchmark, cost per beneficiary (₹)', type: 'number', placeholder: '2000' },
          { name: 'earmarks', label: 'Purposes the grant may be spent on', hint: 'comma separated', value: 'Nutrition supplies, Training & mobilisation, Monitoring & evaluation' },
          { name: 'address', label: 'Programme area', required: true, placeholder: 'Bassi block, Jaipur, Rajasthan' },
          { name: 'lat', label: 'Latitude', type: 'number', step: 'any', required: true, value: 26.8512 },
          { name: 'lng', label: 'Longitude', type: 'number', step: 'any', required: true, value: 75.761 },
          { name: 'geofenceMeters', label: 'Geofence radius (m)', type: 'number', value: 1500 },
          { name: 'plannedEnd', label: 'Programme end date', type: 'date', value: '2027-03-31' },
          {
            name: 'milestonePlan',
            label: 'Milestone plan',
            hint: 'name | percentage | planned date',
            type: 'textarea',
            rows: 4,
            value:
              'Baseline & enrolment | 25 | 2026-11-15\nPhase 1 delivery | 35 | 2027-01-15\nPhase 2 delivery | 25 | 2027-02-20\nImpact assessment & audit | 15 | 2027-03-25',
          },
        ],
        {
          submitLabel: 'Sign & open the programme ledger',
          onSubmit: async (values) => {
            const milestonePlan = parseMilestones(values.milestonePlan);
            try {
              const result = await api('/api/programmes', {
                method: 'POST',
                body: {
                  name: values.name,
                  theme: values.theme,
                  description: values.description,
                  fundingType: values.fundingType,
                  grantee: values.grantee,
                  grantAmount: values.grantAmount,
                  targetBeneficiaries: values.targetBeneficiaries,
                  benchmarkCostPerBeneficiary: values.benchmarkCostPerBeneficiary,
                  earmarks: String(values.earmarks).split(',').map((s) => s.trim()).filter(Boolean),
                  site: { address: values.address, lat: values.lat, lng: values.lng, geofenceMeters: values.geofenceMeters },
                  plannedStart: new Date().toISOString().slice(0, 10),
                  plannedEnd: values.plannedEnd,
                  milestonePlan,
                },
              });
              state.programmeId = result.programme.id;
              localStorage.setItem('sevachain.programme', state.programmeId);
              await loadProgrammes();
              await afterWrite(result, `Programme ${result.programme.id} opened.`);
            } catch (error) {
              handle(error);
            }
          },
        },
      ),
  },
];

/* --------------------------------- render ------------------------------- */

function programmePicker() {
  const select = el(
    'select',
    {
      onchange: async (event) => {
        state.programmeId = event.target.value;
        localStorage.setItem('sevachain.programme', state.programmeId);
        await loadDetail();
        render();
      },
    },
    state.programmes.map((p) => el('option', { value: p.id, ...(p.id === state.programmeId ? { selected: 'selected' } : {}) }, `${p.id} · ${p.name}`)),
  );
  return el('div', { class: 'card tight' }, el('div', { class: 'row', style: { gap: '12px' } }, el('span', { class: 'small muted nowrap' }, 'Working on'), select));
}

function recentActivity() {
  const rows = [...(state.detail?.transactions ?? [])].reverse().slice(0, 6);
  return el(
    'div',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h3', {}, 'Last entries on this ledger')),
    el(
      'div',
      { class: 'list' },
      rows.map((tx) =>
        el(
          'div',
          { class: 'list-item' },
          el('span', { class: 'chip' }, `#${tx.blockIndex}`),
          el(
            'div',
            {},
            el('div', { class: 'small' }, titleCase(tx.type), tx.amount ? ` · ${money(tx.amount)}` : ''),
            el('div', { class: 'tiny faint' }, `${nameOf(tx.signedBy)} · ${dateTime(tx.timestamp)}`),
          ),
        ),
      ),
    ),
  );
}

function render() {
  mount('#identity', identityCard());
  mount('#snapshot', snapshotCard());

  const actor = me();
  if (!actor) {
    mount('#panels', el('div', { class: 'card empty' }, 'Sign in with a digital identity on the right to record ledger entries.'));
    return;
  }

  const available = PANELS.filter((panel) => has(panel.permission));
  mount(
    '#panels',
    programmePicker(),
    available.length
      ? available.map((panel) =>
          el(
            'section',
            { class: 'card' },
            el('div', { class: 'card-head' }, el('h2', {}, panel.title), el('span', { class: 'badge muted' }, titleCase(panel.permission))),
            el('p', { class: 'small muted', style: { marginTop: '-6px' } }, panel.description),
            state.detail || panel.permission === 'COMMIT_GRANT' ? panel.build() : loading(),
          ),
        )
      : el('div', { class: 'card empty' }, `The ${actor.roleLabel} role has no write permission on a programme ledger.`),
    state.detail ? recentActivity() : null,
  );
}

async function loadProgrammes() {
  const { programmes } = await api('/api/programmes');
  state.programmes = programmes;
  if (!state.programmeId || !programmes.some((p) => p.id === state.programmeId)) {
    state.programmeId = programmes[0]?.id ?? null;
  }
}

async function loadDetail() {
  state.detail = state.programmeId ? await api(`/api/programmes/${state.programmeId}`) : null;
}

async function boot() {
  mount('#panels', loading());
  const [{ actors }] = await Promise.all([api('/api/actors')]);
  state.actors = actors;
  await loadProgrammes();
  await loadDetail();
  render();
}

boot().catch((error) => mount('#panels', el('div', { class: 'card empty' }, error.message)));
