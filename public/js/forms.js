import { el } from './app.js';

/**
 * Minimal declarative form builder so each console action stays a short data
 * description instead of thirty lines of DOM plumbing.
 */
export function form(fields, { submitLabel = 'Sign & record on ledger', onSubmit, tone = 'primary' }) {
  const inputs = new Map();

  const node = el(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        const button = node.querySelector('button[type=submit]');
        const values = {};
        for (const [name, input] of inputs) {
          const field = fields.find((f) => f.name === name);
          let value = input.value;
          if (field.type === 'number') value = value === '' ? null : Number(value);
          if (field.type === 'checkbox') value = input.checked;
          values[name] = value;
        }
        button.disabled = true;
        const original = button.textContent;
        button.textContent = 'Signing…';
        try {
          await onSubmit(values, node);
        } finally {
          button.disabled = false;
          button.textContent = original;
        }
      },
    },
    fields.map((field) => {
      if (field.type === 'static') return el('div', { class: 'callout small' }, field.label);

      let input;
      if (field.type === 'select') {
        input = el(
          'select',
          { name: field.name },
          (field.options ?? []).map((o) => el('option', { value: o.value, ...(o.value === field.value ? { selected: 'selected' } : {}) }, o.label)),
        );
      } else if (field.type === 'textarea') {
        input = el('textarea', { name: field.name, placeholder: field.placeholder ?? '', ...(field.rows ? { rows: field.rows } : {}) }, field.value ?? '');
      } else if (field.type === 'checkbox') {
        input = el('input', { type: 'checkbox', name: field.name, style: { width: 'auto' } });
      } else {
        input = el('input', {
          type: field.type ?? 'text',
          name: field.name,
          placeholder: field.placeholder ?? '',
          ...(field.value !== undefined && field.value !== null ? { value: field.value } : {}),
          ...(field.required ? { required: 'required' } : {}),
          ...(field.step ? { step: field.step } : {}),
        });
      }
      inputs.set(field.name, input);
      if (field.onChange) input.addEventListener('change', () => field.onChange(input.value));

      if (field.type === 'checkbox') {
        return el('label', { class: 'row', style: { gap: '8px', marginBottom: '12px' } }, input, el('span', { class: 'small' }, field.label));
      }
      return el(
        'label',
        { class: 'field' },
        el('span', {}, field.label, field.hint ? el('span', { class: 'faint' }, ` — ${field.hint}`) : null),
        input,
      );
    }),
    el('button', { type: 'submit', class: `btn ${tone}` }, submitLabel),
  );

  node.inputs = inputs;
  return node;
}

/** Parses "description | quantity | rate" lines into claim line items. */
export function parseItems(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [description, qty, rate] = line.split('|').map((p) => p.trim());
      return { description, qty: Number(qty), rate: Number(rate) };
    })
    .filter((item) => item.description && Number.isFinite(item.qty) && Number.isFinite(item.rate));
}

/** Parses "milestone name | percentage | yyyy-mm-dd" lines into a milestone plan. */
export function parseMilestones(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, percentage, plannedDate] = line.split('|').map((p) => p.trim());
      return { name, percentage: Number(percentage), plannedDate };
    })
    .filter((m) => m.name && Number.isFinite(m.percentage));
}
