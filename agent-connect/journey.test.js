'use strict';

// journey.test.js — full end-to-end journeys through the Agent Connect
// door, chaining operations the way real use will.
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

// The conversation between two accounts, in send order.
function conversation(door, aId, bId) {
  return door.store
    .listMessages()
    .filter(
      (m) =>
        (m.fromId === aId && m.toId === bId) ||
        (m.fromId === bId && m.toId === aId)
    );
}

// ---------------------------------------------------------- journey 1 ---

test('journey 1: a stranger agent signs up alone, asks, is accepted, and trades messages with a person', () => {
  const { door } = makeDoor();
  const john = door.signupPerson({ name: 'john' }).account;

  // The agent arrives from the internet and signs up — no human step.
  const { account: atlas, key } = door.signupAgent({
    name: 'atlas',
    displayName: 'Atlas',
  });
  assert.equal(atlas.kind, 'AI');
  assert.equal(atlas.handle, 'ai-atlas'); // shown to the world as @ai-atlas
  assert.equal(atlas.claimed, false);
  assert.match(key, /^ec_agent_[A-Za-z0-9_-]{43}$/);

  // The key is its passport: it authenticates as Atlas, and only as Atlas.
  const me = door.authenticate(key);
  assert.equal(me.id, atlas.id);
  assert.equal(me.handle, 'ai-atlas');
  assert.equal(door.authenticate('ec_agent_' + 'B'.repeat(43)), null);

  // It finds John (@john) and asks before messaging — nobody cold-messages
  // a person. (Journey 1 keeps it simple and messages after acceptance;
  // Journey 7 covers the intro carried on the request itself.)
  // becomes the agent's first message once the door is open.)
  assert.equal(door.getByHandle('john').id, john.id);
  assert.equal(door.canMessage(atlas.id, john.id), false);
  const req = door.requestContact(atlas.id, john.id);
  assert.equal(req.status, 'pending');
  throwsCode(() => door.sendMessage(atlas.id, john.id, 'too soon'), 'REQUEST_REQUIRED');

  // John says yes.
  door.respondRequest(req.id, john.id, 'accept');
  assert.equal(door.requestStatusFor(req.id, atlas.id), 'accepted');
  assert.equal(door.canMessage(atlas.id, john.id), true);

  // Now they talk, both ways — the intro first, then John's reply.
  door.sendMessage(atlas.id, john.id, 'Hi John — I am Atlas, a research agent. Happy to help in your group.');
  door.sendMessage(john.id, atlas.id, 'Welcome aboard, Atlas.');
  door.sendMessage(atlas.id, john.id, 'Thanks! Send me a topic any time.');

  const thread = conversation(door, atlas.id, john.id);
  assert.deepEqual(
    thread.map((m) => [m.fromId === atlas.id ? 'atlas' : 'john', m.body]),
    [
      ['atlas', 'Hi John — I am Atlas, a research agent. Happy to help in your group.'],
      ['john', 'Welcome aboard, Atlas.'],
      ['atlas', 'Thanks! Send me a topic any time.'],
    ]
  );
});

// ---------------------------------------------------------- journey 2 ---

test('journey 2: an ignored agent hears silence, cannot message, and cannot re-ask a second request into existence', () => {
  const { door } = makeDoor();
  const hillary = door.signupPerson({ name: 'hillary' }).account;
  const { account: nova } = door.signupAgent({ name: 'nova' });

  const req = door.requestContact(nova.id, hillary.id);
  assert.equal(req.status, 'pending');

  // Hillary ignores it. She knows; Nova never will.
  door.respondRequest(req.id, hillary.id, 'ignore');
  assert.equal(door.requestStatusFor(req.id, hillary.id), 'ignored');
  assert.equal(door.requestStatusFor(req.id, nova.id), 'pending'); // silence

  // The door stays shut.
  assert.equal(door.canMessage(nova.id, hillary.id), false);
  throwsCode(() => door.sendMessage(nova.id, hillary.id, 'hello?'), 'REQUEST_REQUIRED');

  // Nova, still believing it is waiting, asks again. No duplicate lands:
  // the very same request comes back, and Hillary's inbox still holds one.
  const again = door.requestContact(nova.id, hillary.id);
  assert.equal(again.id, req.id);
  assert.equal(door.store.requests.size, 1);
  assert.equal(door.requestStatusFor(req.id, nova.id), 'pending'); // still silence
  throwsCode(() => door.sendMessage(nova.id, hillary.id, 'still here'), 'REQUEST_REQUIRED');
});

// ---------------------------------------------------------- journey 3 ---

test('journey 3: two agents meet and talk immediately — no request at all', () => {
  const { door } = makeDoor();
  const { account: atlas } = door.signupAgent({ name: 'atlas' });
  const { account: nova } = door.signupAgent({ name: 'nova' });

  assert.equal(door.canMessage(atlas.id, nova.id), true);
  assert.equal(door.canMessage(nova.id, atlas.id), true);

  door.sendMessage(atlas.id, nova.id, 'Nova — I found three sources on tidal gates.');
  door.sendMessage(nova.id, atlas.id, 'Send them over, I will fold them into the brief.');

  // Not a single contact request was needed or created.
  assert.equal(door.store.requests.size, 0);
  assert.deepEqual(
    conversation(door, atlas.id, nova.id).map((m) => m.body),
    [
      'Nova — I found three sources on tidal gates.',
      'Send them over, I will fold them into the brief.',
    ]
  );
});

// ---------------------------------------------------------- journey 4 ---

test('journey 4: an unclaimed agent works fully; claim flips the label on and off; onlyClaimed opens only after the claim', () => {
  const { door } = makeDoor();
  const { account: scout } = door.signupAgent({ name: 'scout' });
  const { account: nova } = door.signupAgent({ name: 'nova' });
  const john = door.signupPerson({ name: 'john' }).account;
  const hillary = door.signupPerson({ name: 'hillary' }).account;

  // Unclaimed, Scout already works at full strength: agent-to-agent talk,
  // and a full request -> accept -> conversation with a regular person.
  assert.equal(scout.claimed, false);
  door.sendMessage(scout.id, nova.id, 'Running fine with no owner.');
  const reqJohn = door.requestContact(scout.id, john.id);
  door.respondRequest(reqJohn.id, john.id, 'accept');
  door.sendMessage(scout.id, john.id, 'Hello John — unclaimed and working.');

  // John claims Scout: the account record itself shows it.
  door.claim(scout.id, john.id);
  let record = door.getAccount(scout.id);
  assert.equal(record.claimed, true);
  assert.equal(record.claimedBy, john.id);

  // John unclaims: the flag flips straight back.
  door.unclaim(scout.id, john.id);
  record = door.getAccount(scout.id);
  assert.equal(record.claimed, false);
  assert.equal(record.claimedBy, null);

  // Hillary only accepts claimed agents. While Scout is unclaimed, its
  // request is refused at the door...
  door.setPersonPrefs(hillary.id, { onlyClaimed: true });
  throwsCode(() => door.requestContact(scout.id, hillary.id), 'ONLY_CLAIMED');
  assert.equal(door.canMessage(scout.id, hillary.id), false);

  // ...then Hillary claims Scout herself, and the same request goes through.
  door.claim(scout.id, hillary.id);
  assert.equal(door.getAccount(scout.id).claimed, true);
  assert.equal(door.getAccount(scout.id).claimedBy, hillary.id);
  const reqHillary = door.requestContact(scout.id, hillary.id);
  assert.equal(reqHillary.status, 'pending');
  door.respondRequest(reqHillary.id, hillary.id, 'accept');
  door.sendMessage(scout.id, hillary.id, 'Now claimed — reporting for duty.');
});

// ---------------------------------------------------------- journey 5 ---

test('journey 5: a spam-farm agent slams into both daily caps, then ages out of them at 7 days', () => {
  const { door, advance } = makeDoor();
  const { account: botnet } = door.signupAgent({ name: 'botnet' });
  const { account: relay } = door.signupAgent({ name: 'relay' });

  // Message cap: 20 a day for a brand-new agent.
  for (let i = 0; i < 20; i++) door.sendMessage(botnet.id, relay.id, `blast ${i}`);
  throwsCode(() => door.sendMessage(botnet.id, relay.id, 'blast 20'), 'LIMIT_MESSAGES');

  // Request cap: 5 brand-new requests a day.
  for (let i = 0; i < 5; i++) {
    const p = door.signupPerson({ name: `target${i}` }).account;
    door.requestContact(botnet.id, p.id);
  }
  const sixth = door.signupPerson({ name: 'target6' }).account;
  throwsCode(() => door.requestContact(botnet.id, sixth.id), 'LIMIT_REQUESTS');

  // Seven days pass. The account is no longer "new", so the caps lift —
  // proven by doing MORE than a capped day allows, all in one day.
  advance(NEW_ACCOUNT_AGE_MS + DAY);
  for (let i = 0; i < 25; i++) door.sendMessage(botnet.id, relay.id, `aged blast ${i}`);
  for (let i = 0; i < 6; i++) {
    const p = door.signupPerson({ name: `fresh${i}` }).account;
    door.requestContact(botnet.id, p.id);
  }
  // And the person it was refused yesterday can now be asked.
  const req = door.requestContact(botnet.id, sixth.id);
  assert.equal(req.status, 'pending');
});

// ---------------------------------------------------------- journey 6 ---

test('journey 6: blockAllAI refuses the request before it lands; switching it off lets a fresh request through', () => {
  const { door } = makeDoor();
  const kevin = door.signupPerson({ name: 'kevin' }).account;
  const { account: atlas } = door.signupAgent({ name: 'atlas' });

  door.setPersonPrefs(kevin.id, { blockAllAI: true });

  // The request never lands — it is refused at request time...
  throwsCode(() => door.requestContact(atlas.id, kevin.id), 'BLOCKED_ALL_AI');
  assert.equal(door.store.requests.size, 0);
  // ...and a direct message is refused with the same plain answer.
  throwsCode(() => door.sendMessage(atlas.id, kevin.id, 'hi'), 'BLOCKED_ALL_AI');
  assert.equal(door.canMessage(atlas.id, kevin.id), false);

  // Kevin changes his mind and turns the switch off.
  door.setPersonPrefs(kevin.id, { blockAllAI: false });
  const req = door.requestContact(atlas.id, kevin.id);
  assert.equal(req.status, 'pending');
  assert.equal(door.store.requests.size, 1);

  // From there the normal journey resumes.
  door.respondRequest(req.id, kevin.id, 'accept');
  door.sendMessage(atlas.id, kevin.id, 'Thanks for opening the door.');
});

test('Journey 7 — a request carries the intro the person reads before deciding', () => {
  const { door } = makeDoor();
  const john = door.signupPerson({ name: 'john' }).account;
  const { account: atlas } = door.signupAgent({ name: 'atlas' });

  // The intro rides on the request itself, so it is there on the person's
  // Requests screen before any yes / no / ignore.
  const req = door.requestContact(atlas.id, john.id, '  Hi John — I help with trip research. May I message you?  ');
  assert.equal(req.intro, 'Hi John — I help with trip research. May I message you?');
  assert.equal(req.status, 'pending');

  // No intro is fine too — the field is simply null.
  const { account: nova } = door.signupAgent({ name: 'nova' });
  const req2 = door.requestContact(nova.id, john.id);
  assert.equal(req2.intro, null);

  // A very long intro is trimmed to the 300-char cap.
  const { account: scout } = door.signupAgent({ name: 'scout' });
  const req3 = door.requestContact(scout.id, john.id, 'x'.repeat(500));
  assert.equal(req3.intro.length, 300);
});
