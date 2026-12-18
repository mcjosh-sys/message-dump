#!/usr/bin/env node
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = intFromEnv('PORT', 7777);
const MAX_BODY_BYTES = intFromEnv('MAX_BODY_BYTES', 5 * 1024 * 1024);
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(__dirname, 'data', 'messages.json'));
const PUBLIC_DIR = path.join(__dirname, 'public');

const MAX_TITLE_LENGTH = 200;
const PREVIEW_LENGTH = 240;
/** Field names accepted for the message body in JSON and form payloads, in priority order. */
const MESSAGE_FIELDS = ['message', 'text', 'body', 'content'];

const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function intFromEnv(name, fallback) {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

// ---------------------------------------------------------------------------
// Storage: everything lives in memory and is mirrored to a JSON file.
// ---------------------------------------------------------------------------

/** All messages, oldest first. */
let messages = [];
let nextId = 1;

function loadMessages() {
  let raw;
  try {
    raw = fs.readFileSync(DATA_FILE, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  const data = JSON.parse(raw);
  messages = Array.isArray(data.messages) ? data.messages : [];
  const highestId = messages.reduce((max, m) => Math.max(max, m.id), 0);
  nextId = Math.max(Number(data.nextId) || 1, highestId + 1);
}

let pendingWrite = Promise.resolve();
let writeQueued = false;

/** Writes the store to disk atomically. Bursts of changes collapse into one write. */
function persist() {
  if (writeQueued) return pendingWrite;
  writeQueued = true;
  pendingWrite = pendingWrite
    .then(async () => {
      writeQueued = false;
      await fsp.mkdir(path.dirname(DATA_FILE), { recursive: true });
      const tmp = `${DATA_FILE}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify({ nextId, messages }));
      await fsp.rename(tmp, DATA_FILE);
    })
    .catch((err) => console.error(`Could not save messages: ${err.message}`));
  return pendingWrite;
}

function createRecord(title, text, source) {
  return {
    id: nextId++,
    title,
    message: text,
    size: Buffer.byteLength(text),
    lines: countLines(text),
    json: isJsonDocument(text),
    source,
    createdAt: new Date().toISOString(),
  };
}

function summarize(m) {
  const preview = m.message.slice(0, PREVIEW_LENGTH * 2).replace(/\s+/g, ' ').trim().slice(0, PREVIEW_LENGTH);
  return {
    id: m.id,
    title: m.title,
    preview,
    size: m.size,
    lines: m.lines,
    json: m.json,
    source: m.source,
    createdAt: m.createdAt,
  };
}

function countLines(text) {
  let count = 1;
  let index = -1;
  while ((index = text.indexOf('\n', index + 1)) !== -1) count++;
  return count;
}

function isJsonDocument(text) {
  const trimmed = text.trim();
  if (trimmed[0] !== '{' && trimmed[0] !== '[') return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Live updates (Server-Sent Events)
// ---------------------------------------------------------------------------

const subscribers = new Set();

function openEventStream(req, res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  subscribers.add(res);
  req.on('close', () => subscribers.delete(res));
}

function broadcast(event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of subscribers) res.write(frame);
}

setInterval(() => {
  for (const res of subscribers) res.write(': ping\n\n');
}, 25_000).unref();

// ---------------------------------------------------------------------------
// Request parsing
// ---------------------------------------------------------------------------

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function readBody(req) {
  const tooLarge = () => httpError(413, `Message is larger than the ${formatBytes(MAX_BODY_BYTES)} limit.`);
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
    req.resume();
    throw tooLarge();
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw tooLarge();
  return Buffer.concat(chunks);
}

/** JSON.parse that keeps numbers exactly as written, so large IDs survive being re-serialised. */
function parseJsonExact(text) {
  if (typeof JSON.rawJSON !== 'function') return JSON.parse(text);
  return JSON.parse(text, (key, value, context) =>
    typeof value === 'number' && context?.source ? JSON.rawJSON(context.source) : value,
  );
}

function fieldsFromJson(text) {
  let data;
  try {
    data = parseJsonExact(text);
  } catch {
    throw httpError(400, 'Request body is not valid JSON.');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data) || JSON.isRawJSON?.(data)) {
    return { message: data };
  }
  const { title, ...rest } = data;
  const key = MESSAGE_FIELDS.find((k) => rest[k] !== undefined);
  if (key) return { title, message: rest[key] };
  // No recognised message field: keep every other field as the message.
  return { title, message: Object.keys(rest).length ? rest : undefined };
}

async function fieldsFromForm(body, contentType) {
  let form;
  try {
    form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
  } catch {
    throw httpError(400, 'Could not parse form data.');
  }
  const fields = {};
  const title = form.get('title');
  if (title !== null) fields.title = typeof title === 'string' ? title : await title.text();

  const key = MESSAGE_FIELDS.find((k) => form.has(k));
  // Fall back to the first uploaded file, e.g. `curl -F file=@app.log`.
  let value = key ? form.get(key) : [...form.values()].find((v) => typeof v !== 'string');
  if (value != null) {
    if (typeof value !== 'string') {
      if (fields.title === undefined && value.name) fields.title = value.name;
      value = await value.text();
    }
    fields.message = value;
  }
  return fields;
}

async function readMessageInput(req, url) {
  const body = await readBody(req);
  const contentType = req.headers['content-type'] || '';
  const type = contentType.split(';')[0].trim().toLowerCase();

  let fields;
  if (type === 'application/json' || type.endsWith('+json')) {
    fields = fieldsFromJson(body.toString('utf8'));
  } else if (type === 'application/x-www-form-urlencoded' || type === 'multipart/form-data') {
    fields = await fieldsFromForm(body, contentType);
    // `curl -d 'some text'` labels plain text as a form. With no known fields, keep the body as-is.
    if (type === 'application/x-www-form-urlencoded' && fields.title === undefined && fields.message === undefined) {
      fields = { message: body.toString('utf8') };
    }
  } else {
    fields = { message: body.toString('utf8') };
  }

  const title = normalizeTitle(fields.title ?? url.searchParams.get('title') ?? req.headers['x-title']);
  let message = fields.message;
  if (message === undefined || message === null || message === '') {
    message = url.searchParams.get('message') ?? '';
  }
  if (typeof message !== 'string') message = JSON.stringify(message, null, 2);
  message = message.replace(/\r?\n$/, '');

  if (!message.trim()) {
    throw httpError(
      400,
      'Message is empty. Send it as the request body, or as a "message" field in JSON or form data.',
    );
  }
  return { title, message };
}

function normalizeTitle(value) {
  let title = value;
  if (title != null && typeof title !== 'string') title = JSON.stringify(title);
  title = (title || '').replace(/\s+/g, ' ').trim();
  if (title.length > MAX_TITLE_LENGTH) title = `${title.slice(0, MAX_TITLE_LENGTH - 1)}…`;
  return title || 'Untitled';
}

function clientAddress(req) {
  const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' ? 'localhost' : address || 'unknown';
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function createMessage(req, res, url) {
  const { title, message } = await readMessageInput(req, url);
  const record = createRecord(title, message, clientAddress(req));
  messages.push(record);
  persist();

  const summary = summarize(record);
  broadcast('created', { message: summary, total: messages.length });
  sendJson(res, 201, { ...summary, url: `http://${req.headers.host || `localhost:${PORT}`}/#/${record.id}` });
}

function listMessages(res, url) {
  const query = (url.searchParams.get('q') || '').trim().toLowerCase();
  const limit = Number.parseInt(url.searchParams.get('limit'), 10);
  const result = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (query && !m.title.toLowerCase().includes(query) && !m.message.toLowerCase().includes(query)) continue;
    result.push(summarize(m));
    if (limit > 0 && result.length >= limit) break;
  }
  sendJson(res, 200, { total: messages.length, messages: result });
}

function findMessage(id) {
  const message = messages.find((m) => m.id === id);
  if (!message) throw httpError(404, 'Message not found.');
  return message;
}

function sendRaw(res, message, download) {
  const headers = {
    'content-type': `${message.json ? 'application/json' : 'text/plain'}; charset=utf-8`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  };
  if (download) {
    const base = message.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'message';
    headers['content-disposition'] = `attachment; filename="${base}-${message.id}.${message.json ? 'json' : 'txt'}"`;
  }
  res.writeHead(200, headers);
  res.end(message.message);
}

function deleteMessage(res, id) {
  const index = messages.findIndex((m) => m.id === id);
  if (index === -1) throw httpError(404, 'Message not found.');
  messages.splice(index, 1);
  persist();
  broadcast('deleted', { id, total: messages.length });
  sendJson(res, 200, { deleted: id, total: messages.length });
}

function clearMessages(res) {
  const deleted = messages.length;
  messages = [];
  persist();
  broadcast('cleared', { total: 0 });
  sendJson(res, 200, { deleted, total: 0 });
}

async function serveStatic(req, res, [file, type]) {
  const content = await fsp.readFile(path.join(PUBLIC_DIR, file));
  res.writeHead(200, {
    'content-type': type,
    'content-length': content.length,
    'cache-control': 'no-cache',
    ...SECURITY_HEADERS,
  });
  res.end(req.method === 'HEAD' ? undefined : content);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function allow(res, methods) {
  res.setHeader('allow', methods);
  throw httpError(405, `Method not allowed. Use ${methods}.`);
}

// Cross-origin access is limited to creating messages, so other websites
// open in your browser can post to the dump but cannot read or delete it.
function allowCrossOriginPost(res) {
  res.setHeader('access-control-allow-origin', '*');
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  const method = req.method;

  if (pathname === '/dump' || pathname === '/api/messages') {
    if (method === 'OPTIONS') {
      allowCrossOriginPost(res);
      res.writeHead(204, {
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers': 'Content-Type, X-Title',
        'access-control-max-age': '86400',
      });
      return res.end();
    }
    if (method === 'POST') {
      allowCrossOriginPost(res);
      return createMessage(req, res, url);
    }
    if (pathname === '/api/messages') {
      if (method === 'GET') return listMessages(res, url);
      if (method === 'DELETE') return clearMessages(res);
      return allow(res, 'GET, POST, DELETE');
    }
    return allow(res, 'POST');
  }

  const match = pathname.match(/^\/api\/messages\/(\d+)(\/raw)?$/);
  if (match) {
    const id = Number(match[1]);
    if (match[2]) {
      if (method !== 'GET') return allow(res, 'GET');
      return sendRaw(res, findMessage(id), url.searchParams.has('download'));
    }
    if (method === 'GET') {
      const message = findMessage(id);
      return sendJson(res, 200, { ...summarize(message), message: message.message });
    }
    if (method === 'DELETE') return deleteMessage(res, id);
    return allow(res, 'GET, DELETE');
  }

  if (pathname === '/api/events') {
    if (method !== 'GET') return allow(res, 'GET');
    return openEventStream(req, res);
  }

  const asset = STATIC_FILES.get(pathname);
  if (asset && (method === 'GET' || method === 'HEAD')) return serveStatic(req, res, asset);

  throw httpError(404, 'Not found.');
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}

function networkUrls() {
  const urls = [];
  try {
    for (const addresses of Object.values(os.networkInterfaces())) {
      for (const a of addresses || []) {
        if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${PORT}`);
      }
    }
  } catch {
    // Some platforms (notably Android) refuse to list interfaces.
  }
  return urls;
}

try {
  loadMessages();
} catch (err) {
  console.error(`Could not read ${DATA_FILE}: ${err.message}`);
  console.error('Fix or move that file, then start the server again.');
  process.exit(1);
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (res.headersSent) return res.end();
    sendJson(res, status, { error: status === 500 ? 'Internal server error.' : err.message });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Start with a different one, e.g. PORT=7778 npm start`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const local = `http://localhost:${PORT}`;
  const lines = [
    '',
    '  Message Dump is running',
    '',
    `  Local     ${local}`,
    ...networkUrls().map((u) => `  Network   ${u}`),
    `  Listening ${HOST}:${PORT}`,
    `  Storage   ${DATA_FILE} (${messages.length} message${messages.length === 1 ? '' : 's'})`,
    '',
    `  Try it    curl -d 'Hello there' '${local}/dump?title=First%20message'`,
    '',
  ];
  console.log(lines.join('\n'));
});

function shutdown() {
  for (const res of subscribers) res.end();
  server.close();
  setTimeout(() => process.exit(0), 2000).unref();
  pendingWrite.finally(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
