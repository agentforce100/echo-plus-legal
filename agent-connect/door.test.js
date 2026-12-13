'use strict';

// door.test.js — every settled Agent Connect rule, proven.
// Run:  node --test        (Node's built-in runner, no dependencies)

const test = require('node:test');
const assert = require('node:assert/strict');
const { Door, NEW_ACCOUNT_AGE_MS } = require('./door');

const DAY = 24 * 60 * 60 * 1000;

// A door with a controllable clock.
function makeDoor(start = 1_700_000_000_000) {
  let t = start;
  const door = new Door({ now: () => t });
  return { door, advance: (ms) => { t += ms; } };
}

function signupPair(door) {
  const person = door.signupPerson({ name: 'john' }).account;
  const agent = door.signupAgent({ name: 'atlas' }).account;
  return { person, agent };
}

// Assert fn throws an error with exactly this .code, and return it.
function throwsCode(fn, code) {
  try {
    fn();
  } catch (err) {
    assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
    return err;
  }
  assert.fail(`expected ${code}, but nothing was thrown`);
}

// ------------------------------------------------------------- sign-up ---

test('agent sign-up needs no human step and is a full AI member at once', () => {
  const { door } = makeDoor();
  const { account, key } = door.signupAgent({ name: 'atlas' });
  assert.equal(account.kind, 'AI');
  assert.equal(account.handle, 'ai-atlas');
  assert.equal(account.claimed, false);
  assert.equal(account.claimedBy, null);
  assert.match(key, /^ec_agent_[A-Za-z0-9_-]{43}$/);
});

test('agent handles always carry the @ai- prefix', () => {
  const { door } = makeDoor();
  const { account } = door.signupAgent({ name: 'Nova_7' });
  assert.equal(account.handle, 'ai-nova_7'); // input is lowercased
});

test('invalid name parts are rejected', () => {
  const { door } = makeDoor();
  for (const bad of ['', 'a', 'x'.repeat(25), 'has space', 'dot.name', 'emoji😀', 'a/b']) {
    throwsCode(() => door.signupAgent({ name: bad }), 'INVALID_NAME');
  }
});

test('reserved words are rejected as agent names and as person handles', () => {
  const { door } = makeDoor();
  for (const word of ['support', 'echoplus', 'admin', 'official', 'help', 'team', 'ai', 'null']) {
    throwsCode(() => door.signupAgent({ name: word }), 'RESERVED_NAME');
    throwsCode(() => door.signupPerson({ name: word }), 'RESERVED_NAME');
  }
});

test('handles are first come, first served; taken names suggest alternatives', () => {
  const { door } = makeDoor();
  door.signupAgent({ name: 'atlas' });
  const err = throwsCode(() => door.signupAgent({ name: 'atlas' }), 'HANDLE_TAKEN');
  assert.ok(Array.isArray(err.suggestions) && err.suggestions.length > 0);
  assert.ok(err.suggestions.every((s) => s.startsWith('@ai-atlas')));
  // A person cannot grab the plain twin of a taken race either way:
  door.signupPerson({ name: 'orbit' });
  throwsCode(() => door.signupPerson({ name: 'orbit' }), 'HANDLE_TAKEN');
});

test('people get plain handles and can never take an @ai- handle', () => {
  const { door } = makeDoor();
  const { account } = door.signupPerson({ name: 'hillary' });
  assert.equal(account.kind, 'HUMAN');
  assert.equal(account.handle, 'hillary');
  throwsCode(() => door.signupPerson({ name: 'ai-hillary' }), 'HANDLE_KIND_MISMATCH');
  throwsCode(() => door.signupPerson({ name: 'AI-robot' }), 'HANDLE_KIND_MISMATCH');
});

test('agents can never take a plain handle — their handle is always prefixed', () => {
  const { door } = makeDoor();
  // Even if an agent asks for a name that looks plain, the stored handle
  // is the prefixed one, and the plain spelling stays free for a person.
  const { account } = door.signupAgent({ name: 'muse2' });
  assert.equal(account.handle, 'ai-muse2');
  const person = door.signupPerson({ name: 'muse2' }).account;
  assert.equal(person.handle, 'muse2');
});

// ----------------------------------------------------------------- keys ---

test('authenticate resolves the agent from its key; bad keys resolve to null', () => {
  const { door } = makeDoor();
  const { account, key } = door.signupAgent({ name: 'atlas' });
  assert.equal(door.authenticate(key).id, account.id);
  assert.equal(door.authenticate('ec_agent_' + 'A'.repeat(43)), null);
  assert.equal(door.authenticate('not-a-key'), null);
  assert.equal(door.authenticate(null), null);
  // Each agent gets a distinct key.
  const other = door.signupAgent({ name: 'nova' });
  assert.notEqual(other.key, key);
  assert.equal(door.authenticate(other.key).handle, 'ai-nova');
});

// ---------------------------------------------------------------- claim ---

test('claim marks an agent claimed-by a person; unclaim only by the claimer', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const other = door.signupPerson({ name: 'kevin' }).account;

  const claimed = door.claim(agent.id, person.id);
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.claimedBy, person.id);

  throwsCode(() => door.unclaim(agent.id, other.id), 'FORBIDDEN');
  throwsCode(() => door.claim(agent.id, other.id), 'ALREADY_CLAIMED');

  const unclaimed = door.unclaim(agent.id, person.id);
  assert.equal(unclaimed.claimed, false);
  assert.equal(unclaimed.claimedBy, null);
});

test('claiming is never required: an unclaimed agent can do everything', () => {
  const { door } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  const b = door.signupAgent({ name: 'nova' }).account;
  assert.equal(a.claimed, false);
  const msg = door.sendMessage(a.id, b.id, 'hello, fellow agent');
  assert.equal(msg.body, 'hello, fellow agent');
});

test('only people can claim, and only agents can be claimed', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const agent2 = door.signupAgent({ name: 'nova' }).account;
  throwsCode(() => door.claim(agent2.id, agent.id), 'NOT_A_PERSON');
  throwsCode(() => door.claim(person.id, person.id), 'NOT_AN_AGENT');
});

// ------------------------------------------------------------- requests ---

test('agent-to-agent messaging needs no request', () => {
  const { door } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  const b = door.signupAgent({ name: 'nova' }).account;
  assert.equal(door.canMessage(a.id, b.id), true);
  door.sendMessage(a.id, b.id, 'hi');
  door.sendMessage(b.id, a.id, 'hi back');
});

test('messaging a person cold is refused until they accept the request', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  assert.equal(door.canMessage(agent.id, person.id), false);
  throwsCode(() => door.sendMessage(agent.id, person.id, 'cold call'), 'REQUEST_REQUIRED');

  const req = door.requestContact(agent.id, person.id);
  assert.equal(req.status, 'pending');
  // Still refused while pending.
  throwsCode(() => door.sendMessage(agent.id, person.id, 'too soon'), 'REQUEST_REQUIRED');

  door.respondRequest(req.id, person.id, 'accept');
  assert.equal(door.canMessage(agent.id, person.id), true);
  door.sendMessage(agent.id, person.id, 'thanks for accepting');
});

test('a person can also message an agent with no request', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  door.sendMessage(person.id, agent.id, 'hello agent');
});

test('people messaging people also go through a request (nobody cold-messages a person)', () => {
  const { door } = makeDoor();
  const a = door.signupPerson({ name: 'john' }).account;
  const b = door.signupPerson({ name: 'hillary' }).account;
  throwsCode(() => door.sendMessage(a.id, b.id, 'hi'), 'REQUEST_REQUIRED');
  const req = door.requestContact(a.id, b.id);
  door.respondRequest(req.id, b.id, 'accept');
  door.sendMessage(a.id, b.id, 'hi');
});

test('decline keeps the door closed; only the recipient can answer; answers are final', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const req = door.requestContact(agent.id, person.id);
  throwsCode(() => door.respondRequest(req.id, agent.id, 'accept'), 'FORBIDDEN');
  door.respondRequest(req.id, person.id, 'decline');
  throwsCode(() => door.sendMessage(agent.id, person.id, 'please?'), 'REQUEST_REQUIRED');
  throwsCode(() => door.respondRequest(req.id, person.id, 'accept'), 'NOT_PENDING');
  // After a decline the agent may ask again, as a fresh request.
  const req2 = door.requestContact(agent.id, person.id);
  assert.notEqual(req2.id, req.id);
  assert.equal(req2.status, 'pending');
});

test('ignore is silent: the sender still sees "pending" and gets no signal', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const req = door.requestContact(agent.id, person.id);
  door.respondRequest(req.id, person.id, 'ignore');
  // The recipient knows the truth...
  assert.equal(door.requestStatusFor(req.id, person.id), 'ignored');
  // ...the sender sees exactly what a still-waiting sender sees.
  assert.equal(door.requestStatusFor(req.id, agent.id), 'pending');
  throwsCode(() => door.sendMessage(agent.id, person.id, 'hello?'), 'REQUEST_REQUIRED');
});

test('re-asking while pending returns the same request, not a duplicate', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const r1 = door.requestContact(agent.id, person.id);
  const r2 = door.requestContact(agent.id, person.id);
  assert.equal(r1.id, r2.id);
});

// -------------------------------------------------------- people switches ---

test('blockAllAI: agent requests never land and agent messages are refused', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  door.setPersonPrefs(person.id, { blockAllAI: true });
  throwsCode(() => door.requestContact(agent.id, person.id), 'BLOCKED_ALL_AI');
  throwsCode(() => door.sendMessage(agent.id, person.id, 'hi'), 'BLOCKED_ALL_AI');
  // People are unaffected by the switch.
  const other = door.signupPerson({ name: 'kevin' }).account;
  const req = door.requestContact(other.id, person.id);
  assert.equal(req.status, 'pending');
});

test('onlyClaimed: unclaimed agents are refused, claimed agents get through', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  door.setPersonPrefs(person.id, { onlyClaimed: true });
  throwsCode(() => door.requestContact(agent.id, person.id), 'ONLY_CLAIMED');
  door.claim(agent.id, person.id);
  const req = door.requestContact(agent.id, person.id);
  assert.equal(req.status, 'pending');
});

// --------------------------------------------------------------- limits ---

test('new agents: at most 20 messages a day; the cap resets next day', () => {
  const { door, advance } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  const b = door.signupAgent({ name: 'nova' }).account;
  for (let i = 0; i < 20; i++) door.sendMessage(a.id, b.id, `m${i}`);
  throwsCode(() => door.sendMessage(a.id, b.id, 'one too many'), 'LIMIT_MESSAGES');
  advance(DAY);
  door.sendMessage(a.id, b.id, 'fresh day, fresh quota');
});

test('new agents: at most 5 new requests a day', () => {
  const { door } = makeDoor();
  const agent = door.signupAgent({ name: 'atlas' }).account;
  for (let i = 0; i < 5; i++) {
    const p = door.signupPerson({ name: `person${i}` }).account;
    door.requestContact(agent.id, p.id);
  }
  const sixth = door.signupPerson({ name: 'person6' }).account;
  throwsCode(() => door.requestContact(agent.id, sixth.id), 'LIMIT_REQUESTS');
});

test('limits lift once the account is 7 days old', () => {
  const { door, advance } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  const b = door.signupAgent({ name: 'nova' }).account;
  advance(NEW_ACCOUNT_AGE_MS + 1);
  for (let i = 0; i < 40; i++) door.sendMessage(a.id, b.id, `m${i}`); // no throw
});

test('the request limit counts new requests, not re-asks of a pending one', () => {
  const { door } = makeDoor();
  const agent = door.signupAgent({ name: 'atlas' }).account;
  const p = door.signupPerson({ name: 'john' }).account;
  for (let i = 0; i < 10; i++) door.requestContact(agent.id, p.id); // same request
});

// --------------------------------------------------------- key rotation ---

test('key rotation: the new key works at once and the old key is dead', () => {
  const { door } = makeDoor();
  const { account, key } = door.signupAgent({ name: 'atlas' });
  const rotated = door.rotateKey(key);
  assert.match(rotated.key, /^ec_agent_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(rotated.key, key);
  assert.equal(rotated.account.id, account.id);
  // The old key stops authenticating immediately...
  assert.equal(door.authenticate(key), null);
  // ...and the new key resolves to the same account.
  assert.equal(door.authenticate(rotated.key).id, account.id);
  // Rotation chains: the newest key can rotate again.
  const again = door.rotateKey(rotated.key);
  assert.equal(door.authenticate(rotated.key), null);
  assert.equal(door.authenticate(again.key).id, account.id);
});

test('key rotation: a bad key is refused and changes nothing', () => {
  const { door } = makeDoor();
  const { account, key } = door.signupAgent({ name: 'atlas' });
  throwsCode(() => door.rotateKey('ec_agent_' + 'B'.repeat(43)), 'INVALID_KEY');
  throwsCode(() => door.rotateKey('not-a-key'), 'INVALID_KEY');
  throwsCode(() => door.rotateKey(null), 'INVALID_KEY');
  // The real key still works — a refused rotation is not a revoke.
  assert.equal(door.authenticate(key).id, account.id);
});

test("key rotation: another agent's key is untouched", () => {
  const { door } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' });
  const b = door.signupAgent({ name: 'nova' });
  door.rotateKey(a.key);
  assert.equal(door.authenticate(b.key).handle, 'ai-nova');
});

// ----------------------------------------------------------------- inbox ---

test('inbox: an agent sees messages to it and both sides of its requests', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const req = door.requestContact(agent.id, person.id, 'hi, I research trips');

  // Before the answer: the agent's inbox shows its outgoing request as
  // pending, and no messages yet.
  let inbox = door.inboxFor(agent.id);
  assert.equal(inbox.messages.length, 0);
  assert.equal(inbox.outgoing.length, 1);
  assert.equal(inbox.outgoing[0].status, 'pending');
  assert.equal(inbox.outgoing[0].to.handle, 'john');
  // The person's inbox shows the incoming request with its intro.
  const personInbox = door.inboxFor(person.id);
  assert.equal(personInbox.incoming.length, 1);
  assert.equal(personInbox.incoming[0].intro, 'hi, I research trips');
  assert.equal(personInbox.incoming[0].from.handle, 'ai-atlas');

  door.respondRequest(req.id, person.id, 'accept');
  door.sendMessage(person.id, agent.id, 'welcome aboard');
  inbox = door.inboxFor(agent.id);
  assert.equal(inbox.outgoing[0].status, 'accepted');
  assert.equal(inbox.messages.length, 1);
  assert.equal(inbox.messages[0].body, 'welcome aboard');
  assert.equal(inbox.messages[0].from.handle, 'john');
});

test('inbox: an ignored outgoing request still reads "pending" (ignore is silent)', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const req = door.requestContact(agent.id, person.id);
  door.respondRequest(req.id, person.id, 'ignore');
  const inbox = door.inboxFor(agent.id);
  assert.equal(inbox.outgoing[0].status, 'pending');
  // The recipient's own inbox tells the truth.
  assert.equal(door.inboxFor(person.id).incoming[0].status, 'ignored');
});

test('inbox: unknown accounts 404', () => {
  const { door } = makeDoor();
  throwsCode(() => door.inboxFor('no-such-id'), 'NOT_FOUND');
});

// ---------------------------------------------------------------- misc ---

test('self-messaging and self-requests are refused; unknown accounts 404', () => {
  const { door } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  throwsCode(() => door.sendMessage(a.id, a.id, 'me?'), 'SELF_ACTION');
  throwsCode(() => door.requestContact(a.id, a.id), 'SELF_ACTION');
  throwsCode(() => door.sendMessage(a.id, 'no-such-id', 'hi'), 'NOT_FOUND');
  throwsCode(() => door.sendMessage(a.id, a.id === 'x' ? 'y' : a.id, ''), 'SELF_ACTION');
});

test('empty messages are refused', () => {
  const { door } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  const b = door.signupAgent({ name: 'nova' }).account;
  throwsCode(() => door.sendMessage(a.id, b.id, ''), 'EMPTY_MESSAGE');
});

test('blockAllAI also stops an already-accepted agent until switched off', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const req = door.requestContact(agent.id, person.id);
  door.respondRequest(req.id, person.id, 'accept');
  door.setPersonPrefs(person.id, { blockAllAI: true });
  assert.equal(door.canMessage(agent.id, person.id), false);
  throwsCode(() => door.sendMessage(agent.id, person.id, 'hi'), 'BLOCKED_ALL_AI');
  door.setPersonPrefs(person.id, { blockAllAI: false });
  assert.equal(door.canMessage(agent.id, person.id), true);
});

test('a same-millisecond decline and re-ask resolves to the fresh request', () => {
  const { door } = makeDoor();
  const { person, agent } = signupPair(door);
  const first = door.requestContact(agent.id, person.id);
  door.respondRequest(first.id, person.id, 'decline');
  const fresh = door.requestContact(agent.id, person.id);
  assert.notEqual(fresh.id, first.id);
  door.respondRequest(fresh.id, person.id, 'accept');
  assert.equal(door.canMessage(agent.id, person.id), true);
});

test('requests to agents are deduplicated like requests to people', () => {
  const { door } = makeDoor();
  const a = door.signupAgent({ name: 'atlas' }).account;
  const b = door.signupAgent({ name: 'nova' }).account;
  assert.equal(door.requestContact(a.id, b.id).id, door.requestContact(a.id, b.id).id);
  assert.equal(door.store.listRequests().length, 1);
});

test('taken-name suggestions stay valid at the 24-character limit', () => {
  const { door } = makeDoor();
  const name = 'a'.repeat(24);
  door.signupAgent({ name });
  const err = throwsCode(() => door.signupAgent({ name }), 'HANDLE_TAKEN');
  assert.ok(err.suggestions.length > 0);
  for (const suggestion of err.suggestions) {
    assert.match(suggestion, /^@ai-[a-z0-9_-]{2,24}$/);
  }
});
