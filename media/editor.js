// Webview for the Clang Config Editor. Builds a form from a JSON schema once,
// then updates control values in place when the document changes.
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  const state = vscode.getState() || {}; // { split, search, onlySet }

  let rootSchema = {};
  let values = {};
  let defaults = {};
  let isClangFormat = false;
  const fields = new Map(); // JSON.stringify(path) -> { path, control, kind, row }
  const groups = []; // { path, details, shorthand, badge }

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
  const $ = (id) => document.getElementById(id);
  const saveState = (patch) => vscode.setState(Object.assign(state, patch));
  const getIn = (obj, path) => path.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
  const formatValue = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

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

  function send(path, value, raw = false) {
    setBusy(true);
    vscode.postMessage({ type: 'set', path, value, raw });
  }

  // clang-format descriptions start with "clang-format X.Y\n\n". Split that off as a version tag.
  function splitDescription(text = '') {
    const m = /^clang-format ([\d.]+)\n\n/.exec(text);
    return m ? { version: m[1], text: text.slice(m[0].length) } : { version: '', text };
  }

  function buildControl(kind, path, schema) {
    if (kind === 'enum' || kind === 'bool') {
      const options = kind === 'bool' ? [true, false] : schema.enum;
      const select = el('select', {
        onchange: () => send(path, select.value === '' ? null : JSON.parse(select.value)),
      });
      select.append(el('option', { value: '' }, '(unset)'));
      for (const o of options) select.append(el('option', { value: JSON.stringify(o) }, String(o)));
      return select;
    }
    let input;
    const read = () => {
      const v = input.value.trim();
      if (v === '') return null;
      return kind === 'number' ? Number(v) : input.value;
    };
    // Typing sends after a short pause, so the preview follows without waiting for blur.
    const sendSoon = debounce(() => {
      if (kind !== 'number' || input.validity.valid) send(path, read(), kind === 'raw');
    }, 400);
    if (kind === 'raw') {
      input = el('textarea', { rows: 1, spellcheck: 'false', oninput: sendSoon });
    } else {
      input = el('input', { type: kind === 'number' ? 'number' : 'text', spellcheck: 'false', oninput: sendSoon });
      if (schema.minimum !== undefined) input.min = schema.minimum;
      if (schema.maximum !== undefined) input.max = schema.maximum;
    }
    return input;
  }

  function buildRow(name, path, schema) {
    const kind = kindOf(schema);
    const { version, text } = splitDescription(schema.description);
    const control = buildControl(kind, path, schema);
    const id = 'f-' + path.join('-');
    control.id = id;
    const desc = text
      ? el('div', { class: 'desc', title: 'Click to expand', onclick: () => desc.classList.toggle('open') }, text)
      : '';
    const row = el(
      'div',
      { class: 'row', 'data-search': (path.join('.') + ' ' + text).toLowerCase() },
      el(
        'div',
        { class: 'info' },
        el('label', { class: 'name', for: id }, name, version ? el('span', { class: 'version' }, version) : ''),
        desc,
      ),
      el(
        'div',
        { class: 'control' },
        control,
        el('button', { class: 'reset icon', title: 'Remove this key', 'aria-label': `Remove ${name}`, onclick: () => send(path, null) }, '×'),
      ),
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
        const badge = el('span', { class: 'badge', hidden: '' });
        const details = el(
          'details',
          { class: 'group' },
          el(
            'summary',
            {},
            el('span', { class: 'group-name' }, name),
            badge,
            shorthand,
            text ? el('span', { class: 'group-desc' }, text.split('\n')[0]) : '',
          ),
          buildGroup(s, p),
        );
        groups.push({ path: p, details, shorthand, badge });
        container.append(details);
      } else {
        container.append(buildRow(name, p, s));
      }
    }
    return container;
  }

  function refresh() {
    const setCounts = new Map(); // group path -> number of set fields inside
    let setTotal = 0;
    for (const { path, control, kind, row } of fields.values()) {
      const v = getIn(values, path);
      const isSet = v !== undefined;
      row.classList.toggle('set', isSet);
      if (isSet) {
        setTotal++;
        for (let i = 1; i < path.length; i++) {
          const key = JSON.stringify(path.slice(0, i));
          setCounts.set(key, (setCounts.get(key) || 0) + 1);
        }
      }
      if (control === document.activeElement) continue;
      const def = getIn(defaults, path);
      if (kind === 'enum' || kind === 'bool') {
        control.value = isSet ? JSON.stringify(v) : '';
        control.options[0].textContent = def !== undefined ? `Default (${formatValue(def)})` : '(unset)';
      } else {
        control.value = isSet ? formatValue(v) : '';
        control.placeholder = def !== undefined ? `Default: ${formatValue(def)}` : kind === 'raw' ? 'YAML or JSON' : '(unset)';
      }
    }
    for (const { path, shorthand, badge } of groups) {
      const v = getIn(values, path);
      shorthand.textContent = v !== undefined && (v === null || typeof v !== 'object') ? `= ${formatValue(v)}` : '';
      shorthand.title = shorthand.textContent ? 'Short form. Setting a field below replaces it.' : '';
      const n = setCounts.get(JSON.stringify(path)) || 0;
      badge.textContent = `${n} set`;
      badge.hidden = !n;
    }
    $('count').textContent = `${setTotal} set · ${fields.size} options`;
    updateRuler();
    applyFilter();
  }

  function applyFilter() {
    const q = $('search').value.toLowerCase().trim();
    const onlySet = $('onlySet').checked;
    let shown = 0;
    for (const { row } of fields.values()) {
      row.hidden = (q && !row.dataset.search.includes(q)) || (onlySet && !row.classList.contains('set'));
      if (!row.hidden) shown++;
    }
    // Hide groups with no visible rows; open the rest while a filter is active.
    for (const g of [...groups].reverse()) {
      g.details.hidden = !g.details.querySelector('.row:not([hidden])');
      if (q || onlySet) g.details.open = !g.details.hidden;
    }
    $('empty').hidden = shown > 0;
  }

  // Draws a vertical line in the preview at the effective ColumnLimit.
  function updateRuler() {
    const out = $('output');
    if (!out) return;
    const limit = values.ColumnLimit ?? defaults.ColumnLimit;
    out.style.setProperty('--ruler', limit > 0 ? `${limit}ch` : '-10ch');
    $('ruler-label').textContent = limit > 0 ? `Column limit ${limit}` : 'No column limit';
  }

  function setBusy(busy) {
    const status = $('status');
    if (!status || !isClangFormat) return;
    $('output').classList.toggle('busy', busy);
    if (busy) {
      status.textContent = 'Formatting…';
      status.className = 'status busy';
    }
  }

  function buildSplitter(form) {
    const splitter = el('div', { class: 'splitter', role: 'separator', 'aria-orientation': 'vertical', title: 'Drag to resize' });
    const apply = (pct) => form.style.setProperty('--split', `${Math.min(80, Math.max(25, pct))}%`);
    if (state.split) apply(state.split);
    const move = (e) => {
      const pct = (e.clientX / app.clientWidth) * 100;
      apply(pct);
      saveState({ split: Math.min(80, Math.max(25, pct)) });
    };
    const stop = () => {
      splitter.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    splitter.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // no text selection while dragging
      splitter.classList.add('dragging');
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop);
    });
    splitter.addEventListener('dblclick', () => {
      form.style.removeProperty('--split');
      saveState({ split: undefined });
    });
    return splitter;
  }

  function buildPreview(sample) {
    const input = el('textarea', { id: 'sample', spellcheck: 'false', 'aria-label': 'Sample code' });
    input.value = sample;
    const sendSample = debounce(() => vscode.postMessage({ type: 'sample', text: input.value }), 300);
    input.addEventListener('input', () => {
      setBusy(true);
      sendSample();
    });
    return el(
      'section',
      { class: 'preview' },
      el('div', { class: 'pane-head' }, el('h2', {}, 'Sample'), el('span', { class: 'hint' }, 'Editable')),
      input,
      el(
        'div',
        { class: 'pane-head' },
        el('h2', {}, 'Result'),
        el('span', { id: 'ruler-label', class: 'hint' }),
        el('span', { class: 'spacer' }),
        el('span', { id: 'status', class: 'status' }),
      ),
      el('pre', { id: 'output', tabindex: '0', 'aria-label': 'Formatted code' }),
    );
  }

  function init({ kind, schema, sample }) {
    rootSchema = schema;
    isClangFormat = kind === 'clang-format';
    app.className = isClangFormat ? 'with-preview' : '';

    const search = el('input', {
      id: 'search',
      type: 'search',
      placeholder: 'Search options and descriptions',
      'aria-label': 'Search options',
      oninput: () => {
        applyFilter();
        saveState({ search: search.value });
      },
    });
    search.value = state.search || '';
    const onlySet = el('input', {
      id: 'onlySet',
      type: 'checkbox',
      onchange: () => {
        applyFilter();
        saveState({ onlySet: onlySet.checked });
      },
    });
    onlySet.checked = !!state.onlySet;
    const toggleAll = el('button', {
      class: 'secondary',
      onclick: () => {
        const open = !groups.some((g) => g.details.open);
        groups.forEach((g) => (g.details.open = open));
        toggleAll.textContent = open ? 'Collapse all' : 'Expand all';
      },
    }, 'Expand all');

    const toolbar = el(
      'header',
      { class: 'toolbar' },
      search,
      el('label', { class: 'check' }, onlySet, 'Only set'),
      toggleAll,
      el('span', { class: 'spacer' }),
      el('span', { id: 'count', class: 'hint' }),
      el('button', { class: 'secondary', onclick: () => vscode.postMessage({ type: 'openText' }) }, 'Open as Text'),
    );
    const body = buildGroup(schema, []);
    if (!groups.length) toggleAll.remove();
    const form = el(
      'main',
      { class: 'form' },
      toolbar,
      el('div', { id: 'notice', class: 'notice', role: 'status', hidden: '' }),
      el('div', { id: 'empty', class: 'empty', hidden: '' }, 'No options match.'),
      body,
    );
    app.append(form);
    if (isClangFormat) app.append(buildSplitter(form), buildPreview(sample));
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
        $('notice').textContent = notes.join('\n');
        $('notice').hidden = !notes.length;
        refresh();
        setBusy(true);
        break;
      }
      case 'defaults':
        defaults = msg.value || {};
        refresh();
        break;
      case 'preview': {
        const out = $('output');
        out.classList.remove('busy');
        out.classList.toggle('error', !!msg.error);
        out.textContent = msg.error || msg.output;
        $('status').textContent = msg.error ? 'clang-format error' : 'Up to date';
        $('status').className = 'status ' + (msg.error ? 'error' : 'ok');
        break;
      }
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
