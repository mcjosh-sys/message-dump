'use strict';

(() => {
  const THEME_KEY = 'message-dump:theme';
  const WRAP_KEY = 'message-dump:wrap';
  const APP_TITLE = 'Message Dump';
  /** Above these sizes the viewer skips highlighting and line numbers to stay responsive. */
  const MAX_RICH_CHARS = 400_000;
  const MAX_RICH_LINES = 20_000;
  /** Find-in-message stops highlighting after this many matches. */
  const MAX_MATCHES = 5_000;

  const readPref = (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const writePref = (key, value) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { /* storage unavailable */ }
  };

  // Apply a saved theme before first paint; this script loads synchronously in <head>.
  const savedTheme = readPref(THEME_KEY);
  if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.dataset.theme = savedTheme;

  // -------------------------------------------------------------------------
  // Icons (paths adapted from Lucide, ISC licence)
  // -------------------------------------------------------------------------

  const ICONS = {
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    search: '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    trash: '<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2M10 11v6M14 11v6"/>',
    external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    wrap: '<path d="M3 6h18M3 12h15a3 3 0 1 1 0 6h-4"/><path d="m16 16-2 2 2 2"/><path d="M3 18h7"/>',
    arrowLeft: '<path d="m12 19-7-7 7-7M19 12H5"/>',
    clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3 2"/>',
    network: '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3M12 12V8"/>',
    file: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/>',
    lines: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    alert: '<circle cx="12" cy="12" r="9.5"/><path d="M12 8v4M12 16h.01"/>',
    info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4M12 8h.01"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronUp: '<path d="m18 15-6-6-6 6"/>',
    foldAll: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
    unfoldAll: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  };

  const svgMarkup = (name) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

  function icon(name, extraClass) {
    const span = document.createElement('span');
    span.className = extraClass ? `i ${extraClass}` : 'i';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = svgMarkup(name);
    return span;
  }

  // -------------------------------------------------------------------------
  // DOM helpers
  // -------------------------------------------------------------------------

  /** Creates an element. Strings become text nodes, so untrusted content is never parsed as HTML. */
  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'style') for (const [prop, v] of Object.entries(value)) node.style.setProperty(prop, v);
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child);
    }
    return node;
  }

  const cx = (...names) => names.filter(Boolean).join(' ');

  const escapeHtml = (text) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // -------------------------------------------------------------------------
  // Formatting
  // -------------------------------------------------------------------------

  const clockFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const dayYearFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

  const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
  }

  function relativeTime(iso) {
    const seconds = (Date.now() - new Date(iso).getTime()) / 1000;
    if (seconds < 45) return 'just now';
    if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
    const days = Math.round(seconds / 86400);
    return days === 1 ? 'yesterday' : `${days} days ago`;
  }

  function shortTime(iso) {
    const seconds = (Date.now() - new Date(iso).getTime()) / 1000;
    if (seconds < 45) return 'now';
    if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
    return clockFmt.format(new Date(iso));
  }

  const longTime = (iso) => `${fullFmt.format(new Date(iso))} · ${relativeTime(iso)}`;

  function dayLabel(iso) {
    const date = new Date(iso);
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    return date.getFullYear() === new Date().getFullYear() ? dayFmt.format(date) : dayYearFmt.format(date);
  }

  /** Stable colour per title, so repeated titles are easy to spot in the list. */
  function hue(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
    return String(Math.abs(hash) % 360);
  }

  // -------------------------------------------------------------------------
  // JSON formatting and highlighting
  // -------------------------------------------------------------------------

  const isJsonSpace = (c) => c === ' ' || c === '\n' || c === '\r' || c === '\t';

  /**
   * Re-indents a valid JSON document without parsing its values, so numbers
   * keep their exact digits (JSON.parse would round large integers).
   */
  function formatJson(src) {
    const parts = [];
    let depth = 0;
    let i = 0;
    const newline = () => '\n' + '  '.repeat(depth);
    while (i < src.length) {
      const c = src[i];
      if (c === '"') {
        let j = i + 1;
        while (j < src.length && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
        parts.push(src.slice(i, j + 1));
        i = j + 1;
      } else if (c === '{' || c === '[') {
        const close = c === '{' ? '}' : ']';
        let k = i + 1;
        while (k < src.length && isJsonSpace(src[k])) k++;
        if (src[k] === close) {
          parts.push(c + close);
          i = k + 1;
        } else {
          depth++;
          parts.push(c + newline());
          i++;
        }
      } else if (c === '}' || c === ']') {
        depth--;
        parts.push(newline() + c);
        i++;
      } else if (c === ',') {
        parts.push(',' + newline());
        i++;
      } else if (c === ':') {
        parts.push(': ');
        i++;
      } else if (isJsonSpace(c)) {
        i++;
      } else {
        let j = i;
        while (j < src.length && !isJsonSpace(src[j]) && !',:]}'.includes(src[j])) j++;
        parts.push(src.slice(i, j));
        i = j;
      }
    }
    return parts.join('');
  }

  const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

  /** Returns escaped HTML with syntax spans. Every piece of the source passes through escapeHtml. */
  function highlightJson(src) {
    let out = '';
    let last = 0;
    for (const match of src.matchAll(JSON_TOKEN)) {
      out += escapeHtml(src.slice(last, match.index));
      const [token, string, colon] = match;
      if (string) {
        out += colon
          ? `<span class="t-key">${escapeHtml(string)}</span>${colon}`
          : `<span class="t-str">${escapeHtml(string)}</span>`;
      } else {
        const kind = token === 'null' ? 'null' : token === 'true' || token === 'false' ? 'bool' : 'num';
        out += `<span class="t-${kind}">${token}</span>`;
      }
      last = match.index + token.length;
    }
    return out + escapeHtml(src.slice(last));
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  const state = {
    loaded: false,
    messages: [], // summaries matching the current search, newest first
    total: 0, // all stored messages, ignoring search
    query: '',
    selectedId: null,
    detail: null,
    format: 'pretty',
    wrap: readPref(WRAP_KEY) !== 'false',
    // `auto` means the term was copied from the list search and should follow it.
    find: { term: '', caseSensitive: false, auto: false },
    unseen: new Set(),
    fresh: new Set(),
    arrivedWhileHidden: 0,
  };

  const prettyCache = new Map();
  const mobileQuery = window.matchMedia('(max-width: 860px)');
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const isMobile = () => mobileQuery.matches;

  let el;
  let listRequest = 0;
  let detailRequest = 0;

  /** The rendered message body: its lines, fold ranges and find matches. */
  const viewer = {
    card: null,
    pre: null,
    rich: false,
    lines: [], // text searched, one entry per line element
    lineEls: [],
    folds: new Map(), // opening line -> { close, bracket, depth, count }
    folded: new Set(),
    hidden: new Uint8Array(0),
    matches: [], // { line, start, end }
    current: -1,
    capped: false,
    findInput: null,
    findCount: null,
    findPrev: null,
    findNext: null,
  };

  const supportsHighlights = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function';

  // -------------------------------------------------------------------------
  // API
  // -------------------------------------------------------------------------

  async function api(path, options) {
    let response;
    try {
      response = await fetch(path, { headers: { accept: 'application/json' }, ...options });
    } catch {
      throw new Error('Cannot reach the server.');
    }
    if (!response.ok) {
      let message = `Request failed (${response.status}).`;
      try { message = (await response.json()).error || message; } catch { /* not JSON */ }
      throw new Error(message);
    }
    return response.json();
  }

  async function loadList() {
    const request = ++listRequest;
    const params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    const search = params.toString();
    const data = await api(`/api/messages${search ? `?${search}` : ''}`);
    if (request !== listRequest) return;
    state.messages = data.messages;
    state.total = data.total;
    state.loaded = true;
    renderList();
  }

  function connect() {
    let connectedBefore = false;
    const source = new EventSource('/api/events');

    source.addEventListener('open', () => {
      setStatus('live');
      // Catch up on anything that changed while disconnected.
      if (connectedBefore) loadList().catch(() => {});
      connectedBefore = true;
    });
    source.addEventListener('error', () => {
      if (source.readyState === EventSource.CLOSED) {
        setStatus('reconnecting');
        setTimeout(connect, 3000);
      } else {
        setStatus(connectedBefore ? 'reconnecting' : 'connecting');
      }
    });
    source.addEventListener('created', (event) => onCreated(JSON.parse(event.data)));
    source.addEventListener('deleted', (event) => {
      const { id, total } = JSON.parse(event.data);
      removeLocally(id, total);
    });
    source.addEventListener('cleared', () => {
      state.messages = [];
      state.total = 0;
      state.unseen.clear();
      clearSelection();
      renderList();
    });
  }

  function setStatus(status) {
    el.status.dataset.state = status;
    el.statusLabel.textContent = { live: 'Live', connecting: 'Connecting', reconnecting: 'Reconnecting' }[status];
  }

  // -------------------------------------------------------------------------
  // Live events
  // -------------------------------------------------------------------------

  function onCreated({ message, total }) {
    state.total = total;
    if (state.messages.some((m) => m.id === message.id)) return;

    state.fresh.add(message.id);
    if (document.hidden) {
      state.arrivedWhileHidden++;
      updateDocumentTitle();
    }

    const autoOpen = state.selectedId === null && !isMobile();
    if (!autoOpen) state.unseen.add(message.id);

    if (state.query) {
      loadList().catch(() => {});
    } else {
      state.messages.unshift(message);
      renderList();
    }
    if (autoOpen) select(message.id);
  }

  function removeLocally(id, total) {
    if (total !== undefined) state.total = total;
    state.unseen.delete(id);
    prettyCache.delete(id);
    const index = state.messages.findIndex((m) => m.id === id);
    if (index !== -1) state.messages.splice(index, 1);

    if (state.selectedId === id) {
      const next = index === -1 ? null : state.messages[index] || state.messages[index - 1];
      if (next && !isMobile()) select(next.id);
      else clearSelection();
    }
    renderList();
  }

  // -------------------------------------------------------------------------
  // List
  // -------------------------------------------------------------------------

  function renderList() {
    el.app.dataset.empty = String(state.loaded && state.total === 0);
    el.count.textContent = state.query
      ? `${state.messages.length.toLocaleString()} of ${plural(state.total, 'message')}`
      : plural(state.total, 'message');
    el.clearBtn.hidden = state.total === 0;

    const fragment = document.createDocumentFragment();
    let currentDay = null;
    for (const message of state.messages) {
      const day = dayLabel(message.createdAt);
      if (day !== currentDay) {
        fragment.append(h('li', { class: 'group-label' }, day));
        currentDay = day;
      }
      fragment.append(renderItem(message));
    }
    el.list.replaceChildren(fragment);
    state.fresh.clear();

    const noMatches = state.messages.length === 0 && state.total > 0;
    el.listEmpty.hidden = !noMatches;
    el.listEmptyQuery.textContent = `“${state.query}”`;

    if (state.selectedId === null) renderPlaceholder();
  }

  function renderItem(m) {
    return h('li', null,
      h('button', {
        class: cx('item', state.unseen.has(m.id) && 'unseen', state.fresh.has(m.id) && 'fresh'),
        type: 'button',
        'aria-current': String(m.id === state.selectedId),
        dataset: { id: String(m.id) },
        style: { '--hue': hue(m.title) },
      },
        h('span', { class: 'item-top' },
          h('span', { class: 'item-dot' }),
          h('span', { class: 'item-title' }, m.title),
          h('time', { class: 'item-time', datetime: m.createdAt, dataset: { ts: m.createdAt, format: 'short' } },
            shortTime(m.createdAt)),
        ),
        h('span', { class: 'item-preview' }, m.preview),
        h('span', { class: 'item-meta' },
          m.json && h('span', { class: 'badge' }, 'JSON'),
          h('span', null, formatBytes(m.size)),
          m.lines > 1 && h('span', null, plural(m.lines, 'line')),
          h('span', null, m.source),
        ),
      ),
    );
  }

  function markSelectedInList() {
    for (const item of el.list.querySelectorAll('.item')) {
      const active = Number(item.dataset.id) === state.selectedId;
      item.setAttribute('aria-current', String(active));
      if (active) item.classList.remove('unseen');
    }
  }

  function scrollSelectedIntoView() {
    el.list.querySelector('.item[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  // -------------------------------------------------------------------------
  // Selection and navigation
  // -------------------------------------------------------------------------

  async function select(id, { push = false, fromHistory = false } = {}) {
    if (state.selectedId !== id) state.format = 'pretty';
    state.selectedId = id;
    state.unseen.delete(id);
    syncFindWithQuery();

    if (!fromHistory) {
      if (push && isMobile() && !history.state?.detail) history.pushState({ detail: true }, '', `#/${id}`);
      else history.replaceState(history.state, '', `#/${id}`);
    }

    el.app.dataset.view = 'detail';
    markSelectedInList();

    const request = ++detailRequest;
    el.detail.classList.add('is-loading');
    try {
      const message = await api(`/api/messages/${id}`);
      if (request !== detailRequest) return;
      state.detail = message;
      renderDetail();
    } catch (err) {
      if (request !== detailRequest) return;
      state.detail = null;
      renderPlaceholder({ icon: 'alert', title: 'Message unavailable', hint: err.message });
    } finally {
      if (request === detailRequest) el.detail.classList.remove('is-loading');
    }
  }

  function clearSelection() {
    detailRequest++;
    state.selectedId = null;
    state.detail = null;
    el.detail.classList.remove('is-loading');
    el.app.dataset.view = 'list';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    markSelectedInList();
    renderPlaceholder();
  }

  function goBack() {
    if (history.state?.detail) history.back();
    else clearSelection();
  }

  function idFromHash() {
    const match = location.hash.match(/^#\/(\d+)$/);
    return match ? Number(match[1]) : null;
  }

  function move(delta) {
    const list = state.messages;
    if (!list.length) return;
    const index = list.findIndex((m) => m.id === state.selectedId);
    const nextIndex = index === -1
      ? (delta > 0 ? 0 : list.length - 1)
      : Math.min(Math.max(index + delta, 0), list.length - 1);
    if (list[nextIndex].id === state.selectedId) return;
    select(list[nextIndex].id);
    scrollSelectedIntoView();
  }

  // -------------------------------------------------------------------------
  // Detail
  // -------------------------------------------------------------------------

  function renderPlaceholder(options = {}) {
    if (state.selectedId !== null && !options.title) return;
    resetViewer();
    const touchOnly = window.matchMedia('(hover: none)').matches;
    const hint = options.hint
      ? options.hint
      : touchOnly
        ? 'Pick one from the list.'
        : [h('span', null, 'Pick one from the list, or press '), h('kbd', null, 'j'), ' ', h('kbd', null, 'k'),
          h('span', null, ' to step through them.')];
    el.detail.replaceChildren(
      h('div', { class: 'placeholder' },
        h('div', { class: 'placeholder-icon' }, icon(options.icon || 'inbox')),
        h('p', { class: 'placeholder-title' }, options.title || 'No message selected'),
        h('p', { class: 'placeholder-hint' }, hint),
      ),
    );
  }

  function prettyText(message) {
    if (!message.json) return null;
    if (!prettyCache.has(message.id)) prettyCache.set(message.id, formatJson(message.message.trim()));
    return prettyCache.get(message.id);
  }

  function displayedText() {
    const m = state.detail;
    const pretty = prettyText(m);
    return pretty !== null && state.format === 'pretty' ? pretty : m.message;
  }

  function metaItem(name, ...content) {
    return h('span', { class: 'meta-item' }, icon(name), ...content);
  }

  function renderDetail() {
    const m = state.detail;
    const pretty = prettyText(m);
    const oldFind = viewer.findInput;
    const findSelection = oldFind && document.activeElement === oldFind
      ? [oldFind.selectionStart, oldFind.selectionEnd]
      : null;
    const canToggleFormat = pretty !== null && pretty !== m.message;

    const formatToggle = canToggleFormat && h('div', { class: 'segmented', role: 'group', 'aria-label': 'View' },
      ['pretty', 'raw'].map((format) =>
        h('button', {
          type: 'button',
          'aria-pressed': String(state.format === format),
          onclick: () => {
            if (state.format === format) return;
            state.format = format;
            renderDetail();
          },
        }, format === 'pretty' ? 'Pretty' : 'Raw'),
      ),
    );

    const copyBtn = h('button', {
      class: 'btn btn-ghost',
      type: 'button',
      title: 'Copy message (c)',
      onclick: () => copyMessage(copyBtn),
    }, icon('copy'), h('span', { class: 'label' }, 'Copy'));

    const view = h('article', { class: 'message-view' },
      h('header', { class: 'mv-head' },
        h('div', { class: 'mv-heading' },
          h('button', {
            class: 'btn btn-ghost icon-only back-btn',
            type: 'button',
            'aria-label': 'Back to messages',
            onclick: goBack,
          }, icon('arrowLeft')),
          h('div', { class: 'mv-titles' },
            h('h1', { class: 'mv-title', style: { '--hue': hue(m.title) } },
              h('span', { class: 'item-dot' }), h('span', null, m.title)),
            h('div', { class: 'mv-meta' },
              metaItem('clock', h('time', {
                datetime: m.createdAt,
                dataset: { ts: m.createdAt, format: 'long' },
              }, longTime(m.createdAt))),
              metaItem('network', m.source),
              metaItem('file', formatBytes(m.size)),
              metaItem('lines', plural(m.lines, 'line')),
              metaItem('hash', String(m.id)),
            ),
          ),
        ),
        h('div', { class: 'mv-actions' },
          formatToggle,
          h('button', {
            class: cx('btn btn-ghost', state.wrap && 'is-on'),
            type: 'button',
            title: 'Wrap long lines (w)',
            'aria-pressed': String(state.wrap),
            onclick: toggleWrap,
            dataset: { role: 'wrap' },
          }, icon('wrap'), h('span', { class: 'label' }, 'Wrap')),
          copyBtn,
          h('a', {
            class: 'btn btn-ghost icon-only',
            href: `/api/messages/${m.id}/raw`,
            target: '_blank',
            rel: 'noopener',
            title: 'Open raw',
            'aria-label': 'Open raw',
          }, icon('external')),
          h('a', {
            class: 'btn btn-ghost icon-only',
            href: `/api/messages/${m.id}/raw?download`,
            download: '',
            title: 'Download',
            'aria-label': 'Download',
          }, icon('download')),
          h('button', {
            class: 'btn btn-ghost icon-only danger-hover',
            type: 'button',
            title: 'Delete message',
            'aria-label': 'Delete message',
            onclick: () => deleteMessage(m.id),
          }, icon('trash')),
        ),
      ),
      renderBody(displayedText(), m.json),
    );

    el.detail.replaceChildren(view);
    if (findSelection) {
      viewer.findInput.focus();
      viewer.findInput.setSelectionRange(...findSelection);
    }
    runSearch({ reveal: Boolean(state.find.term) });
  }

  function renderBody(text, isJson) {
    const card = renderCode(text, isJson);
    const hasFolds = viewer.folds.size > 0;
    return h('div', { class: 'mv-body' },
      h('div', { class: 'viewer-bar' },
        renderFindBar(),
        hasFolds && h('div', { class: 'fold-actions' },
          h('button', {
            class: 'btn btn-ghost',
            type: 'button',
            title: 'Fold all nested blocks (z)',
            onclick: foldAll,
          }, icon('foldAll'), h('span', { class: 'label' }, 'Fold all')),
          h('button', {
            class: 'btn btn-ghost',
            type: 'button',
            title: 'Unfold everything (Shift+Z)',
            onclick: unfoldAll,
          }, icon('unfoldAll'), h('span', { class: 'label' }, 'Unfold all')),
        ),
      ),
      !viewer.rich && h('div', { class: 'notice' }, icon('info'),
        'Large message: showing plain text without highlighting, line numbers or folding.'),
      card,
    );
  }

  /** Builds the code block and resets `viewer` to describe it. Returns the scrollable card. */
  function renderCode(text, isJson) {
    const lines = text.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
    const rich = text.length <= MAX_RICH_CHARS && lines.length <= MAX_RICH_LINES;
    const pre = h('pre', { class: cx('code', state.wrap && 'wrap', isJson && 'json') });
    const code = h('code');
    pre.append(code);

    let folds = new Map();
    if (rich) {
      folds = isJson ? computeFolds(lines) : folds;
      if (folds.size) pre.classList.add('foldable');
      pre.style.setProperty('--gutter-w', `${String(lines.length).length}ch`);
      const joined = lines.join('\n');
      const lineHtml = (isJson ? highlightJson(joined) : escapeHtml(joined)).split('\n');
      const chevron = svgMarkup('chevronDown');
      code.innerHTML = lineHtml.map((html, i) => {
        const fold = folds.get(i);
        if (!fold) return `<span class="line" data-n="${i + 1}">${html}</span>`;
        return `<span class="line" data-n="${i + 1}">`
          + `<button class="fold-toggle" type="button" data-fold="${i}" tabindex="-1" aria-expanded="true" `
          + `aria-label="Fold lines ${i + 1} to ${fold.close + 1}">${chevron}</button>${html}`
          + `<span class="fold-tail"><button class="fold-pill" type="button" data-fold="${i}" tabindex="-1">`
          + `${foldSummary(fold)}</button><span class="fold-close">${escapeHtml(lines[fold.close].trim())}</span>`
          + '</span></span>';
      }).join('');
    } else {
      pre.classList.add('plain');
      code.textContent = text;
    }

    const card = h('div', { class: 'code-card' }, pre);
    card.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-fold]');
      if (toggle) toggleFold(Number(toggle.dataset.fold));
    });

    Object.assign(viewer, {
      card,
      pre,
      rich,
      lines: rich ? lines : [text],
      lineEls: rich ? [...code.children] : [code],
      folds,
      folded: new Set(),
      hidden: new Uint8Array(rich ? lines.length : 1),
      matches: [],
      current: -1,
      capped: false,
    });
    return card;
  }

  // -------------------------------------------------------------------------
  // Folding (JSON only)
  // -------------------------------------------------------------------------

  /**
   * Finds every `{…}` / `[…]` block that spans more than one line. Works on any
   * valid JSON layout, so both the Pretty and Raw views can fold.
   */
  function computeFolds(lines) {
    const folds = new Map();
    const stack = [];
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      let inString = false; // JSON strings never span lines
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (inString) {
          if (c === '\\') i++;
          else if (c === '"') inString = false;
          continue;
        }
        if (c === ' ' || c === '\t') continue;
        const top = stack[stack.length - 1];
        if (c === '}' || c === ']') {
          stack.pop();
          if (top && li > top.line) {
            // Keep the outermost block when several open on the same line. Outer
            // blocks close later in the scan, even when on the same line.
            const existing = folds.get(top.line);
            if (!existing || li >= existing.close) {
              const count = top.sawValue ? top.commas + 1 : 0;
              folds.set(top.line, { close: li, bracket: top.bracket, depth: top.depth, count });
            }
          }
          continue;
        }
        if (top) {
          if (c === ',') top.commas++;
          else top.sawValue = true;
        }
        if (c === '"') inString = true;
        else if (c === '{' || c === '[') {
          stack.push({ line: li, bracket: c, depth: stack.length, commas: 0, sawValue: false });
        }
      }
    }
    return folds;
  }

  function foldSummary(fold) {
    if (!fold.count) return '…';
    return `… ${plural(fold.count, fold.bracket === '{' ? 'key' : 'item')}`;
  }

  /** Shows or hides lines to match `viewer.folded`, touching only lines that change. */
  function applyFolds() {
    const { lineEls, folds, folded, hidden } = viewer;
    let hideUntil = -1;
    for (let i = 0; i < lineEls.length; i++) {
      const isHidden = i <= hideUntil;
      if (isHidden !== (hidden[i] === 1)) {
        hidden[i] = isHidden ? 1 : 0;
        lineEls[i].classList.toggle('is-hidden', isHidden);
      }
      const fold = folds.get(i);
      if (!fold) continue;
      const isFolded = folded.has(i);
      if (lineEls[i].classList.contains('folded') !== isFolded) {
        lineEls[i].classList.toggle('folded', isFolded);
        lineEls[i].firstElementChild.setAttribute('aria-expanded', String(!isFolded));
      }
      if (isFolded && !isHidden) hideUntil = Math.max(hideUntil, fold.close);
    }
  }

  function toggleFold(line) {
    if (!viewer.folds.has(line)) return;
    if (viewer.folded.has(line)) viewer.folded.delete(line);
    else viewer.folded.add(line);
    applyFolds();
  }

  /** Folds every nested block, leaving the top level open so its keys stay readable. */
  function foldAll() {
    if (!viewer.folds.size) return;
    const nested = [...viewer.folds].filter(([, fold]) => fold.depth > 0).map(([line]) => line);
    viewer.folded = new Set(nested.length ? nested : viewer.folds.keys());
    applyFolds();
  }

  function unfoldAll() {
    if (!viewer.folded.size) return;
    viewer.folded.clear();
    applyFolds();
  }

  /** Unfolds any block hiding `line`. */
  function unfoldAround(line) {
    let changed = false;
    for (const open of viewer.folded) {
      if (open < line && line <= viewer.folds.get(open).close) {
        viewer.folded.delete(open);
        changed = true;
      }
    }
    if (changed) applyFolds();
  }

  // -------------------------------------------------------------------------
  // Find in message
  // -------------------------------------------------------------------------

  function renderFindBar() {
    const input = h('input', {
      class: 'find-input',
      type: 'text',
      placeholder: 'Find in message',
      'aria-label': 'Find in message',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    input.value = state.find.term;

    let timer = null;
    const commit = () => {
      clearTimeout(timer);
      timer = null;
      if (state.find.term === input.value) return false;
      state.find.term = input.value;
      state.find.auto = false;
      runSearch({ reveal: true });
      return true;
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(commit, 120);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (!commit()) stepMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        if (input.value) {
          input.value = '';
          commit();
        } else {
          input.blur();
        }
      } else {
        return;
      }
      event.stopPropagation();
    });

    const caseBtn = h('button', {
      class: cx('find-btn find-case', state.find.caseSensitive && 'is-on'),
      type: 'button',
      title: 'Match case',
      'aria-label': 'Match case',
      'aria-pressed': String(state.find.caseSensitive),
      onclick: () => {
        state.find.caseSensitive = !state.find.caseSensitive;
        caseBtn.classList.toggle('is-on', state.find.caseSensitive);
        caseBtn.setAttribute('aria-pressed', String(state.find.caseSensitive));
        runSearch({ reveal: true });
      },
    }, 'Aa');

    viewer.findInput = input;
    viewer.findCount = h('span', { class: 'find-count', 'aria-live': 'polite' });
    viewer.findPrev = h('button', {
      class: 'find-btn',
      type: 'button',
      title: 'Previous match (Shift+Enter)',
      'aria-label': 'Previous match',
      onclick: () => stepMatch(-1),
    }, icon('chevronUp'));
    viewer.findNext = h('button', {
      class: 'find-btn',
      type: 'button',
      title: 'Next match (Enter)',
      'aria-label': 'Next match',
      onclick: () => stepMatch(1),
    }, icon('chevronDown'));

    const bar = h('div', { class: 'find', role: 'search' },
      icon('search'), input, viewer.findCount, caseBtn, h('span', { class: 'find-sep' }),
      viewer.findPrev, viewer.findNext);
    bar.addEventListener('click', (event) => {
      if (!event.target.closest('button')) input.focus();
    });
    return bar;
  }

  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Searches the displayed text, highlights every match and selects the first. */
  function runSearch({ reveal = false } = {}) {
    clearMatchMarks();
    viewer.matches = [];
    viewer.current = -1;
    viewer.capped = false;

    const term = state.find.term;
    if (term && viewer.lineEls.length) {
      const pattern = new RegExp(escapeRegExp(term), state.find.caseSensitive ? 'gu' : 'giu');
      scan: for (let line = 0; line < viewer.lines.length; line++) {
        for (const match of viewer.lines[line].matchAll(pattern)) {
          if (viewer.matches.length >= MAX_MATCHES) {
            viewer.capped = true;
            break scan;
          }
          viewer.matches.push({ line, start: match.index, end: match.index + match[0].length });
        }
      }
    }

    if (supportsHighlights) {
      const highlight = new Highlight();
      for (const match of viewer.matches) {
        const range = rangeFor(match);
        if (range) highlight.add(range);
      }
      CSS.highlights.set('find-match', highlight);
    } else if (viewer.rich) {
      for (const match of viewer.matches) viewer.lineEls[match.line].classList.add('has-match');
    }

    if (viewer.matches.length) setCurrentMatch(0, reveal);
    else renderFindCount();
  }

  function stepMatch(delta) {
    if (viewer.matches.length) setCurrentMatch(viewer.current + delta, true);
  }

  function setCurrentMatch(index, reveal) {
    const total = viewer.matches.length;
    viewer.current = ((index % total) + total) % total;
    const match = viewer.matches[viewer.current];

    viewer.pre.querySelector('.is-current-match')?.classList.remove('is-current-match');
    if (viewer.rich) viewer.lineEls[match.line].classList.add('is-current-match');
    if (reveal) unfoldAround(match.line);

    const range = rangeFor(match);
    if (supportsHighlights && range) CSS.highlights.set('find-current', new Highlight(range));
    if (reveal) scrollIntoCard(range, viewer.lineEls[match.line]);
    renderFindCount();
  }

  /** Scrolls the code card (both axes) so the match sits near the middle. */
  function scrollIntoCard(range, fallback) {
    const card = viewer.card;
    let target = range?.getBoundingClientRect();
    if (!target || (!target.width && !target.height)) target = fallback.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const margin = 40;
    if (target.top < box.top + margin || target.bottom > box.bottom - margin) {
      card.scrollTop += target.top - box.top - (box.height - target.height) / 2;
    }
    if (target.left < box.left || target.right > box.right) {
      card.scrollLeft += target.left - box.left - (box.width - target.width) / 2;
    }
  }

  // Text inside a folded block's summary is not part of the message.
  const MESSAGE_TEXT = {
    acceptNode: (node) =>
      node.parentElement.closest('.fold-tail') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  };

  /** Maps a match's character offsets onto the text nodes of its line. */
  function rangeFor({ line, start, end }) {
    const walker = document.createTreeWalker(viewer.lineEls[line], NodeFilter.SHOW_TEXT, MESSAGE_TEXT);
    const range = document.createRange();
    let position = 0;
    let started = false;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const next = position + node.data.length;
      if (!started && start < next) {
        range.setStart(node, start - position);
        started = true;
      }
      if (started && end <= next) {
        range.setEnd(node, end - position);
        return range;
      }
      position = next;
    }
    return null;
  }

  function clearMatchMarks() {
    if (supportsHighlights) {
      CSS.highlights.delete('find-match');
      CSS.highlights.delete('find-current');
    }
    if (viewer.pre) {
      for (const node of viewer.pre.querySelectorAll('.has-match, .is-current-match')) {
        node.classList.remove('has-match', 'is-current-match');
      }
    }
  }

  function renderFindCount() {
    const { findCount, findPrev, findNext, matches } = viewer;
    if (!findCount) return;
    const total = matches.length;
    findCount.textContent = !state.find.term
      ? ''
      : total
        ? `${(viewer.current + 1).toLocaleString()} of ${total.toLocaleString()}${viewer.capped ? '+' : ''}`
        : 'No results';
    findCount.classList.toggle('is-empty', Boolean(state.find.term) && !total);
    findPrev.disabled = total === 0;
    findNext.disabled = total === 0;
  }

  /** While the list is filtered, highlight the same words in the open message. */
  function syncFindWithQuery() {
    if (state.query && (!state.find.term || state.find.auto)) {
      state.find.term = state.query;
      state.find.auto = true;
    } else if (!state.query && state.find.auto) {
      state.find.term = '';
      state.find.auto = false;
    }
  }

  function resetViewer() {
    clearMatchMarks();
    Object.assign(viewer, {
      card: null,
      pre: null,
      rich: false,
      lines: [],
      lineEls: [],
      folds: new Map(),
      folded: new Set(),
      hidden: new Uint8Array(0),
      matches: [],
      current: -1,
      capped: false,
      findInput: null,
      findCount: null,
      findPrev: null,
      findNext: null,
    });
  }

  function focusFind() {
    if (!viewer.findInput) return;
    viewer.findInput.focus();
    viewer.findInput.select();
  }

  function toggleWrap() {
    state.wrap = !state.wrap;
    writePref(WRAP_KEY, String(state.wrap));
    el.detail.querySelector('.code')?.classList.toggle('wrap', state.wrap);
    const button = el.detail.querySelector('[data-role="wrap"]');
    if (button) {
      button.classList.toggle('is-on', state.wrap);
      button.setAttribute('aria-pressed', String(state.wrap));
    }
  }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fall back below */ }

    // Plain-HTTP pages (e.g. opened by LAN IP) have no Clipboard API.
    const host = document.querySelector('dialog[open]') || document.body;
    const area = h('textarea', { class: 'clipboard-proxy', readonly: true, 'aria-hidden': 'true' });
    area.value = text;
    host.append(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    area.remove();
    return copied;
  }

  function flashCopied(button) {
    const iconNode = button.querySelector('.i');
    if (!iconNode) return;
    iconNode.replaceWith(icon('check'));
    clearTimeout(button.copyTimer);
    button.copyTimer = setTimeout(() => button.querySelector('.i')?.replaceWith(icon('copy')), 1500);
  }

  async function copyMessage(button) {
    if (!state.detail) return;
    if (await copyText(displayedText())) {
      if (button) flashCopied(button);
      toast('Copied to clipboard');
    } else {
      toast('Could not copy. Select the text and copy it manually.', 'error');
    }
  }

  async function deleteMessage(id) {
    try {
      const result = await api(`/api/messages/${id}`, { method: 'DELETE' });
      removeLocally(id, result.total);
      toast('Message deleted');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function clearAll() {
    const confirmed = await confirmDialog({
      title: `Delete all ${plural(state.total, 'message')}?`,
      text: 'This removes every dumped message from the server. It cannot be undone.',
      confirmLabel: 'Delete all',
    });
    if (!confirmed) return;
    try {
      await api('/api/messages', { method: 'DELETE' });
      state.messages = [];
      state.total = 0;
      state.unseen.clear();
      prettyCache.clear();
      clearSelection();
      renderList();
      toast('All messages deleted');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function confirmDialog({ title, text, confirmLabel }) {
    const dialog = el.confirmDialog;
    dialog.querySelector('#confirm-title').textContent = title;
    dialog.querySelector('#confirm-text').textContent = text;
    dialog.querySelector('#confirm-ok').textContent = confirmLabel;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    });
  }

  function toast(message, kind) {
    const node = h('div', { class: cx('toast', kind && `toast-${kind}`), role: kind === 'error' ? 'alert' : null },
      icon(kind === 'error' ? 'alert' : 'check'), h('span', null, message));
    el.toasts.append(node);
    while (el.toasts.children.length > 3) el.toasts.firstElementChild.remove();
    setTimeout(() => {
      node.classList.add('leaving');
      setTimeout(() => node.remove(), 220);
    }, kind === 'error' ? 4000 : 2200);
  }

  // -------------------------------------------------------------------------
  // Theme
  // -------------------------------------------------------------------------

  const systemTheme = () => (systemDark.matches ? 'dark' : 'light');
  const currentTheme = () => document.documentElement.dataset.theme || systemTheme();

  function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    // Matching the system again means "follow the system" from now on.
    if (next === systemTheme()) {
      delete document.documentElement.dataset.theme;
      writePref(THEME_KEY, null);
    } else {
      document.documentElement.dataset.theme = next;
      writePref(THEME_KEY, next);
    }
    renderThemeButton();
  }

  function renderThemeButton() {
    const dark = currentTheme() === 'dark';
    el.themeBtn.replaceChildren(icon(dark ? 'sun' : 'moon'));
    el.themeBtn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    el.themeBtn.title = dark ? 'Light theme' : 'Dark theme';
  }

  // -------------------------------------------------------------------------
  // Help content
  // -------------------------------------------------------------------------

  function snippets() {
    const base = location.origin;
    return [
      {
        label: 'JSON',
        hint: 'title and message fields',
        code: `curl ${base}/dump \\\n  -H 'Content-Type: application/json' \\\n  -d '{"title": "Hello", "message": "It works!"}'`,
      },
      {
        label: 'Pipe',
        hint: 'any command output, title in the URL',
        code: `echo "Build finished" | curl --data-binary @- '${base}/dump?title=CI'`,
      },
      {
        label: 'File',
        hint: 'multipart upload',
        code: `curl -F title='App log' -F file=@app.log ${base}/dump`,
      },
    ];
  }

  function renderSnippets(container) {
    container.replaceChildren(...snippets().map((snippet) => {
      const button = h('button', {
        class: 'btn btn-ghost icon-only',
        type: 'button',
        title: 'Copy command',
        'aria-label': `Copy ${snippet.label} example`,
        onclick: async () => {
          if (await copyText(snippet.code)) flashCopied(button);
        },
      }, icon('copy'));
      return h('div', { class: 'snippet' },
        h('div', { class: 'snippet-head' },
          h('span', { class: 'snippet-label' }, snippet.label),
          h('span', { class: 'snippet-hint' }, snippet.hint),
          button,
        ),
        h('pre', { class: 'snippet-code' }, h('code', null, snippet.code)),
      );
    }));
  }

  const ENDPOINTS = [
    ['POST', '/dump', 'Store a message. Same as POST /api/messages.'],
    ['GET', '/api/messages?q=', 'List messages, newest first, with optional search.'],
    ['GET', '/api/messages/:id', 'One message, including its full body.'],
    ['GET', '/api/messages/:id/raw', 'Just the message body. Add ?download to save it.'],
    ['DELETE', '/api/messages/:id', 'Delete one message.'],
    ['DELETE', '/api/messages', 'Delete every message.'],
    ['GET', '/api/events', 'Live updates as Server-Sent Events.'],
  ];

  function renderEndpoints() {
    el.endpoints.replaceChildren(...ENDPOINTS.map(([method, path, description]) =>
      h('tr', null,
        h('td', null, h('span', { class: `method method-${method.toLowerCase()}` }, method)),
        h('td', null, h('code', null, path), h('div', { class: 'desc' }, description)),
      ),
    ));
  }

  // -------------------------------------------------------------------------
  // Misc
  // -------------------------------------------------------------------------

  function refreshTimes() {
    for (const node of document.querySelectorAll('time[data-ts]')) {
      node.textContent = node.dataset.format === 'long' ? longTime(node.dataset.ts) : shortTime(node.dataset.ts);
    }
  }

  function updateDocumentTitle() {
    document.title = state.arrivedWhileHidden ? `(${state.arrivedWhileHidden}) ${APP_TITLE}` : APP_TITLE;
  }

  function onKeyDown(event) {
    if (document.querySelector('dialog[open]')) return;
    const target = event.target instanceof Element ? event.target : document.body;

    // Ctrl/Cmd+F opens find-in-message. Pressing it again inside the box falls
    // through to the browser's own find.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f'
        && viewer.findInput && target !== viewer.findInput) {
      event.preventDefault();
      focusFind();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const typing = target.closest('input, textarea, [contenteditable="true"]');

    if (event.key === 'Escape') {
      if (target === el.search) {
        if (el.search.value) {
          el.search.value = '';
          el.search.dispatchEvent(new Event('input'));
        } else {
          el.search.blur();
        }
      } else if (isMobile() && el.app.dataset.view === 'detail') {
        goBack();
      }
      return;
    }
    if (typing) return;

    if (event.key === '/') {
      event.preventDefault();
      el.search.focus();
      el.search.select();
    } else if (event.key === 'j') {
      move(1);
    } else if (event.key === 'k') {
      move(-1);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && target.closest('.message-list')) {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
      el.list.querySelector('.item[aria-current="true"]')?.focus();
    } else if (event.key === 'c' && state.detail) {
      copyMessage(el.detail.querySelector('.btn[title^="Copy"]'));
    } else if (event.key === 'w' && state.detail) {
      toggleWrap();
    } else if (event.key === 'f' && viewer.findInput) {
      event.preventDefault();
      focusFind();
    } else if (event.key === 'n' || event.key === 'N') {
      stepMatch(event.key === 'n' ? 1 : -1);
    } else if (event.key === 'z') {
      foldAll();
    } else if (event.key === 'Z') {
      unfoldAll();
    }
  }

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------

  function init() {
    for (const node of document.querySelectorAll('[data-icon]')) node.replaceWith(icon(node.dataset.icon));

    const $ = (selector) => document.querySelector(selector);
    el = {
      app: $('#app'),
      list: $('#list'),
      listEmpty: $('#list-empty'),
      listEmptyQuery: $('#list-empty-query'),
      detail: $('#detail'),
      count: $('#count'),
      search: $('#search'),
      status: $('#status'),
      statusLabel: $('#status .status-label'),
      clearBtn: $('#clear-btn'),
      themeBtn: $('#theme-btn'),
      apiBtn: $('#api-btn'),
      apiDialog: $('#api-dialog'),
      confirmDialog: $('#confirm-dialog'),
      endpoints: $('#endpoints'),
      toasts: $('#toasts'),
    };

    for (const node of document.querySelectorAll('[data-endpoint]')) node.textContent = `${location.origin}/dump`;
    for (const node of document.querySelectorAll('[data-snippets]')) renderSnippets(node);
    renderEndpoints();
    renderThemeButton();

    el.list.addEventListener('click', (event) => {
      const item = event.target.closest('.item');
      if (item) select(Number(item.dataset.id), { push: true });
    });

    let searchTimer;
    el.search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = el.search.value.trim();
        loadList().catch((err) => toast(err.message, 'error'));
        if (state.detail && viewer.findInput) {
          const before = state.find.term;
          syncFindWithQuery();
          if (state.find.term !== before) {
            viewer.findInput.value = state.find.term;
            runSearch({ reveal: true });
          }
        }
      }, 150);
    });

    el.clearBtn.addEventListener('click', clearAll);
    el.themeBtn.addEventListener('click', toggleTheme);
    el.apiBtn.addEventListener('click', () => el.apiDialog.showModal());
    systemDark.addEventListener('change', renderThemeButton);

    // Clicking the backdrop closes a dialog.
    for (const dialog of document.querySelectorAll('dialog')) {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    }

    window.addEventListener('popstate', () => {
      const id = idFromHash();
      if (id !== null) select(id, { fromHistory: true });
      else if (state.selectedId !== null) clearSelection();
    });

    mobileQuery.addEventListener('change', () => {
      el.app.dataset.view = state.selectedId === null ? 'list' : 'detail';
    });

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        state.arrivedWhileHidden = 0;
        updateDocumentTitle();
      }
    });
    setInterval(refreshTimes, 30_000);

    connect();
    loadList()
      .then(() => {
        const id = idFromHash();
        if (id !== null) select(id);
        else if (!isMobile() && state.messages.length) select(state.messages[0].id);
      })
      .catch((err) => {
        el.count.textContent = 'Could not load messages';
        toast(err.message, 'error');
      });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
