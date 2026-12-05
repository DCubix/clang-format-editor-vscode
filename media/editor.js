// Webview for the Clang Config Editor. Builds a form from a JSON schema once,
// then updates control values in place when the document changes.
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');

  let rootSchema = {};
  let values = {};
  let defaults = {};
  const fields = new Map(); // JSON.stringify(path) -> { path, control, kind, row }
  const groups = []; // { path, shorthand }: shows a scalar value set where the schema expects a map

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    node.append(...children);
    return node;
  };

  const getIn = (obj, path) => path.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);

  // Follows local "$ref"s. External refs (e.g. "base.json#...") resolve to {}.
  function resolve(node) {
    for (let i = 0; node && node.$ref && i < 10; i++) {
      if (!node.$ref.startsWith('#/')) return { description: node.description };
      const target = node.$ref.slice(2).split('/').reduce((o, k) => o && o[k], rootSchema);
      node = { ...target, description: node.description || (target && target.description) };
    }
    node = node || {};
    // "oneOf: [shorthand enum, object]" (e.g. AlignConsecutiveAssignments): edit the object form.
    const variants = node.oneOf || node.anyOf;
    if (variants) {
      const obj = variants.map(resolve).find((v) => v.properties);
      if (obj) return { ...obj, description: node.description || variants[0].description || obj.description };
    }
    return node;
  }

  function kindOf(s) {
    if (s.type === 'object' && s.properties) return 'group';
    if (Array.isArray(s.enum)) return 'enum';
    if (s.type === 'boolean') return 'bool';
    if (s.type === 'integer' || s.type === 'number') return 'number';
    if (s.type === 'string') return 'string';
    return 'raw';
  }

  const send = (path, value, raw = false) => vscode.postMessage({ type: 'set', path, value, raw });

  // clang-format descriptions start with "clang-format X.Y\n\n". Split that off as a version tag.
  function splitDescription(text = '') {
    const m = /^clang-format ([\d.]+)\n\n/.exec(text);
    return m ? { version: m[1], text: text.slice(m[0].length) } : { version: '', text };
  }

  function buildRow(name, path, schema) {
    const kind = kindOf(schema);
    const { version, text } = splitDescription(schema.description);
    let control;

    if (kind === 'enum' || kind === 'bool') {
      const options = kind === 'bool' ? [true, false] : schema.enum;
      control = el('select', {
        onchange: () => send(path, control.value === '' ? null : JSON.parse(control.value)),
      });
      control.append(el('option', { value: '' }, '(unset)'));
      for (const o of options) control.append(el('option', { value: JSON.stringify(o) }, String(o)));
    } else if (kind === 'number') {
      control = el('input', {
        type: 'number',
        onchange: () => send(path, control.value === '' ? null : Number(control.value)),
      });
      if (schema.minimum !== undefined) control.min = schema.minimum;
      if (schema.maximum !== undefined) control.max = schema.maximum;
    } else if (kind === 'string') {
      control = el('input', { type: 'text', onchange: () => send(path, control.value === '' ? null : control.value) });
    } else {
      control = el('textarea', {
        rows: 2,
        spellcheck: 'false',
        placeholder: 'YAML or JSON value',
        onchange: () => send(path, control.value.trim() === '' ? null : control.value, true),
      });
    }

    const reset = el('button', { class: 'reset', title: 'Remove this key', onclick: () => send(path, null) }, '×');
    const row = el(
      'div',
      { class: 'row', 'data-search': (name + ' ' + text).toLowerCase() },
      el(
        'div',
        { class: 'head' },
        el('label', { class: 'name' }, name),
        version ? el('span', { class: 'version' }, version) : '',
        el('span', { class: 'spacer' }),
        control,
        reset,
      ),
      text ? el('div', { class: 'desc', title: text }, text) : '',
    );
    fields.set(JSON.stringify(path), { path, control, kind, row });
    return row;
  }

  function buildGroup(schema, path) {
    const container = el('div', { class: 'fields' });
    const props = Object.entries(schema.properties || {}).sort(([a], [b]) => a.localeCompare(b));
    for (const [name, raw] of props) {
      const s = resolve(raw);
      const p = [...path, name];
      if (kindOf(s) === 'group') {
        const { text } = splitDescription(s.description);
        const shorthand = el('span', { class: 'shorthand' });
        const details = el(
          'details',
          { class: 'group' },
          el('summary', {}, name, shorthand, text ? el('span', { class: 'desc' }, ' ' + text.split('\n')[0]) : ''),
          buildGroup(s, p),
        );
        groups.push({ path: p, shorthand });
        container.append(details);
      } else {
        container.append(buildRow(name, p, s));
      }
    }
    return container;
  }

  function formatValue(v) {
    return typeof v === 'string' ? v : JSON.stringify(v);
  }

  function refresh() {
    for (const { path, control, kind, row } of fields.values()) {
      const v = getIn(values, path);
      const isSet = v !== undefined;
      row.classList.toggle('set', isSet);
      if (control === document.activeElement) continue;
      const def = getIn(defaults, path);
      if (kind === 'enum' || kind === 'bool') {
        control.value = isSet ? JSON.stringify(v) : '';
        control.options[0].textContent = def !== undefined ? `(default: ${formatValue(def)})` : '(unset)';
      } else {
        control.value = isSet ? formatValue(v) : '';
        control.placeholder = def !== undefined ? `default: ${formatValue(def)}` : kind === 'raw' ? 'YAML or JSON value' : '';
      }
    }
    for (const { path, shorthand } of groups) {
      const v = getIn(values, path);
      shorthand.textContent = v !== undefined && (v === null || typeof v !== 'object') ? ` = ${formatValue(v)} (editing a field below replaces this)` : '';
    }
    applyFilter();
  }

  function applyFilter() {
    const q = document.getElementById('search').value.toLowerCase().trim();
    const onlySet = document.getElementById('onlySet').checked;
    for (const { row } of fields.values()) {
      row.hidden = (q && !row.dataset.search.includes(q)) || (onlySet && !row.classList.contains('set'));
    }
    // Hide groups with no visible rows.
    for (const g of [...document.querySelectorAll('details.group')].reverse()) {
      g.hidden = !g.querySelector('.row:not([hidden])');
      if (q || onlySet) g.open = !g.hidden;
    }
  }

  function init({ kind, schema, sample }) {
    rootSchema = schema;
    app.className = kind === 'clang-format' ? 'with-preview' : '';
    const toolbar = el(
      'div',
      { class: 'toolbar' },
      el('input', { id: 'search', type: 'search', placeholder: 'Search options', oninput: applyFilter }),
      el('label', {}, el('input', { id: 'onlySet', type: 'checkbox', onchange: applyFilter }), ' Only set'),
      el('span', { class: 'spacer' }),
      el('button', { onclick: () => vscode.postMessage({ type: 'openText' }) }, 'Open as Text'),
    );
    const notice = el('div', { id: 'notice', hidden: '' });
    const form = el('div', { class: 'form' }, toolbar, notice, buildGroup(schema, []));
    app.append(form);

    if (kind === 'clang-format') {
      let timer;
      const input = el('textarea', {
        id: 'sample',
        spellcheck: 'false',
        oninput: () => {
          clearTimeout(timer);
          timer = setTimeout(() => vscode.postMessage({ type: 'sample', text: input.value }), 300);
        },
      });
      input.value = sample;
      app.append(
        el(
          'div',
          { class: 'preview' },
          el('h3', {}, 'Sample code (editable)'),
          input,
          el('h3', {}, 'Formatted with this config'),
          el('pre', { id: 'output' }),
        ),
      );
    }
  }

  window.addEventListener('message', ({ data: msg }) => {
    switch (msg.type) {
      case 'init':
        init(msg);
        break;
      case 'update': {
        values = msg.value && typeof msg.value === 'object' ? msg.value : {};
        const notes = [...msg.errors];
        if (msg.docCount > 1) notes.push(`This file has ${msg.docCount} YAML documents. Only the first one is shown here.`);
        const notice = document.getElementById('notice');
        notice.textContent = notes.join('\n');
        notice.hidden = !notes.length;
        refresh();
        break;
      }
      case 'defaults':
        defaults = msg.value || {};
        refresh();
        break;
      case 'preview': {
        const out = document.getElementById('output');
        out.classList.toggle('error', !!msg.error);
        out.textContent = msg.error || msg.output;
        break;
      }
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
