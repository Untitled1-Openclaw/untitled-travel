#!/usr/bin/env node
const API_BASE = (process.env.TRAVEL_API || 'http://127.0.0.1:3579').replace(/\/$/, '');
const USER = {
  id: process.env.TRAVEL_USER_ID || 'cli',
  name: process.env.TRAVEL_USER_NAME || 'Travel CLI',
  color: process.env.TRAVEL_USER_COLOR || '#24211d',
};

const [command, ...args] = process.argv.slice(2);

try {
  await main(command, args);
} catch (error) {
  console.error(error.message || error);
  process.exit(1);
}

async function main(command, args) {
  if (!command || ['help', '-h', '--help'].includes(command)) return printHelp();

  if (command === 'health') return print(await api('GET', '/travel/api/health'));
  if (command === 'capabilities') return print(await api('GET', '/travel/api/capabilities'));
  if (command === 'board') return print((await api('GET', '/travel/api/board')).board);
  if (command === 'list') return list(args[0] || 'cards');
  if (command === 'add-card') return printResult(await action('create-card', parseOptions(args)));
  if (command === 'add-area') return printResult(await action('create-area', parseOptions(args)));
  if (command === 'add-day') return printResult(await action('create-day', parseOptions(args)));
  if (command === 'update') return update(args);
  if (command === 'delete') return remove(args);
  if (command === 'assign-card') return assignCard(args, false);
  if (command === 'unassign-card') return assignCard(args, true);
  if (command === 'mutation') return rawMutation(args);

  throw new Error(`Unknown command: ${command}`);
}

async function list(entity) {
  const board = (await api('GET', '/travel/api/board')).board;
  if (!['areas', 'cards', 'days'].includes(entity)) throw new Error('list expects areas, cards, or days');
  const items = Object.values(board[entity] || {});
  for (const item of items) {
    if (entity === 'cards') console.log(`${item.id}\t${item.title || 'Untitled'}\t${item.type || 'note'}\t${item.areaId || ''}`);
    if (entity === 'areas') console.log(`${item.id}\t${item.title || 'Area'}\t${item.color || ''}`);
    if (entity === 'days') console.log(`${item.id}\t${item.title || 'Day'}\t${item.date || ''}\t${(item.items || []).join(',')}`);
  }
}

async function update(args) {
  const [entity, id, ...rest] = args;
  if (!entity || !id) throw new Error('Usage: travel-cli update <areas|cards|days> <id> --field value');
  const patch = parseOptions(rest);
  return printResult(await mutation({ op: 'upsert', entity, id, patch }));
}

async function remove(args) {
  const [entity, id] = args;
  if (!entity || !id) throw new Error('Usage: travel-cli delete <areas|cards|days> <id>');
  return printResult(await mutation({ op: 'delete', entity, id }));
}

async function assignCard(args, remove) {
  const options = parseOptions(args);
  const actionName = remove ? 'remove-card-from-day' : 'assign-card-to-day';
  if (!options.cardId || !options.dayId) throw new Error(`Usage: travel-cli ${remove ? 'unassign-card' : 'assign-card'} --card-id <id> --day-id <id>`);
  return printResult(await action(actionName, options));
}

async function rawMutation(args) {
  const json = args.join(' ');
  if (!json) throw new Error("Usage: travel-cli mutation '{\"op\":\"upsert\",...}'");
  return printResult(await mutation(JSON.parse(json)));
}

async function action(actionName, data) {
  return api('POST', '/travel/api/actions', { action: actionName, data, user: USER });
}

async function mutation(payload) {
  return api('POST', '/travel/api/board', { type: 'mutation', user: USER, ...payload });
}

async function api(method, path, body) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(payload?.error || `${response.status} ${response.statusText}`);
  return payload;
}

function parseOptions(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (!token.startsWith('--')) throw new Error(`Unexpected argument: ${token}`);
    const key = camelCase(token.slice(2));
    const next = args[index + 1];
    if (next == null || next.startsWith('--')) {
      options[key] = true;
      continue;
    }
    options[key] = parseValue(next);
    index += 1;
  }
  return options;
}

function parseValue(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value.startsWith('[') || value.startsWith('{')) return JSON.parse(value);
  const number = Number(value);
  return Number.isFinite(number) && value.trim() !== '' ? number : value;
}

function camelCase(value) {
  return value.replace(/-([a-z])/g, (_, char) => char.toUpperCase());
}

function print(value) {
  console.log(JSON.stringify(value, null, 2));
}

function printResult(result) {
  print({
    ok: true,
    mutation: result.mutation,
    historyEntry: result.historyEntry,
    updatedAt: result.board?.updatedAt,
  });
}

function printHelp() {
  console.log(`Travel Board CLI

Usage:
  travel-cli health
  travel-cli capabilities
  travel-cli board
  travel-cli list <cards|areas|days>
  travel-cli add-card --title "Museum" --type destination --area-id area-lisbon --notes "Book tickets"
  travel-cli add-area --title Porto --color "#7aa6c2"
  travel-cli add-day --title "Day 2" --date 2026-07-04
  travel-cli update <areas|cards|days> <id> --title "New title"
  travel-cli delete <areas|cards|days> <id>
  travel-cli assign-card --card-id <card> --day-id <day>
  travel-cli unassign-card --card-id <card> --day-id <day>
  travel-cli mutation '{"op":"upsert","entity":"cards","id":"card-1","patch":{"title":"Test"}}'

Environment:
  TRAVEL_API=http://127.0.0.1:3579
  TRAVEL_USER_NAME="Agent"
`);
}
