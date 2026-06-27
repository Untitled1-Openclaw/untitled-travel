import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.TRAVEL_PORT || 3579);
const DATA_FILE = process.env.TRAVEL_DATA_FILE || join(__dirname, 'data', 'board.json');
const UPLOAD_DIR = join(__dirname, 'uploads');
const UPLOAD_PUBLIC_PATH = '/travel/uploads';
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const HISTORY_LIMIT = 99;
const VALID_ENTITIES = new Set(['areas', 'cards', 'days']);
const VALID_TYPES = new Set(['hotel', 'destination', 'daytrip', 'restaurant', 'note', 'transport']);

let board = await loadBoard();
const clients = new Set();
let mutationQueue = Promise.resolve();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    if (!url.pathname.startsWith('/travel/api/')) return sendJson(res, 404, { error: 'Not found' });

    if (req.method === 'OPTIONS') return sendJson(res, 204, {});

    if (req.method === 'GET' && url.pathname === '/travel/api/health') {
      return sendJson(res, 200, { ok: true, updatedAt: board.updatedAt });
    }

    if (req.method === 'GET' && url.pathname === '/travel/api/capabilities') {
      return sendJson(res, 200, capabilities());
    }

    if (req.method === 'GET' && url.pathname === '/travel/api/board') {
      return sendJson(res, 200, { board });
    }

    if (req.method === 'PUT' && url.pathname === '/travel/api/board') {
      const body = await readJson(req);
      board = normalizeBoard(body.board);
      board.updatedAt = Date.now();
      await saveBoard();
      broadcast({ board });
      return sendJson(res, 200, { board });
    }

    if (req.method === 'POST' && url.pathname === '/travel/api/board') {
      const body = await readJson(req);
      const result = await handleMutation(body);
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && url.pathname === '/travel/api/upload') {
      return sendJson(res, 200, await handleUpload(req));
    }

    if (req.method === 'POST' && url.pathname === '/travel/api/actions') {
      const body = await readJson(req);
      const result = await handleAction(body);
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET' && url.pathname === '/travel/api/link-preview') {
      return sendJson(res, 200, await fetchLinkPreview(url.searchParams.get('url')));
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: error.message || 'Server error' });
  }
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  if (url.pathname !== '/travel/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ board, users: users() }));

  ws.on('message', async (raw) => {
    try {
      const message = JSON.parse(raw.toString());
      if (message.type === 'presence' && message.user?.id) {
        ws.user = sanitizeUser(message.user);
        broadcastUsers();
        return;
      }
      if (message.type === 'mutation') {
        await handleMutation(message);
      }
    } catch (error) {
      ws.send(JSON.stringify({ type: 'error', error: error.message || 'Invalid message' }));
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    broadcastUsers();
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Travel API listening on http://127.0.0.1:${PORT}`);
});

async function handleMutation(payload) {
  const run = mutationQueue.then(async () => {
    const mutation = normalizeMutation(payload);
    const historyEntry = payload.suppressHistory ? null : sanitizeHistoryEntry(payload.historyEntry || createHistoryEntry(mutation, payload.user));
    if (historyEntry) pushHistory(historyEntry);
    applyMutation(mutation, payload.user);
    await saveBoard();
    broadcast({ board });
    return { board, mutation, historyEntry };
  });
  mutationQueue = run.catch(() => {});
  return run;
}

async function handleAction(payload) {
  const actor = payload.user || { id: 'cli', name: 'Travel CLI', color: '#24211d' };
  const action = String(payload.action || '');
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};

  if (action === 'create-card') {
    return handleMutation({
      op: 'upsert',
      entity: 'cards',
      id: data.id || idFor('card'),
      patch: normalizeCardPatch(data),
      user: actor,
    });
  }
  if (action === 'create-area') {
    return handleMutation({
      op: 'upsert',
      entity: 'areas',
      id: data.id || idFor('area'),
      patch: normalizeAreaPatch(data),
      user: actor,
    });
  }
  if (action === 'create-day') {
    return handleMutation({
      op: 'upsert',
      entity: 'days',
      id: data.id || idFor('day'),
      patch: normalizeDayPatch(data),
      user: actor,
    });
  }
  if (action === 'assign-card-to-day') {
    const day = board.days[data.dayId];
    if (!day) throw httpError(404, `Day not found: ${data.dayId}`);
    if (!board.cards[data.cardId]) throw httpError(404, `Card not found: ${data.cardId}`);
    return handleMutation({
      op: 'reorder-day',
      entity: 'days',
      id: data.dayId,
      value: uniqueDayItems([...normalizeDayItems(day.items), data.cardId]),
      user: actor,
    });
  }
  if (action === 'remove-card-from-day') {
    const day = board.days[data.dayId];
    if (!day) throw httpError(404, `Day not found: ${data.dayId}`);
    return handleMutation({
      op: 'reorder-day',
      entity: 'days',
      id: data.dayId,
      value: normalizeDayItems(day.items).filter((item) => !dayItemMatchesCard(item, data.cardId)),
      user: actor,
    });
  }

  throw httpError(400, `Unsupported action: ${action}`);
}

async function handleUpload(req) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
  if (!contentType.startsWith('image/')) throw httpError(415, 'Only image uploads are supported');
  const buffer = await readBody(req, MAX_UPLOAD_BYTES);
  if (!buffer.length) throw httpError(400, 'Upload body is empty');
  const originalName = decodeURIComponent(String(req.headers['x-file-name'] || 'image'));
  const fileName = `${crypto.randomUUID()}${imageExtension(contentType, originalName)}`;
  await mkdir(UPLOAD_DIR, { recursive: true });
  await writeFile(join(UPLOAD_DIR, fileName), buffer);
  const path = `${UPLOAD_PUBLIC_PATH}/${fileName}`;
  return {
    url: absolutePublicUrl(req, path),
    path,
    size: buffer.length,
    contentType,
  };
}

function imageExtension(contentType, originalName) {
  const byType = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/avif': '.avif',
  };
  if (byType[contentType]) return byType[contentType];
  const ext = extname(originalName).toLowerCase();
  return ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext) ? ext : '.jpg';
}

function absolutePublicUrl(req, path) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0] || 'https';
  const host = String(req.headers.host || 'untitled1.cc');
  return `${proto}://${host}${path}`;
}

function normalizeMutation(payload) {
  const op = String(payload.op || '');
  const entity = String(payload.entity || '');
  const id = String(payload.id || '');
  if (!['upsert', 'delete', 'reorder-day', 'undo'].includes(op)) throw httpError(400, `Unsupported op: ${op}`);
  if (op === 'undo') return { op, entity, id, value: payload.value || null };
  if (!VALID_ENTITIES.has(entity)) throw httpError(400, `Unsupported entity: ${entity}`);
  if (!id) throw httpError(400, 'Mutation id is required');
  if (op === 'upsert' && (!payload.patch || typeof payload.patch !== 'object')) throw httpError(400, 'Upsert patch is required');
  if (op === 'reorder-day' && !Array.isArray(payload.value)) throw httpError(400, 'reorder-day value must be an array');
  return { op, entity, id, patch: payload.patch || null, value: payload.value ?? null };
}

function applyMutation(mutation, user) {
  if (mutation.op === 'undo') {
    board.history = (board.history || []).filter((entry) => entry.id !== mutation.id);
    touchBoard();
    return;
  }
  if (mutation.op === 'upsert') {
    const cleanPatch = sanitizeDataUrls(mutation.patch);
    if (mutation.entity === 'days' && Object.hasOwn(cleanPatch, 'areaIds')) cleanPatch.areaIds = normalizeAreaIds(cleanPatch.areaIds);
    board[mutation.entity][mutation.id] = {
      ...(board[mutation.entity][mutation.id] || {}),
      ...cleanPatch,
      id: mutation.id,
      updatedBy: user?.id || 'api',
      updatedAt: Date.now(),
      createdAt: board[mutation.entity][mutation.id]?.createdAt || cleanPatch.createdAt || Date.now(),
    };
  }
  if (mutation.op === 'delete') {
    delete board[mutation.entity][mutation.id];
    if (mutation.entity === 'areas') {
      for (const card of Object.values(board.cards)) {
        if (card.areaId === mutation.id) card.areaId = null;
      }
    }
    if (mutation.entity === 'cards') {
      for (const day of Object.values(board.days)) {
        day.items = normalizeDayItems(day.items).filter((item) => !dayItemBelongsToCard(item, mutation.id));
      }
    }
  }
  if (mutation.op === 'reorder-day') {
    if (!board.days[mutation.id]) throw httpError(404, `Day not found: ${mutation.id}`);
    board.days[mutation.id].items = uniqueDayItems(mutation.value);
    board.days[mutation.id].updatedBy = user?.id || 'api';
    board.days[mutation.id].updatedAt = Date.now();
  }
  touchBoard();
}

function createHistoryEntry(mutation, user) {
  const inverse = inverseFor(mutation);
  if (!inverse.length) return null;
  return {
    id: idFor('history'),
    at: Date.now(),
    actor: user?.name || 'API',
    action: describeMutation(mutation),
    details: {
      entity: mutation.entity,
      id: mutation.id,
      fields: mutation.patch ? Object.keys(mutation.patch) : ['items'],
      before: snapshotBefore(mutation),
      after: mutation.patch || mutation.value || null,
    },
    inverse,
  };
}

function inverseFor(mutation) {
  const current = structuredClone(board[mutation.entity]?.[mutation.id] || null);
  if (mutation.op === 'upsert') {
    if (!current) return [{ op: 'delete', entity: mutation.entity, id: mutation.id }];
    return [{ op: 'upsert', entity: mutation.entity, id: mutation.id, patch: previousPatch(current, mutation.patch) }];
  }
  if (mutation.op === 'delete') {
    if (!current) return [];
    const inverse = [{ op: 'upsert', entity: mutation.entity, id: mutation.id, patch: current }];
    if (mutation.entity === 'areas') {
      for (const card of Object.values(board.cards)) {
        if (card.areaId === mutation.id) inverse.push({ op: 'upsert', entity: 'cards', id: card.id, patch: structuredClone(card) });
      }
    }
    return inverse;
  }
  if (mutation.op === 'reorder-day') {
    return [{ op: 'reorder-day', entity: mutation.entity, id: mutation.id, value: normalizeDayItems(current?.items) }];
  }
  return [];
}

function previousPatch(current, patch) {
  return Object.fromEntries(Object.keys(patch || {}).map((field) => [field, structuredClone(current[field] ?? fieldFallback(field))]));
}

function fieldFallback(field) {
  return ['links', 'images'].includes(field) ? [] : '';
}

function snapshotBefore(mutation) {
  const current = board[mutation.entity]?.[mutation.id] || null;
  if (!current) return null;
  if (mutation.patch) {
    return Object.fromEntries(Object.keys(mutation.patch).map((field) => [field, current[field] ?? null]));
  }
  if (mutation.op === 'reorder-day') return normalizeDayItems(current.items);
  return current;
}

function describeMutation(mutation) {
  const noun = mutation.entity?.replace(/s$/, '') || 'item';
  if (mutation.op === 'upsert') return board[mutation.entity]?.[mutation.id] ? `Updated ${noun}` : `Created ${noun}`;
  if (mutation.op === 'delete') return `Deleted ${noun}`;
  if (mutation.op === 'reorder-day') return 'Updated day plan';
  return 'Changed board';
}

function pushHistory(entry) {
  board.history = [entry, ...(board.history || []).filter((item) => item.id !== entry.id)].slice(0, HISTORY_LIMIT);
}

function normalizeBoard(value) {
  const days = value?.days && typeof value.days === 'object' ? value.days : {};
  for (const day of Object.values(days)) {
    if (day && typeof day === 'object') {
      day.items = normalizeDayItems(day.items);
      day.areaIds = normalizeAreaIds(day.areaIds);
    }
  }
  return {
    version: Number(value?.version || 1),
    updatedAt: Number(value?.updatedAt || Date.now()),
    title: String(value?.title || 'Shared Travel Board'),
    people: value?.people && typeof value.people === 'object' ? value.people : {},
    history: Array.isArray(value?.history) ? value.history.map(sanitizeHistoryEntry).filter(Boolean).slice(0, HISTORY_LIMIT) : [],
    areas: sanitizeDataUrls(value?.areas && typeof value.areas === 'object' ? value.areas : {}),
    cards: sanitizeDataUrls(value?.cards && typeof value.cards === 'object' ? value.cards : {}),
    days,
  };
}

function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const inverse = Array.isArray(entry.inverse)
    ? entry.inverse
        .map((operation) => ({
          op: String(operation?.op || ''),
          entity: String(operation?.entity || ''),
          id: operation?.id == null ? null : String(operation.id),
          patch: operation?.patch && typeof operation.patch === 'object' ? sanitizeDataUrls(operation.patch) : null,
          value: operation?.op === 'reorder-day' ? normalizeDayItems(operation.value) : sanitizeDataUrls(operation?.value ?? null),
        }))
        .filter((operation) => ['upsert', 'delete', 'reorder-day'].includes(operation.op) && VALID_ENTITIES.has(operation.entity))
    : [];
  if (!inverse.length) return null;
  return {
    id: String(entry.id || idFor('history')),
    at: Number(entry.at || Date.now()),
    actor: String(entry.actor || 'Traveler').slice(0, 80),
    action: String(entry.action || 'Updated board').slice(0, 160),
    details: sanitizeDataUrls(entry.details || null),
    inverse,
  };
}

function sanitizeDataUrls(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sanitizeDataUrls);
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'images' && Array.isArray(item)) {
      result[key] = item.filter((image) => image && typeof image === 'object' && !String(image.src || '').startsWith('data:'));
    } else if (key === 'src' && typeof item === 'string' && item.startsWith('data:')) {
      result[key] = '';
    } else if (typeof item === 'string' && item.startsWith('data:image/')) {
      result[key] = '[uploaded image required]';
    } else {
      result[key] = sanitizeDataUrls(item);
    }
  }
  return result;
}

function normalizeCardPatch(data) {
  const now = Date.now();
  return {
    title: String(data.title || 'New travel note'),
    type: VALID_TYPES.has(data.type) ? data.type : 'note',
    notes: String(data.notes || ''),
    links: Array.isArray(data.links) ? unique(data.links.map(String)) : [],
    images: Array.isArray(data.images) ? data.images : [],
    areaId: data.areaId || null,
    x: finiteNumber(data.x, 44),
    y: finiteNumber(data.y, 102),
    w: finiteNumber(data.w, 270),
    h: finiteNumber(data.h, 190),
    createdAt: finiteNumber(data.createdAt, now),
  };
}

function normalizeAreaPatch(data) {
  const now = Date.now();
  return {
    title: String(data.title || 'New city'),
    color: String(data.color || '#f6d365'),
    x: finiteNumber(data.x, 24),
    y: finiteNumber(data.y, 36),
    w: finiteNumber(data.w, 580),
    h: finiteNumber(data.h, 380),
    createdAt: finiteNumber(data.createdAt, now),
  };
}

function normalizeDayPatch(data) {
  const now = Date.now();
  return {
    title: String(data.title || `Day ${Object.keys(board.days).length + 1}`),
    date: String(data.date || ''),
    notes: String(data.notes || ''),
    areaIds: normalizeAreaIds(data.areaIds),
    items: uniqueDayItems(data.items),
    createdAt: finiteNumber(data.createdAt, now),
  };
}

async function fetchLinkPreview(rawUrl) {
  if (!rawUrl) throw httpError(400, 'url is required');
  const target = new URL(rawUrl);
  if (!['http:', 'https:'].includes(target.protocol)) throw httpError(400, 'Only http and https links are supported');
  const response = await fetch(target, {
    redirect: 'follow',
    headers: { 'user-agent': 'TravelBoard/1.0 link preview' },
    signal: AbortSignal.timeout(8000),
  });
  const html = await response.text();
  return {
    url: target.href,
    title: pickMeta(html, 'og:title') || pickTitle(html),
    description: pickMeta(html, 'og:description') || pickMeta(html, 'description'),
    image: absolutize(pickMeta(html, 'og:image'), target.href),
  };
}

function pickTitle(html) {
  return decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
}

function pickMeta(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, 'i'),
    new RegExp(`<meta[^>]+name=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`, 'i'),
  ];
  for (const pattern of patterns) {
    const value = html.match(pattern)?.[1];
    if (value) return decodeHtml(value).trim();
  }
  return '';
}

function decodeHtml(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function absolutize(value, base) {
  if (!value) return '';
  try {
    return new URL(value, base).href;
  } catch {
    return '';
  }
}

async function readJson(req) {
  const body = await readBody(req, 10 * 1024 * 1024);
  if (!body.length) return {};
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw httpError(400, 'Request body must be JSON');
  }
}

async function readBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw httpError(413, 'Request body is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'content-type,x-file-name',
  });
  res.end(JSON.stringify(payload, null, 2));
}

async function loadBoard() {
  if (existsSync(DATA_FILE)) {
    return normalizeBoard(JSON.parse(await readFile(DATA_FILE, 'utf8')));
  }
  return defaultBoard();
}

async function saveBoard() {
  await mkdir(dirname(DATA_FILE), { recursive: true });
  await writeFile(DATA_FILE, JSON.stringify(board, null, 2));
}

function touchBoard() {
  board.version = Number(board.version || 1);
  board.updatedAt = Date.now();
}

function broadcast(payload) {
  const data = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === client.OPEN) client.send(data);
  }
}

function broadcastUsers() {
  broadcast({ users: users() });
}

function users() {
  return [...clients].map((client) => client.user).filter(Boolean);
}

function sanitizeUser(user) {
  return {
    id: String(user.id),
    name: String(user.name || 'Traveler'),
    color: String(user.color || '#2f6fed'),
  };
}

function capabilities() {
  return {
    resources: ['board', 'areas', 'cards', 'days'],
    mutations: ['upsert', 'delete', 'reorder-day'],
    actions: ['create-card', 'create-area', 'create-day', 'assign-card-to-day', 'remove-card-from-day'],
    endpoints: {
      board: '/travel/api/board',
      actions: '/travel/api/actions',
      websocket: '/travel/ws',
    },
  };
}

function defaultBoard() {
  const now = Date.now();
  return {
    version: 1,
    updatedAt: now,
    title: 'Shared Travel Board',
    people: {},
    history: [],
    areas: {
      'area-lisbon': {
        id: 'area-lisbon',
        title: 'Lisbon',
        color: '#f6d365',
        x: 24,
        y: 36,
        w: 720,
        h: 500,
        createdAt: now,
        updatedAt: now,
      },
    },
    cards: {
      'card-hotel-shortlist': {
        id: 'card-hotel-shortlist',
        areaId: 'area-lisbon',
        type: 'hotel',
        title: 'Hotel shortlist',
        notes: 'Paste booking links here and add pros, cons, prices, or room notes.',
        links: [],
        x: 44,
        y: 102,
        w: 270,
        h: 220,
        createdAt: now,
        updatedAt: now,
      },
      'card-dinner-ideas': {
        id: 'card-dinner-ideas',
        areaId: 'area-lisbon',
        type: 'restaurant',
        title: 'Dinner ideas',
        notes: 'Add neighborhoods, reservation notes, and must-try dishes.',
        links: [],
        x: 338,
        y: 102,
        w: 270,
        h: 220,
        createdAt: now,
        updatedAt: now,
      },
    },
    days: {
      'day-1': {
        id: 'day-1',
        title: 'Day 1',
        date: '',
        notes: '',
        areaIds: [],
        items: ['card-hotel-shortlist', 'card-dinner-ideas'],
        createdAt: now,
        updatedAt: now,
      },
    },
  };
}

function idFor(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function normalizeDayItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return null;
      const subcardId = item.subcardId || item.id;
      const cardId = item.cardId || item.parentId;
      if ((item.type === 'subcard' || subcardId) && cardId && subcardId) {
        return {
          type: 'subcard',
          cardId: String(cardId),
          subcardId: String(subcardId),
          title: String(item.title || item.subcardTitle || ''),
          parentTitle: String(item.parentTitle || item.cardTitle || ''),
        };
      }
      if (item.type === 'card' && item.cardId) return String(item.cardId);
      return null;
    })
    .filter(Boolean);
}

function normalizeAreaIds(areaIds) {
  return Array.isArray(areaIds) ? unique(areaIds.map(String).filter(Boolean)) : [];
}

function uniqueDayItems(items) {
  const seen = new Set();
  return normalizeDayItems(items).filter((item) => {
    const key = typeof item === 'string' ? `card:${item}` : `subcard:${item.cardId}:${item.subcardId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dayItemMatchesCard(item, cardId) {
  return typeof item === 'string' ? item === cardId : item?.type === 'card' && item.cardId === cardId;
}

function dayItemBelongsToCard(item, cardId) {
  return typeof item === 'string' ? item === cardId : item?.cardId === cardId;
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
