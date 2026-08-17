/**
 * Renders the fund-flow diagram: funders and donors at the top, then the NGO's
 * head office, chapter and field offices, down to the partners, vendors and
 * beneficiary groups actually paid. Parallel transfers between the same two
 * parties are aggregated into one arrow so the picture stays readable; the
 * ledger table below carries every individual entry.
 */
const NS = 'http://www.w3.org/2000/svg';

const TYPE_STYLE = {
  GRANT_COMMITTED: { colour: '#a78bfa', label: 'Grant committed', dash: '6 4' },
  DONATION: { colour: '#35d6a4', label: 'Public donation' },
  GRANT_TRANCHE: { colour: '#58a6ff', label: 'Grant tranche to the NGO' },
  INTERNAL_TRANSFER: { colour: '#58a6ff', label: 'Transfer within the NGO', dash: '2 3' },
  PROGRAMME_EXPENDITURE: { colour: '#35d6a4', label: 'Payment to partner / vendor' },
  BENEFICIARY_TRANSFER: { colour: '#f5b544', label: 'Direct transfer to a community group' },
  SUB_GRANT: { colour: '#ff6b6b', label: 'Onward sub-grant' },
  PROCUREMENT: { colour: '#f5b544', label: 'Procurement by the partner' },
};

/**
 * Role names are written out in full everywhere else, but a 196px node cannot
 * hold "Vendor / Service Provider" beside a balance, so the diagram uses its
 * own short forms.
 */
const SHORT_ROLE = {
  CSR_FUNDER: 'CSR funder',
  INSTITUTIONAL_FUNDER: 'Institutional funder',
  DONOR: 'Donor',
  NGO_HEAD_OFFICE: 'Head office',
  REGIONAL_CHAPTER: 'State chapter',
  FIELD_OFFICE: 'Field office',
  FIELD_COORDINATOR: 'Field coordinator',
  INDEPENDENT_MONITOR: 'Monitor',
  IMPLEMENTING_PARTNER: 'Partner NGO',
  VENDOR: 'Vendor',
  BENEFICIARY_GROUP: 'Community group',
  AUDITOR: 'Auditor',
  REGULATOR: 'Regulator',
};

const svgEl = (tag, attrs = {}, text) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
};

const shortMoney = (v) =>
  Math.abs(v) >= 10000000 ? `₹${(v / 10000000).toFixed(2)} Cr` : Math.abs(v) >= 100000 ? `₹${(v / 100000).toFixed(1)} L` : `₹${v.toLocaleString('en-IN')}`;

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function fundFlowDiagram(view, actorsById) {
  const NODE_W = 196;
  const NODE_H = 50;
  const NODE_GAP = 26;
  const ROW_GAP = 112;
  const PAD_X = 26;
  const PAD_TOP = 30;

  const nodes = new Map();
  const ensure = (id) => {
    const key = id ?? 'CONSOLIDATED_FUND';
    if (nodes.has(key)) return nodes.get(key);
    const actor = id ? actorsById.get(id) : null;
    const node = {
      key,
      label: actor?.name ?? (id ? id : 'Committed funding'),
      role: (actor && SHORT_ROLE[actor.role]) ?? actor?.roleLabel ?? 'Grant commitment',
      tier: id ? (actor?.tier ?? 5) : -1,
      balance: view.balances[key] ?? 0,
      inflow: 0,
      outflow: 0,
    };
    nodes.set(key, node);
    return node;
  };

  const edges = new Map();
  for (const flow of view.flows) {
    const from = ensure(flow.from);
    const to = ensure(flow.to);
    from.outflow += flow.amount;
    to.inflow += flow.amount;
    const key = `${from.key}->${to.key}:${flow.type}`;
    if (!edges.has(key)) edges.set(key, { from, to, type: flow.type, amount: 0, count: 0 });
    const edge = edges.get(key);
    edge.amount += flow.amount;
    edge.count += 1;
  }

  // Roles give a first guess at which row a party belongs in, but money
  // sometimes moves sideways — a partner sub-granting to another partner. Push
  // the receiver down a row until every arrow points downwards, otherwise those
  // transfers are drawn as stubs looping back into their own row.
  for (let pass = 0; pass < nodes.size; pass += 1) {
    let moved = false;
    for (const edge of edges.values()) {
      if (edge.to.tier <= edge.from.tier) {
        edge.to.tier = edge.from.tier + 1;
        moved = true;
      }
    }
    if (!moved) break;
  }

  const tiers = [...new Set([...nodes.values()].map((n) => n.tier))].sort((a, b) => a - b);
  const rows = tiers.map((tier) => [...nodes.values()].filter((n) => n.tier === tier));
  const widest = Math.max(...rows.map((r) => r.length));
  const width = Math.max(760, PAD_X * 2 + widest * NODE_W + (widest - 1) * NODE_GAP);
  const height = PAD_TOP + rows.length * ROW_GAP + 24;

  rows.forEach((row, rowIndex) => {
    const rowWidth = row.length * NODE_W + (row.length - 1) * NODE_GAP;
    const startX = (width - rowWidth) / 2;
    row.forEach((node, i) => {
      node.x = startX + i * (NODE_W + NODE_GAP);
      node.y = PAD_TOP + rowIndex * ROW_GAP;
    });
  });

  const svg = svgEl('svg', { class: 'flow', width, height, viewBox: `0 0 ${width} ${height}` });
  const maxAmount = Math.max(...[...edges.values()].map((e) => e.amount), 1);

  for (const edge of edges.values()) {
    const style = TYPE_STYLE[edge.type] ?? { colour: '#97a6c4' };
    const x1 = edge.from.x + NODE_W / 2;
    const y1 = edge.from.y + NODE_H;
    const x2 = edge.to.x + NODE_W / 2;
    const y2 = edge.to.y;
    const midY = (y1 + y2) / 2;
    const stroke = 1.6 + (edge.amount / maxAmount) * 4.4;

    svg.append(
      svgEl('path', {
        d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2 - 6}`,
        fill: 'none',
        stroke: style.colour,
        'stroke-width': stroke.toFixed(2),
        'stroke-opacity': 0.72,
        ...(style.dash ? { 'stroke-dasharray': style.dash } : {}),
      }),
    );
    svg.append(svgEl('path', { d: `M ${x2 - 4.5} ${y2 - 7} L ${x2} ${y2 - 1} L ${x2 + 4.5} ${y2 - 7} Z`, fill: style.colour, 'fill-opacity': 0.9 }));

    // Labels sit on top of curves and sometimes of a node, so they are painted
    // with a dark outline underneath to stay readable.
    const labelX = (x1 + x2) / 2 + (x1 === x2 ? 10 : 0);
    const outline = { stroke: '#0b1220', 'stroke-width': 3.5, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };
    svg.append(
      svgEl('text', { x: labelX, y: midY - 2, fill: style.colour, 'font-size': 11, 'font-weight': 650, 'text-anchor': 'middle', ...outline }, shortMoney(edge.amount)),
    );
    if (edge.count > 1) {
      svg.append(
        svgEl('text', { x: labelX, y: midY + 11, fill: '#8496b8', 'font-size': 9.5, 'text-anchor': 'middle', ...outline }, `${edge.count} transfers`),
      );
    }
  }

  for (const node of nodes.values()) {
    const group = svgEl('g', {});
    group.append(
      svgEl('rect', {
        x: node.x, y: node.y, width: NODE_W, height: NODE_H, rx: 11,
        fill: node.tier === -1 ? 'rgba(53,214,164,0.10)' : 'rgba(29,43,72,0.95)',
        stroke: node.tier === -1 ? 'rgba(53,214,164,0.5)' : '#26365a',
      }),
    );
    const holding = node.balance > 0 ? `holds ${shortMoney(node.balance)}` : null;
    group.append(svgEl('text', { x: node.x + 12, y: node.y + 20, fill: '#e8eefc', 'font-size': 11.5, 'font-weight': 650 }, clip(node.label, 28)));
    // The role shares its line with the balance, so it gets whatever room the
    // balance leaves rather than running into it.
    group.append(svgEl('text', { x: node.x + 12, y: node.y + 35, fill: '#6b7c9e', 'font-size': 9.5 }, clip(node.role, holding ? 20 : 34)));
    if (holding) {
      group.append(svgEl('text', { x: node.x + NODE_W - 12, y: node.y + 35, fill: '#f5b544', 'font-size': 10, 'text-anchor': 'end' }, holding));
    }
    svg.append(group);
  }

  return { svg, legend: [...new Set(view.flows.map((f) => f.type))].map((t) => ({ type: t, ...(TYPE_STYLE[t] ?? {}) })) };
}
