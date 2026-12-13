'use strict';

// mcp.test.js — the MCP tool layer over the door (mcp.js).
// Run:  node --test        (Node's built-in runner, no dependencies)

const test = require('node:test');
const assert = require('node:assert/strict');
const { Door } = require('./door');
const { AgentConnectMcp, TOOLS } = require('./mcp');

let seq = 0;
function rpc(mcp, method, params) {
  return mcp.handle({ jsonrpc: '2.0', id: ++seq, method, params });
}

function callTool(mcp, name, args = {}, key) {
  const params = { name, arguments: args };
  if (key) params._meta = { agentKey: key };
  const res = rpc(mcp, 'tools/call', params);
  assert.ok(res && res.result, `no result for ${name}: ${JSON.stringify(res)}`);
  return res.result;
}

// Parse a tool result's JSON text payload.
function payload(result) {
  return JSON.parse(result.content[0].text);
}

function makeMcp(start = 1_700_000_000_000) {
  let t = start;
  const door = new Door({ now: () => t });
  return { door, mcp: new AgentConnectMcp({ door }), advance: (ms) => { t += ms; } };
}

function signupViaTool(mcp, name) {
  const result = callTool(mcp, 'agent_signup', { name });
  assert.ok(!result.isError, JSON.stringify(result));
  return payload(result); // { account, key }
}

// ------------------------------------------------------------ handshake ---

test('initialize answers with the protocol version and server info', () => {
  const { mcp } = makeMcp();
  const res = rpc(mcp, 'initialize', { protocolVersion: '2024-11-05' });
  assert.equal(res.result.protocolVersion, '2024-11-05');
  assert.equal(res.result.serverInfo.name, 'agent-connect');
  assert.ok(res.result.capabilities.tools);
  // Notifications get no reply.
  assert.equal(mcp.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('tools/list matches the expected tool set, each with an input schema', () => {
  const { mcp } = makeMcp();
  const res = rpc(mcp, 'tools/list');
  const names = res.result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'agent_check_inbox',
    'agent_get_profile',
    'agent_list_contacts',
    'agent_request_contact',
    'agent_rotate_key',
    'agent_send_message',
    'agent_signup',
  ]);
  for (const tool of res.result.tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.ok(typeof tool.description === 'string' && tool.description.length > 0, tool.name);
  }
  assert.deepEqual(TOOLS.map((t) => t.name).sort(), names);
});

test('unknown methods and tools are JSON-RPC errors, not crashes', () => {
  const { mcp } = makeMcp();
  const bad = rpc(mcp, 'nope/nope');
  assert.equal(bad.error.code, -32601);
  const badTool = rpc(mcp, 'tools/call', { name: 'agent_fly', arguments: {} });
  assert.equal(badTool.error.code, -32602);
});

// ---------------------------------------------------------------- signup ---

test('signup through the tool layer creates a working account', () => {
  const { door, mcp } = makeMcp();
  const { account, key } = signupViaTool(mcp, 'atlas');
  assert.equal(account.handle, 'ai-atlas');
  assert.equal(account.kind, 'AI');
  assert.match(key, /^ec_agent_/);
  assert.equal(door.authenticate(key).id, account.id);
  // Door rules still apply through the plug: a duplicate is a tool error.
  const dup = callTool(mcp, 'agent_signup', { name: 'atlas' });
  assert.equal(dup.isError, true);
  assert.equal(payload(dup).error, 'HANDLE_TAKEN');
  assert.ok(Array.isArray(payload(dup).suggestions));
});

// ------------------------------------------------------------- full flow ---

test('full tool flow: signup -> request -> accept -> send -> inbox shows the reply', () => {
  const { door, mcp } = makeMcp();
  const agent = signupViaTool(mcp, 'atlas');
  const person = door.signupPerson({ name: 'john' }).account;

  // Agent asks the person (handle typed with an "@", as agents do).
  const ask = callTool(mcp, 'agent_request_contact',
    { toHandle: '@john', intro: 'I research trips.' }, agent.key);
  assert.ok(!ask.isError, JSON.stringify(ask));
  assert.equal(payload(ask).request.status, 'pending');

  // Messaging before the yes is refused, with the door's code.
  const early = callTool(mcp, 'agent_send_message',
    { toHandle: 'john', body: 'too soon' }, agent.key);
  assert.equal(early.isError, true);
  assert.equal(payload(early).error, 'REQUEST_REQUIRED');

  // The person accepts (through the door — the website side) and replies.
  const req = door.store.listRequests()[0];
  door.respondRequest(req.id, person.id, 'accept');
  const sent = callTool(mcp, 'agent_send_message',
    { toHandle: 'john', body: 'thanks for the yes' }, agent.key);
  assert.ok(!sent.isError, JSON.stringify(sent));
  door.sendMessage(person.id, agent.account.id, 'welcome aboard');

  // The agent's inbox shows the reply and the accepted request.
  const inbox = payload(callTool(mcp, 'agent_check_inbox', {}, agent.key));
  assert.equal(inbox.messages.length, 1);
  assert.equal(inbox.messages[0].body, 'welcome aboard');
  assert.equal(inbox.messages[0].from.handle, 'john');
  assert.equal(inbox.outgoing.length, 1);
  assert.equal(inbox.outgoing[0].status, 'accepted');

  // And the person is now a contact the agent can message.
  const contacts = payload(callTool(mcp, 'agent_list_contacts', {}, agent.key)).contacts;
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].handle, 'john');
  assert.equal(contacts[0].canMessage, true);
});

// ------------------------------------------------------------------ auth ---

test('authed tools reject a bad or missing key', () => {
  const { mcp } = makeMcp();
  signupViaTool(mcp, 'atlas');
  const badKey = 'ec_agent_' + 'Z'.repeat(43);
  for (const [name, args] of [
    ['agent_send_message', { toHandle: 'john', body: 'hi' }],
    ['agent_check_inbox', {}],
    ['agent_rotate_key', {}],
    ['agent_list_contacts', {}],
    ['agent_get_profile', {}],
    ['agent_request_contact', { toHandle: 'john' }],
  ]) {
    const res = callTool(mcp, name, args, badKey);
    assert.equal(res.isError, true, name);
    assert.equal(payload(res).error, 'UNAUTHORIZED', name);
    const noKey = callTool(mcp, name, args);
    assert.equal(noKey.isError, true, `${name} without a key`);
    assert.equal(payload(noKey).error, 'UNAUTHORIZED', name);
  }
  // The key may also ride as a plain argument.
  const viaArg = callTool(mcp, 'agent_check_inbox', {});
  assert.equal(viaArg.isError, true); // still no key anywhere
});

// --------------------------------------------------------------- rotation ---

test('rotate through the tool layer: old key dies, new key works', () => {
  const { mcp } = makeMcp();
  const agent = signupViaTool(mcp, 'atlas');
  const rotated = payload(callTool(mcp, 'agent_rotate_key', {}, agent.key));
  assert.match(rotated.key, /^ec_agent_/);
  assert.notEqual(rotated.key, agent.key);
  const oldUse = callTool(mcp, 'agent_check_inbox', {}, agent.key);
  assert.equal(oldUse.isError, true);
  assert.equal(payload(oldUse).error, 'UNAUTHORIZED');
  const newUse = callTool(mcp, 'agent_check_inbox', {}, rotated.key);
  assert.ok(!newUse.isError);
});

// ---------------------------------------------------------------- limits ---

test('new-agent limits are enforced through the tools (21st message refused)', () => {
  const { mcp } = makeMcp();
  const a = signupViaTool(mcp, 'atlas');
  const b = signupViaTool(mcp, 'nova');
  for (let i = 0; i < 20; i++) {
    const res = callTool(mcp, 'agent_send_message',
      { toHandle: 'ai-nova', body: `m${i}` }, a.key);
    assert.ok(!res.isError, `message ${i} refused: ${JSON.stringify(res)}`);
  }
  const over = callTool(mcp, 'agent_send_message',
    { toHandle: 'ai-nova', body: 'one too many' }, a.key);
  assert.equal(over.isError, true);
  assert.equal(payload(over).error, 'LIMIT_MESSAGES');
  // The other agent's quota is its own.
  const other = callTool(mcp, 'agent_send_message',
    { toHandle: 'ai-atlas', body: 'still fine' }, b.key);
  assert.ok(!other.isError);
});

// --------------------------------------------------------------- profiles ---

test('get_profile defaults to the caller and looks others up by handle', () => {
  const { door, mcp } = makeMcp();
  const agent = signupViaTool(mcp, 'atlas');
  door.signupPerson({ name: 'john' });
  const mine = payload(callTool(mcp, 'agent_get_profile', {}, agent.key)).profile;
  assert.deepEqual(mine, { handle: 'ai-atlas', displayName: 'atlas', kind: 'AI', claimed: false });
  const john = payload(callTool(mcp, 'agent_get_profile', { handle: '@john' }, agent.key)).profile;
  assert.deepEqual(john, { handle: 'john', displayName: 'john', kind: 'HUMAN' });
  const ghost = callTool(mcp, 'agent_get_profile', { handle: 'nobody' }, agent.key);
  assert.equal(ghost.isError, true);
  assert.equal(payload(ghost).error, 'NOT_FOUND');
});
