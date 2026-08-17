import {
  api, dateTime, el, loading, money, mount, session, shortHash, siteMap,
  statusBadge, titleCase, toast, topbar,
} from './app.js';

mount('#topbar', topbar('/field'));

const state = {
  actors: [],
  programmes: [],
  programmeId: localStorage.getItem('sevachain.programme') ?? null,
  detail: null,
  milestoneId: null,
  gps: null,
  photo: null,
  kind: 'PHOTO',
};

const me = () => session.get()?.actor ?? null;
const nameOf = (id) => state.actors.find((a) => a.id === id)?.name ?? id;
const milestone = () => state.detail?.milestones.find((m) => m.id === state.milestoneId) ?? null;

/* -------------------------------- sign in ------------------------------- */

function signIn() {
  const eligible = state.actors.filter((a) => a.permissions.includes('SUBMIT_EVIDENCE') || a.permissions.includes('VERIFY_DELIVERY'));
  const select = el('select', {}, eligible.map((a) => el('option', { value: a.id }, `${a.name} — ${a.roleLabel}`)));
  return el(
    'section',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', {}, 'Sign in with your field identity')),
    el('label', { class: 'field' }, el('span', {}, 'Identity'), select),
    el('label', { class: 'field' }, el('span', {}, 'PIN'), el('input', { id: 'pin', type: 'password', value: '1234' })),
    el(
      'button',
      {
        class: 'btn primary block',
        onclick: async () => {
          try {
            session.set(await api('/api/session/login', { method: 'POST', body: { actorId: select.value, pin: document.querySelector('#pin').value } }));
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

/* --------------------------------- capture ------------------------------ */

const jitter = (metres) => (Math.random() - 0.5) * 2 * (metres / 111320);

function setGps(gps, label) {
  state.gps = gps;
  toast(label, 'ok', 3500);
  render();
}

function gpsPanel() {
  const site = state.detail.programme.site;
  const gps = state.gps;
  const distance = gps ? haversine(site, gps) : null;

  return el(
    'section',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', {}, '1 · Capture location'), el('span', { class: 'hint' }, `Geofence ${site.geofenceMeters} m`)),
    el(
      'div',
      { class: 'row', style: { gap: '8px' } },
      el(
        'button',
        {
          class: 'btn',
          onclick: () => {
            if (!navigator.geolocation) return toast('This device has no geolocation API.', 'err');
            navigator.geolocation.getCurrentPosition(
              (pos) => setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) }, 'Device GPS captured.'),
              (error) => toast(`GPS unavailable: ${error.message}`, 'err'),
              { enableHighAccuracy: true, timeout: 8000 },
            );
          },
        },
        'Use device GPS',
      ),
      el(
        'button',
        {
          class: 'btn primary',
          onclick: () => setGps({ lat: site.lat + jitter(120), lng: site.lng + jitter(120), accuracy: 6 }, 'Simulated on-site capture.'),
        },
        'Simulate on-site capture',
      ),
      el(
        'button',
        {
          class: 'btn danger',
          onclick: () => setGps({ lat: site.lat + 0.028, lng: site.lng + 0.011, accuracy: 30 }, 'Simulated capture away from the site.'),
        },
        'Simulate off-site capture',
      ),
    ),
    el('p', { class: 'tiny faint' }, 'The demo runs far from the seeded programme sites, so the simulated options stand in for standing on site.'),
    gps
      ? el(
          'div',
          { class: 'row', style: { gap: '16px', marginTop: '10px', alignItems: 'flex-start' } },
          el(
            'div',
            {},
            el('div', { class: 'mono small' }, `${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)}`),
            el('div', { class: 'tiny faint' }, `accuracy ±${gps.accuracy ?? '?'} m`),
            el(
              'div',
              { style: { marginTop: '8px' } },
              distance <= site.geofenceMeters
                ? el('span', { class: 'badge ok' }, `${distance} m from site · inside geofence`)
                : el('span', { class: 'badge danger' }, `${distance} m from site · outside geofence`),
            ),
            distance > site.geofenceMeters
              ? el('p', { class: 'tiny', style: { color: 'var(--danger)', maxWidth: '38ch' } }, 'This upload will be recorded, but the smart contract will not accept it as proof of work and the risk engine will flag it.')
              : null,
          ),
          siteMap(site, [{ lat: gps.lat, lng: gps.lng, distanceMeters: distance, withinGeofence: distance <= site.geofenceMeters }], 190),
        )
      : el('div', { class: 'empty small' }, 'No location captured yet.'),
  );
}

function haversine(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Draws a stand-in site photograph, stamped with the captured coordinates. */
function drawPhoto(caption) {
  const canvas = el('canvas', { width: 640, height: 420 });
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 420);
  gradient.addColorStop(0, '#cfd9e4');
  gradient.addColorStop(1, '#8fa08c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 640, 420);
  ctx.fillStyle = 'rgba(60,90,60,0.55)';
  ctx.fillRect(0, 280, 640, 140);
  ctx.fillStyle = 'rgba(120,110,95,0.75)';
  ctx.fillRect(40, 230, 560, 70);
  ctx.fillStyle = '#f4c542';
  ctx.beginPath();
  ctx.arc(548, 74, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#12212f';
  ctx.font = 'bold 26px Helvetica, Arial';
  ctx.fillText(caption.slice(0, 34), 26, 54);
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px Courier, monospace';
  ctx.fillText(`GPS ${state.gps.lat.toFixed(5)}, ${state.gps.lng.toFixed(5)}`, 26, 384);
  ctx.fillText(new Date().toLocaleString('en-IN'), 26, 406);
  return canvas.toDataURL('image/png');
}

function evidencePanel() {
  const m = milestone();
  const noteInput = el('textarea', { placeholder: 'Describe what was delivered and to whom…', rows: 3 });
  const countInput = el('input', { type: 'number', min: '0', placeholder: '0', value: '0' });
  const registerInput = el('input', { placeholder: 'chomu-meal-attendance-register-aug-2026' });
  const kindSelect = el(
    'select',
    { onchange: (e) => { state.kind = e.target.value; } },
    [
      { v: 'PHOTO', l: 'Field photograph' },
      { v: 'DOCUMENT', l: 'Register / signed document' },
      { v: 'DRONE', l: 'Drone / aerial survey' },
      { v: 'IOT', l: 'Sensor reading (cold chain, water quality)' },
    ].map((o) => el('option', { value: o.v }, o.l)),
  );
  const preview = el('div', {});
  const fileInput = el('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'environment',
    onchange: (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.photo = { name: file.name, base64: reader.result };
        mount(preview, el('img', { src: reader.result, style: { width: '100%', maxWidth: '320px', borderRadius: '10px', marginTop: '8px' } }));
      };
      reader.readAsDataURL(file);
    },
  });

  return el(
    'section',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', {}, '2 · Attach evidence'), el('span', { class: 'hint' }, m ? m.name : '')),
    el('label', { class: 'field' }, el('span', {}, 'Evidence type'), kindSelect),
    el('label', { class: 'field' }, el('span', {}, 'Observation note'), noteInput),
    el('label', { class: 'field' }, el('span', {}, 'People counted at this activity'), countInput),
    el(
      'label',
      { class: 'field' },
      el('span', {}, 'Beneficiary register', el('span', { class: 'faint' }, ' — only its hash goes on chain, never the names')),
      registerInput,
    ),
    el('label', { class: 'field' }, el('span', {}, 'Photograph', el('span', { class: 'faint' }, ' — camera or file')), fileInput),
    preview,
    el(
      'button',
      {
        class: 'btn ghost small',
        onclick: () => {
          if (!state.gps) return toast('Capture the location first.', 'err');
          const dataUrl = drawPhoto(noteInput.value || (m?.name ?? 'Site progress'));
          state.photo = { name: 'field-capture.png', base64: dataUrl };
          mount(preview, el('img', { src: dataUrl, style: { width: '100%', maxWidth: '320px', borderRadius: '10px', marginTop: '8px' } }));
          toast('Stand-in photograph generated and stamped with the captured GPS.', 'ok');
        },
      },
      'Generate a stand-in site photograph',
    ),
    el('div', { class: 'divider' }),
    el(
      'button',
      {
        class: 'btn primary block',
        onclick: async (event) => {
          if (!state.gps) return toast('Capture the location first.', 'err');
          if (!state.milestoneId) return toast('Select a milestone.', 'err');
          event.target.disabled = true;
          try {
            const result = await api(`/api/programmes/${state.programmeId}/evidence`, {
              method: 'POST',
              body: {
                milestoneId: state.milestoneId,
                kind: state.kind,
                note: noteInput.value,
                gps: state.gps,
                photo: state.photo,
                beneficiariesCounted: Number(countInput.value) || 0,
                beneficiaryRegister: registerInput.value.trim() || null,
                capturedAt: new Date().toISOString(),
              },
            });
            const geo = result.transactions[0].data.geo;
            toast(
              `Evidence anchored in block #${result.block.index} (${shortHash(result.block.hash)}). ${geo.withinGeofence ? `Accepted: ${geo.distanceMeters} m from site.` : `Flagged: ${geo.distanceMeters} m from site, outside the ${geo.limit} m geofence.`}`,
              geo.withinGeofence ? 'ok' : 'err',
              9000,
            );
            state.photo = null;
            await loadDetail();
            render();
          } catch (error) {
            toast(error.message, 'err');
          } finally {
            event.target.disabled = false;
          }
        },
      },
      'Sign & upload to ledger',
    ),
  );
}

function inspectionPanel() {
  const m = milestone();
  const remarks = el('textarea', { placeholder: 'Sampled 6 of 40 sites; registers tally with the head count…', rows: 3 });
  const confirmed = el('input', { type: 'number', min: '0', value: String(m.beneficiariesVerified ?? 0) });
  const submitters = new Set(m.evidence.map((e) => e.submittedBy));
  const conflict = submitters.has(me().id);

  return el(
    'section',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', {}, '3 · Sign the verification'), el('span', { class: 'hint' }, `${m.evidence.length} upload(s) on record`)),
    conflict
      ? el(
          'div',
          { class: 'callout warn' },
          'You uploaded evidence for this milestone. Your approval will be recorded, but the separation-of-duties condition will fail and payment stays blocked.',
        )
      : null,
    el('label', { class: 'field' }, el('span', {}, 'Beneficiaries you confirmed in person'), confirmed),
    el('label', { class: 'field' }, el('span', {}, 'Verification remarks'), remarks),
    el(
      'div',
      { class: 'row', style: { gap: '8px' } },
      el(
        'button',
        { class: 'btn primary', onclick: () => submitInspection('VERIFIED', remarks.value, Number(confirmed.value)) },
        'Verify — delivery found as claimed',
      ),
      el('button', { class: 'btn danger', onclick: () => submitInspection('REJECTED', remarks.value, Number(confirmed.value)) }, 'Reject'),
    ),
  );
}

async function submitInspection(decision, remarks, beneficiariesConfirmed) {
  try {
    const result = await api(`/api/programmes/${state.programmeId}/verify`, {
      method: 'POST',
      body: { milestoneId: state.milestoneId, decision, remarks, beneficiariesConfirmed },
    });
    toast(`Verification signed as ${decision.toLowerCase()} and sealed in block #${result.block.index}.`, decision === 'VERIFIED' ? 'ok' : 'err', 8000);
    await loadDetail();
    render();
  } catch (error) {
    toast(error.message, 'err', 8000);
  }
}

/* --------------------------------- render ------------------------------- */

function selectorCard() {
  const programmeSelect = el(
    'select',
    {
      onchange: async (event) => {
        state.programmeId = event.target.value;
        localStorage.setItem('sevachain.programme', state.programmeId);
        state.milestoneId = null;
        state.gps = null;
        await loadDetail();
        render();
      },
    },
    state.programmes.map((p) => el('option', { value: p.id, ...(p.id === state.programmeId ? { selected: 'selected' } : {}) }, p.name)),
  );

  const milestoneSelect = el(
    'select',
    {
      onchange: (event) => {
        state.milestoneId = event.target.value;
        render();
      },
    },
    (state.detail?.milestones ?? []).map((m) =>
      el('option', { value: m.id, ...(m.id === state.milestoneId ? { selected: 'selected' } : {}) }, `${m.name} — ${titleCase(m.status)}`),
    ),
  );

  return el(
    'section',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', {}, 'Assignment')),
    el('label', { class: 'field' }, el('span', {}, 'Programme'), programmeSelect),
    el('label', { class: 'field' }, el('span', {}, 'Milestone'), milestoneSelect),
    state.detail
      ? el(
          'div',
          { class: 'small muted' },
          `${state.detail.programme.site.address} · `,
          el('span', { class: 'mono tiny' }, `${state.detail.programme.site.lat.toFixed(5)}, ${state.detail.programme.site.lng.toFixed(5)}`),
        )
      : null,
  );
}

function historyCard() {
  const m = milestone();
  if (!m) return null;
  return el(
    'section',
    { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', {}, 'Evidence on this milestone'), statusBadge(m.status)),
    m.evidence.length
      ? el(
          'div',
          { class: 'list' },
          m.evidence.map((e, i) =>
            el(
              'div',
              { class: 'list-item' },
              e.photoUrl ? el('img', { src: e.photoUrl, style: { width: '84px', height: '58px', objectFit: 'cover', borderRadius: '8px' } }) : el('span', { class: 'chip' }, e.kind),
              el(
                'div',
                { style: { flex: '1' } },
                el('div', { class: 'small' }, e.note || titleCase(e.kind)),
                el('div', { class: 'tiny faint' }, `${nameOf(e.submittedBy)} · ${dateTime(e.capturedAt)}`),
              ),
              e.geo.withinGeofence ? el('span', { class: 'badge ok' }, `${e.geo.distanceMeters} m`) : el('span', { class: 'badge danger' }, `${e.geo.distanceMeters} m`),
            ),
          ),
        )
      : el('div', { class: 'empty small' }, 'Nothing uploaded for this milestone yet.'),
    m.verification
      ? el('div', { class: 'callout', style: { marginTop: '10px' } }, `Already verified by ${nameOf(m.verification.verifiedBy)}: ${m.verification.remarks}`)
      : null,
    m.payments.length
      ? el('div', { class: 'callout', style: { marginTop: '10px' } }, `Paid ${money(m.paidAmount)} to ${nameOf(m.payments[0].to)}.`)
      : null,
  );
}

function render() {
  const actor = me();
  if (!actor) return mount('#app', signIn());
  if (!state.detail) return mount('#app', loading());
  if (!state.milestoneId) state.milestoneId = state.detail.milestones.find((m) => m.status !== 'SETTLED')?.id ?? state.detail.milestones[0]?.id;

  const canSubmit = actor.permissions.includes('SUBMIT_EVIDENCE');
  const canVerify = actor.permissions.includes('VERIFY_DELIVERY') && (milestone()?.evidence.length ?? 0) > 0;

  mount(
    '#app',
    el(
      'div',
      { class: 'card tight row between' },
      el('div', {}, el('div', { style: { fontWeight: 650 } }, actor.name), el('div', { class: 'tiny faint' }, `${actor.roleLabel} · key ${actor.fingerprint}`)),
      el('span', { class: 'badge info' }, 'On duty'),
    ),
    selectorCard(),
    canSubmit ? gpsPanel() : null,
    canSubmit ? evidencePanel() : null,
    canVerify ? inspectionPanel() : null,
    historyCard(),
  );
}

async function loadDetail() {
  state.detail = state.programmeId ? await api(`/api/programmes/${state.programmeId}`) : null;
}

async function boot() {
  mount('#app', loading());
  const [{ actors }, { programmes }] = await Promise.all([api('/api/actors'), api('/api/programmes')]);
  state.actors = actors;
  state.programmes = programmes;
  if (!state.programmeId || !programmes.some((p) => p.id === state.programmeId)) state.programmeId = programmes[0]?.id ?? null;
  await loadDetail();
  render();
}

boot().catch((error) => mount('#app', el('div', { class: 'card empty' }, error.message)));
