/* Shared helpers for every page of the prototype. */

const SESSION_KEY = 'sevachain.session';

export const session = {
  get() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY)) ?? null;
    } catch {
      return null;
    }
  },
  set(value) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(value));
  },
  clear() {
    localStorage.removeItem(SESSION_KEY);
  },
};

export async function api(path, { method = 'GET', body } = {}) {
  const current = session.get();
  const response = await fetch(path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(current?.token ? { authorization: `Bearer ${current.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error ?? `Request failed (${response.status})`);
    error.checks = payload.checks;
    error.status = response.status;
    throw error;
  }
  return payload;
}

/* ------------------------------ formatting ------------------------------ */

export const money = (n) => `₹${Math.round(n ?? 0).toLocaleString('en-IN')}`;

export function moneyShort(n) {
  const v = Math.round(n ?? 0);
  if (Math.abs(v) >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (Math.abs(v) >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${v.toLocaleString('en-IN')}`;
}

export const date = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const dateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

export const shortHash = (h) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '—');

const ACRONYMS = { iot: 'IoT', gps: 'GPS', utr: 'UTR', uc: 'UC', ngo: 'NGO', csr: 'CSR', fcra: 'FCRA', id: 'ID', gstin: 'GSTIN', tx: 'Tx' };

export const titleCase = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b[\w]+/g, (word) => ACRONYMS[word] ?? word.charAt(0).toUpperCase() + word.slice(1));

/* --------------------------------- DOM --------------------------------- */

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat(3)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export function mount(target, ...nodes) {
  const host = typeof target === 'string' ? $(target) : target;
  host.replaceChildren(...nodes.flat(3).filter(Boolean));
  return host;
}

export function toast(message, kind = 'ok', ms = 5200) {
  let host = $('.toast-host');
  if (!host) document.body.append((host = el('div', { class: 'toast-host' })));
  const node = el('div', { class: `toast ${kind}` }, message);
  host.append(node);
  setTimeout(() => node.remove(), ms);
}

/* ------------------------------ components ------------------------------ */

const NAV = [
  { href: '/', label: 'Donor & public portal' },
  { href: '/gov', label: 'NGO console' },
  { href: '/field', label: 'Field app' },
  { href: '/audit', label: 'Audit & compliance' },
];

export function topbar(active) {
  const current = session.get();
  return el(
    'header',
    { class: 'topbar' },
    el(
      'a',
      { class: 'brand', href: '/', style: { color: 'inherit', textDecoration: 'none' } },
      el('span', { class: 'mark' }, '₹'),
      el('span', {}, 'SevaChain', el('small', {}, 'NGO fund traceability network')),
    ),
    el('nav', { class: 'nav' }, NAV.map((item) => el('a', { href: item.href, class: item.href === active ? 'active' : '' }, item.label))),
    current
      ? el(
          'div',
          { class: 'row', style: { gap: '8px', marginLeft: '10px' } },
          el('span', { class: 'badge info' }, current.actor.roleLabel),
          el('button', { class: 'btn small ghost', onclick: () => { session.clear(); location.reload(); } }, 'Sign out'),
        )
      : null,
  );
}

export function statusBadge(status) {
  const map = {
    SETTLED: 'ok',
    VERIFIED: 'info',
    EVIDENCE_SUBMITTED: 'warn',
    PENDING: 'muted',
  };
  return el('span', { class: `badge ${map[status] ?? 'muted'}` }, titleCase(status));
}

export function riskBadge(risk) {
  const map = { LOW: 'ok', MEDIUM: 'warn', HIGH: 'danger', CRITICAL: 'danger' };
  return el('span', { class: `badge ${map[risk.band] ?? 'muted'}` }, el('span', { class: 'dot' }), `Risk ${risk.score} · ${titleCase(risk.band)}`);
}

export function stat(label, value, sub) {
  return el('div', { class: 'card tight stat' }, el('div', { class: 'label' }, label), el('div', { class: 'value' }, value), sub ? el('div', { class: 'sub' }, sub) : null);
}

export function bar(percent, kind = '') {
  return el('div', { class: `bar ${kind}` }, el('span', { style: { width: `${Math.max(0, Math.min(100, percent))}%` } }));
}

export function gauge(score, band) {
  const color = band === 'LOW' ? 'var(--accent)' : band === 'MEDIUM' ? 'var(--warn)' : 'var(--danger)';
  return el(
    'div',
    { class: 'gauge' },
    el('div', { class: 'ring', style: { '--pct': String(score), '--ring-color': color } }, el('span', {}, String(score))),
  );
}

export function checklist(checks) {
  return el(
    'div',
    { class: 'checklist' },
    checks.map((c) =>
      el(
        'div',
        { class: `check ${c.ok ? 'pass' : 'fail'}` },
        el('span', { class: 'icon' }, c.ok ? '✓' : '✕'),
        el('span', {}, c.label, c.detail ? el('div', { class: 'detail' }, c.detail) : null),
      ),
    ),
  );
}

/**
 * Small offline site map. Deliberately not a tile map: the prototype must run
 * without any external network, and the only thing that matters visually is
 * how far each capture sits from the programme area.
 */
export function siteMap(site, points, size = 260) {
  const spanMeters = Math.max(
    site.geofenceMeters * 4,
    ...points.map((p) => (p.distanceMeters ?? 0) * 2.6),
    400,
  );
  const scale = size / spanMeters;
  const centre = size / 2;
  const metresPerDegLat = 111320;
  const metresPerDegLng = 111320 * Math.cos((site.lat * Math.PI) / 180);

  const toXy = (p) => ({
    x: centre + (p.lng - site.lng) * metresPerDegLng * scale,
    y: centre - (p.lat - site.lat) * metresPerDegLat * scale,
  });

  const svgNs = 'http://www.w3.org/2000/svg';
  const make = (tag, attrs) => {
    const node = document.createElementNS(svgNs, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const svg = make('svg', { class: 'minimap', width: size, height: size, viewBox: `0 0 ${size} ${size}` });

  for (let i = 1; i <= 4; i += 1) {
    svg.append(make('line', { x1: (size / 4) * i, y1: 0, x2: (size / 4) * i, y2: size, stroke: 'rgba(151,166,196,0.09)' }));
    svg.append(make('line', { x1: 0, y1: (size / 4) * i, x2: size, y2: (size / 4) * i, stroke: 'rgba(151,166,196,0.09)' }));
  }
  svg.append(make('circle', { cx: centre, cy: centre, r: site.geofenceMeters * scale, fill: 'rgba(53,214,164,0.10)', stroke: 'rgba(53,214,164,0.55)', 'stroke-dasharray': '5 4' }));
  svg.append(make('circle', { cx: centre, cy: centre, r: 4.5, fill: '#35d6a4' }));

  const label = make('text', { x: centre + 8, y: centre - 7, fill: '#97a6c4', 'font-size': '10' });
  label.textContent = 'Programme area';
  svg.append(label);

  points.forEach((p, i) => {
    const { x, y } = toXy(p);
    const cx = Math.max(7, Math.min(size - 7, x));
    const cy = Math.max(7, Math.min(size - 7, y));
    const inside = p.withinGeofence;
    svg.append(make('line', { x1: centre, y1: centre, x2: cx, y2: cy, stroke: inside ? 'rgba(53,214,164,0.4)' : 'rgba(255,107,107,0.45)', 'stroke-dasharray': '3 3' }));
    svg.append(make('circle', { cx, cy, r: 5.5, fill: inside ? '#58a6ff' : '#ff6b6b', stroke: '#0b1220', 'stroke-width': '1.5' }));
    const tag = make('text', { x: cx + 8, y: cy + 4, fill: inside ? '#97a6c4' : '#ff9f9f', 'font-size': '10' });
    tag.textContent = `${i + 1} · ${p.distanceMeters} m`;
    svg.append(tag);
  });

  const scaleText = make('text', { x: 8, y: size - 8, fill: '#6b7c9e', 'font-size': '9.5' });
  scaleText.textContent = `grid ≈ ${Math.round(spanMeters / 4)} m · geofence ${site.geofenceMeters} m`;
  svg.append(scaleText);
  return svg;
}

export function loading(text = 'Loading ledger…') {
  return el('div', { class: 'empty' }, text);
}
