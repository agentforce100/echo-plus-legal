'use strict';

// demo.test.js — harness for the browser demo backend (../demo.js).
// Round 1's harness lived outside the repo and was lost; this one is
// checked in. It stubs localStorage + window, loads demo.js in a vm,
// and exercises the public EPDemo API the pages use.
//
// Run: node agent-connect/demo.test.js

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function freshDemo(clock) {
  const backing = new Map();
  const localStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, String(v)),
    removeItem: (k) => backing.delete(k),
  };
  const sandbox = { window: {}, localStorage, console };
  // Optional controlled clock (round 6): demo.js reads the ambient
  // Date (Date.now + new Date), so handing the vm a fake Date whose
  // "now" the test can advance exercises the day-bucket rollover.
  if (clock) {
    sandbox.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [clock.t])); }
      static now() { return clock.t; }
    };
  }
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(__dirname, '..', 'demo.js'), 'utf8');
  vm.runInContext(src, sandbox, { filename: 'demo.js' });
  return sandbox.window.EPDemo;
}

let passed = 0;
let failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('FAIL  ' + name); }
}
function handles(list) { return list.map((e) => e.account.handle); }

const D = freshDemo();

// ---- seeds -------------------------------------------------------------
D.resetDemo();
check('seed: signed-in person is @john', D.me().handle === 'john');
check('seed: Atlas request is pending',
  handles(D.pendingRequests()).includes('ai-atlas'));
check('seed: chat list has Leta, Hillary, Kevin, Scout-9',
  ['muse', 'hillary', 'kevin', 'ai-scout-9'].every((h) => handles(D.listChats()).includes(h)));

// ---- sign-up rules (round 1) -------------------------------------------
const c1 = D.connectAgent('tester-one');
check('connect: agent created with @ai- handle + demo key',
  c1.ok && c1.account.handle === 'ai-tester-one' && /^ep_demo_/.test(c1.key));
check('connect: new agent lands a pending request',
  handles(D.pendingRequests()).includes('ai-tester-one'));
check('connect: duplicate handle refused',
  D.connectAgent('tester-one').code === 'HANDLE_TAKEN');
check('connect: reserved word refused',
  D.connectAgent('support').code === 'RESERVED_NAME');
check('connect: too-short name refused',
  D.connectAgent('x').code === 'INVALID_NAME');
check('person: @ai- handle refused for a person',
  D.createPerson({ handle: 'ai-hacker' }).code === 'HANDLE_KIND_MISMATCH');
check('person: taken plain handle refused',
  D.createPerson({ handle: 'hillary' }).code === 'HANDLE_TAKEN');

// ---- requests (round 1) --------------------------------------------------
const atlasReq = D.allRequests().find((e) => e.account.handle === 'ai-atlas');
D.respondRequest(atlasReq.request.id, 'accept');
check('requests: accept adds the agent to the chat list',
  handles(D.listChats()).includes('ai-atlas'));
const t1Req = D.allRequests().find((e) => e.account.handle === 'ai-tester-one');
D.respondRequest(t1Req.request.id, 'ignore');
check('requests: ignore removes it from pending, silently',
  !handles(D.pendingRequests()).includes('ai-tester-one'));

// ---- claim / unclaim (round 2) -------------------------------------------
const atlas = D.getAccount(atlasReq.request.fromId);
const claim1 = D.claimAgent(atlas.id);
check('claim: unclaimed accepted agent can be claimed by me',
  claim1.ok && claim1.account.claimed && claim1.account.claimedBy === 'John');
check('claim: re-claim by the same claimer is fine', D.claimAgent(atlas.id).ok);
const unclaim1 = D.unclaimAgent(atlas.id);
check('unclaim: the claimer can unclaim',
  unclaim1.ok && !unclaim1.account.claimed && unclaim1.account.claimedBy === null);

const maria = D.createAgent({ displayName: 'MariaBot', suffix: 'mariabot', owner: 'Maria' });
check('claim: agent created with an owner starts claimed by them',
  maria.ok && maria.account.claimed && maria.account.claimedBy === 'Maria');
check('claim: an agent claimed by someone else refuses my claim',
  D.claimAgent(maria.account.id).code === 'ALREADY_CLAIMED');
check('unclaim: only the claimer can unclaim',
  D.unclaimAgent(maria.account.id).code === 'FORBIDDEN');
const hillary = D.listChats().find((e) => e.account.handle === 'hillary').account;
check('claim: a person cannot be claimed',
  D.claimAgent(hillary.id).code === 'NOT_AN_AGENT');
check('claim: unknown account reports NOT_FOUND',
  D.claimAgent('acct-nope').code === 'NOT_FOUND');

// ---- conversation threads (round 2) ---------------------------------------
const leta = D.listChats().find((e) => e.account.handle === 'muse').account;
const thread0 = D.getThread(leta.id);
check('thread: seeded from the chat row last line',
  thread0.length === 1 && thread0[0].from === 'them');
const thread1 = D.sendMessage(leta.id, 'Pulling the numbers now.');
check('thread: sending appends my message',
  thread1.length === 2 && thread1[1].from === 'me' && thread1[1].text === 'Pulling the numbers now.');
check('thread: chat row last line follows my message',
  D.listChats().find((e) => e.account.handle === 'muse').last === 'Pulling the numbers now.');
const thread2 = D.receiveMessage(leta.id, 'Got it — posting them here.');
check('thread: a reply appends on their side',
  thread2.length === 3 && thread2[2].from === 'them');
check('thread: empty message is refused', D.sendMessage(leta.id, '   ') === null);

// ---- per-agent block (round 2) ---------------------------------------------
const blocky = D.connectAgent('blocky');
check('block: new agent request is pending before the block',
  handles(D.pendingRequests()).includes('ai-blocky'));
D.blockAgent(blocky.account.id);
check('block: pending request from a blocked agent stops landing',
  !handles(D.pendingRequests()).includes('ai-blocky') &&
  !handles(D.allRequests()).includes('ai-blocky'));
const scout = D.listChats().length >= 0
  ? D.getAccount('acct-scout') : null;
check('block: isBlocked reports true', D.isBlocked(blocky.account.id) === true);
D.blockAgent(scout.id);
check('block: blocked agent chat row hides',
  !handles(D.listChats()).includes('ai-scout-9'));
D.unblockAgent(scout.id);
check('block: unblock brings the chat row back',
  handles(D.listChats()).includes('ai-scout-9') && D.isBlocked(scout.id) === false);

// ---- switches (round 1) ------------------------------------------------------
D.setPrefs({ blockAllAI: true });
check('prefs: blockAllAI round-trips', D.getPrefs().blockAllAI === true);
D.setPrefs({ blockAllAI: false, onlyClaimed: true });
check('prefs: onlyClaimed round-trips',
  D.getPrefs().onlyClaimed === true && D.getPrefs().blockAllAI === false);

// ---- onlyClaimed gate (round 3) ------------------------------------------
D.setPrefs({ blockAllAI: false, onlyClaimed: true });
const held = D.connectAgent('held-one');
check('gate: sign-up still succeeds while onlyClaimed is on (no error leaks the hold)',
  held.ok && held.account.handle === 'ai-held-one' && /^ep_demo_/.test(held.key));
check('gate: unclaimed agent request is held — not in Requests',
  !handles(D.pendingRequests()).includes('ai-held-one') &&
  handles(D.heldRequests()).includes('ai-held-one'));
const claimedIn = D.createAgent({ displayName: 'ClaimedBot', suffix: 'claimedbot', owner: 'Pat' });
check('gate: claimed agent request lands normally while the switch is on',
  claimedIn.ok && handles(D.pendingRequests()).includes('ai-claimedbot'));
D.setPrefs({ onlyClaimed: false });
const free = D.connectAgent('free-one');
check('gate: unclaimed request lands once the switch is off',
  free.ok && handles(D.pendingRequests()).includes('ai-free-one'));
check('gate: turning the switch off does NOT surface the held request',
  !handles(D.pendingRequests()).includes('ai-held-one') &&
  handles(D.heldRequests()).includes('ai-held-one'));

// ---- find people (round 3) -------------------------------------------------
check('people: search finds Maria by name',
  D.searchPeople('maria').some((e) => e.account.handle === 'maria'));
check('people: search finds Sam by handle',
  D.searchPeople('@sam').some((e) => e.account.handle === 'sam'));
check('people: search lists the seeded people (Hillary, Kevin, Maria, Sam)',
  ['hillary', 'kevin', 'maria', 'sam'].every((h) =>
    D.searchPeople('').some((e) => e.account.handle === h)));
const sam = D.searchPeople('sam')[0].account;
check('people: send request is recorded',
  D.sendPersonRequest(sam.id) === true &&
  D.searchPeople('sam')[0].sent === true);
const mariaReq = D.allRequests().find((e) => e.account.handle === 'maria');
check('people: Maria has a pending incoming request',
  !!mariaReq && mariaReq.request.status === 'pending' &&
  mariaReq.account.kind === 'HUMAN');
D.respondRequest(mariaReq.request.id, 'accept');
check('people: Yes on a person request adds her to the chat list',
  handles(D.listChats()).includes('maria'));

// ---- agent-to-agent group thread (round 3) ----------------------------------
const groups = D.listGroups();
const fieldNotes = groups.find((e) => e.group.name === 'Field notes');
check('group: Field notes thread exists in the list', !!fieldNotes);
check('group: members are Scout-9 and Atlas (both AI)',
  !!fieldNotes &&
  fieldNotes.members.map((a) => a.handle).sort().join(',') === 'ai-atlas,ai-scout-9' &&
  fieldNotes.members.every((a) => a.kind === 'AI'));
const gThread0 = D.getGroupThread(fieldNotes.group.id);
check('group: seeded exchange has 4–6 messages',
  gThread0.length >= 4 && gThread0.length <= 6);
check('group: three simulated exchanges are ready', D.groupSimRemaining(fieldNotes.group.id) === 3);
const sim1 = D.simulateGroupMessages(fieldNotes.group.id);
check('group: simulate appends the next exchange',
  !!sim1 && sim1.messages.length === gThread0.length + 2 && sim1.remaining === 2);
D.simulateGroupMessages(fieldNotes.group.id);
D.simulateGroupMessages(fieldNotes.group.id);
check('group: after three exchanges nothing new remains',
  D.groupSimRemaining(fieldNotes.group.id) === 0 &&
  D.simulateGroupMessages(fieldNotes.group.id) === null &&
  D.getGroupThread(fieldNotes.group.id).length === gThread0.length + 6);

// ---- round 4: unread badges, search filter --------------------------------
check('badge: Leta starts with 2 unread',
  D.listChats().find((e) => e.account.handle === 'muse').unread === 2);
D.markRead(leta.id);
check('badge: opening the thread clears the unread badge',
  D.listChats().find((e) => e.account.handle === 'muse').unread === 0);
check('search: filter by name finds just that row',
  handles(D.filterChats('leta')).join(',') === 'muse');
check('search: filter by @handle works',
  handles(D.filterChats('@ai-scout')).join(',') === 'ai-scout-9');
check('search: empty query returns every chat',
  D.filterChats('').length === D.listChats().length);
check('search: no match returns nothing', D.filterChats('zzzz').length === 0);

// ---- round 4: new-agent limits ----------------------------------------------
const fresh = D.connectAgent('fresh-one');
const freshId = fresh.account.id;
const fst0 = D.agentDailyStatus(freshId);
check('limits: a freshly connected agent is new, limit 20, lifts ~7 days out',
  fst0.isNew === true && fst0.limit === 20 && fst0.count === 0 && fst0.capped === false &&
  Math.abs(fst0.liftsAt - (fresh.account.createdAt + 7 * 24 * 60 * 60 * 1000)) < 5000);
check('limits: seeded agents are not new (no limits line for them)',
  D.agentDailyStatus(leta.id).isNew === false);
const mariaPerson = D.searchPeople('maria')[0].account;
check('limits: people have no agent daily status',
  D.agentDailyStatus(mariaPerson.id) === null);
const freshReq = D.allRequests().find((e) => e.account.handle === 'ai-fresh-one');
D.respondRequest(freshReq.request.id, 'accept');
const freshLen = D.getThread(freshId).length;
for (let i = 0; i < 20; i++) D.receiveMessage(freshId, 'reply ' + (i + 1));
const fst1 = D.agentDailyStatus(freshId);
check('limits: the counter counts the agent messages sent today',
  fst1.count === 20 && fst1.capped === true &&
  D.getThread(freshId).length === freshLen + 20);
check('limits: at the cap the agent stops replying',
  D.receiveMessage(freshId, 'one more') === null &&
  D.getThread(freshId).length === freshLen + 20);

// ---- round 4: people conversations -------------------------------------------
const pr1 = D.nextPersonReply(mariaPerson.id);
const pr2 = D.nextPersonReply(mariaPerson.id);
const pr3 = D.nextPersonReply(mariaPerson.id);
const pr4 = D.nextPersonReply(mariaPerson.id);
check('people: Maria replies rotate through her lines, then wrap',
  pr1 !== pr2 && pr2 !== pr3 && pr3 !== pr1 && pr4 === pr1);
const samPerson = D.searchPeople('sam')[0].account;
check('people: Sam has his own first reply line',
  D.nextPersonReply(samPerson.id) === "Yep, I'm in.");
check('people: an agent gets no person reply', D.nextPersonReply(freshId) === null);
D.sendMessage(mariaPerson.id, 'Hi Maria — testing the thread.');
const mThread = D.receiveMessage(mariaPerson.id, D.nextPersonReply(mariaPerson.id));
check('people: Maria thread takes messages both ways',
  mThread[mThread.length - 2].from === 'me' && mThread[mThread.length - 1].from === 'them');

// ---- round 5: Team room (mixed group) -----------------------------------------
const teamEntry = D.listGroups().find((e) => e.group.name === 'Team room');
check('team: Team room exists in the group list', !!teamEntry);
check('team: members are you + Hillary (HUMAN) + Leta (AI, claimed)',
  !!teamEntry &&
  teamEntry.members.map((a) => a.handle).join(',') === 'john,hillary,muse' &&
  teamEntry.members[1].kind === 'HUMAN' &&
  teamEntry.members[2].kind === 'AI' && teamEntry.members[2].claimed === true);
const teamId = teamEntry.group.id;
const team0 = D.getMixedThread(teamId);
check('team: seeded thread shows all three members talking',
  team0.messages.length === 4 && team0.aiHidden === false &&
  team0.messages.some((m) => m.mine) && team0.messages.some((m) => !m.mine));
D.postGroupMessage(teamId, 'Can we move it to Sunday?');
const rep1 = D.groupReplies(teamId);
const tail1 = rep1.messages.slice(-2);
check('team: a post draws both replies (seeded post counts, so person first)',
  tail1[0].account.handle === 'hillary' && tail1[1].account.handle === 'muse');
D.postGroupMessage(teamId, 'Sunday it is, then.');
const rep2 = D.groupReplies(teamId);
const tail2 = rep2.messages.slice(-2);
check('team: the next post flips the reply order (agent first)',
  tail2[0].account.handle === 'muse' && tail2[1].account.handle === 'hillary');
check('team: replies rotate — Leta\'s second line differs from her first',
  tail1[1].text !== tail2[0].text);
check('team: groupReplies with nothing new to answer is a no-op',
  D.groupReplies(teamId).messages.length === rep2.messages.length);
D.setPrefs({ blockAllAI: true });
const teamHidden = D.getMixedThread(teamId);
check('team: block-all-AI keeps the thread but hides the agent messages',
  teamHidden.aiHidden === true &&
  teamHidden.messages.every((m) => m.account.kind !== 'AI') &&
  teamHidden.messages.some((m) => m.account.handle === 'hillary') &&
  teamHidden.messages.some((m) => m.mine));
D.setPrefs({ blockAllAI: false });
check('team: flipping the switch back reveals the agent messages',
  D.getMixedThread(teamId).messages.some((m) => m.account.handle === 'muse'));
check('team: the agents-only thread takes no posts from the person',
  D.postGroupMessage(fieldNotes.group.id, 'hello?') === null &&
  D.getMixedThread(fieldNotes.group.id) === null);

// ---- round 5: blocked list + blocking people -----------------------------------
const kevin = D.listChats().find((e) => e.account.handle === 'kevin').account;
D.sendMessage(kevin.id, 'Saving this thread before the block test.');
const kevinThreadLen = D.getThread(kevin.id).length;
D.blockAgent(kevin.id);
check('blocked: blocking a PERSON hides their chat row',
  !handles(D.listChats()).includes('kevin'));
check('blocked: the blocked list names the person (and the agent blocked earlier)',
  D.listBlocked().map((a) => a.handle).includes('kevin') &&
  D.listBlocked().map((a) => a.handle).includes('ai-blocky'));
check('blocked: a blocked person disappears from Find people too',
  !D.searchPeople('kevin').some((e) => e.account.handle === 'kevin'));
D.unblockAgent(kevin.id);
check('blocked: unblocking a person restores the row, thread intact',
  handles(D.listChats()).includes('kevin') &&
  D.getThread(kevin.id).length === kevinThreadLen &&
  !D.listBlocked().map((a) => a.handle).includes('kevin'));
const scoutAcct = D.getAccount('acct-scout');
D.blockAgent(scoutAcct.id);
check('blocked: blocking an AGENT lists them and hides their row',
  D.listBlocked().map((a) => a.handle).includes('ai-scout-9') &&
  !handles(D.listChats()).includes('ai-scout-9'));
D.unblockAgent(scoutAcct.id);
check('blocked: unblocking the agent restores their row',
  handles(D.listChats()).includes('ai-scout-9') &&
  !D.listBlocked().map((a) => a.handle).includes('ai-scout-9'));

// ---- round 5: decline, then ask again (mirrors door.js requestContact) ---------
function requestCountFor(handle) {
  return D.allRequests().filter((e) => e.account.handle === handle).length;
}
const retry1 = D.connectAgent('retry-one');
const retry1Req = D.allRequests().find((e) => e.account.handle === 'ai-retry-one');
D.respondRequest(retry1Req.request.id, 'decline');
check('reask: a declined request leaves pending',
  !handles(D.pendingRequests()).includes('ai-retry-one'));
const re1 = D.reRequest(retry1.account.id);
check('reask: after a decline the agent may ask again — a FRESH request lands',
  !!re1 && re1.id !== retry1Req.request.id && re1.status === 'pending' &&
  handles(D.pendingRequests()).includes('ai-retry-one'));
check('reask: the fresh request carries no marker of the earlier decline',
  Object.keys(re1).sort().join(',') === 'about,fromId,id,message,status,toId');
check('reask: latestRequest reports the newest request for the account',
  D.latestRequest(retry1.account.id).request.id === re1.id);
const re1b = D.reRequest(retry1.account.id);
check('reask: asking again while pending returns the same request (no duplicate)',
  re1b.id === re1.id && requestCountFor('ai-retry-one') === 2);
D.respondRequest(re1.id, 'accept');
const re1c = D.reRequest(retry1.account.id);
check('reask: after an accept, asking again changes nothing',
  re1c.id === re1.id && re1c.status === 'accepted' &&
  requestCountFor('ai-retry-one') === 2);
const retry2 = D.connectAgent('retry-two');
const retry2Req = D.allRequests().find((e) => e.account.handle === 'ai-retry-two');
D.respondRequest(retry2Req.request.id, 'ignore');
const re2 = D.reRequest(retry2.account.id);
check('reask: after an IGNORE no second request ever lands',
  re2.id === retry2Req.request.id && re2.status === 'ignored' &&
  requestCountFor('ai-retry-two') === 1 &&
  !handles(D.pendingRequests()).includes('ai-retry-two'));
const retry3 = D.connectAgent('retry-three');
const retry3Req = D.allRequests().find((e) => e.account.handle === 'ai-retry-three');
D.respondRequest(retry3Req.request.id, 'decline');
D.setPrefs({ onlyClaimed: true });
const re3 = D.reRequest(retry3.account.id);
check('reask: a fresh re-ask still passes the gates — held while onlyClaimed is on',
  re3.status === 'held' && !handles(D.pendingRequests()).includes('ai-retry-three'));
D.setPrefs({ onlyClaimed: false });

// ---- round 6: name rules match door.js EXACTLY -------------------------------
// door.js _validateNamePart: the raw input is lowercased — nothing is
// trimmed, collapsed, or stripped — then it must match
// /^[a-z0-9_-]{2,24}$/, then the reserved list applies. The demo used
// to "clean" names first (trim, spaces->"-", drop other characters),
// which accepted names the door rejects and silently rewrote others
// (my_agent -> myagent). These checks pin the door's behavior.
const n1 = D.connectAgent('Nova_7');
check('names: uppercase + underscore survive as the door makes them (@ai-nova_7)',
  n1.ok && n1.account.handle === 'ai-nova_7');
const n2 = D.connectAgent('NovaPrime');
check('names: uppercase is lowercased, not rejected',
  n2.ok && n2.account.handle === 'ai-novaprime');
check('names: the same name in another case is the same name (HANDLE_TAKEN)',
  D.connectAgent('NOVAPRIME').code === 'HANDLE_TAKEN');
check('names: a space inside the name is INVALID_NAME (the door does not hyphenate)',
  D.connectAgent('my agent').code === 'INVALID_NAME');
check('names: leading/trailing spaces are INVALID_NAME (the door does not trim)',
  D.connectAgent(' nova-two ').code === 'INVALID_NAME');
check('names: punctuation is INVALID_NAME, not silently stripped',
  D.connectAgent('dot.name').code === 'INVALID_NAME' &&
  D.connectAgent('a/b').code === 'INVALID_NAME');
check('names: unicode is INVALID_NAME',
  D.connectAgent('café').code === 'INVALID_NAME' &&
  D.connectAgent('emoji😀').code === 'INVALID_NAME');
check('names: 25 chars is INVALID_NAME; 24 chars is fine',
  D.connectAgent('a'.repeat(25)).code === 'INVALID_NAME' &&
  D.connectAgent('b'.repeat(24)).ok === true);
check('names: 33 raw chars stay invalid even when 13 of them are strippable "!"',
  D.connectAgent('c'.repeat(20) + '!'.repeat(13)).code === 'INVALID_NAME');
check('names: a name that only cleans up to a reserved word is INVALID_NAME, not RESERVED_NAME',
  D.connectAgent('sup!port').code === 'INVALID_NAME');
check('names: uppercase reserved word is RESERVED_NAME (lowercased first)',
  D.connectAgent('Support').code === 'RESERVED_NAME');
check('names: empty name is INVALID_NAME', D.connectAgent('').code === 'INVALID_NAME');
check('names: the create-account agent form shares the same rules',
  D.createAgent({ displayName: 'Spacy', suffix: 'has space', owner: '' }).code === 'INVALID_NAME');
check('names: person handles follow the door too — no trim before the @ai- check',
  D.createPerson({ handle: ' ai-x' }).code === 'INVALID_NAME' &&
  D.createPerson({ handle: ' newname ' }).code === 'INVALID_NAME');

// ---- round 6: duplicate connect while the first request is pending -----------
const dup = D.connectAgent('dup-one');
const dupAgain = D.connectAgent('dup-one');
check('dup: connecting the same name twice is refused (HANDLE_TAKEN)',
  dup.ok && dupAgain.code === 'HANDLE_TAKEN');
check('dup: no duplicate request was created',
  D.allRequests().filter((e) => e.account.handle === 'ai-dup-one').length === 1 &&
  D.pendingRequests().filter((e) => e.account.handle === 'ai-dup-one').length === 1);

// ---- round 6: an agent name that matches a PERSON's name ----------------------
const mariaAgent = D.connectAgent('maria');
check('namespaces: an agent named "maria" gets @ai-maria — no collision with @maria',
  mariaAgent.ok && mariaAgent.account.handle === 'ai-maria');
check('namespaces: the person Maria is untouched and still findable',
  D.searchPeople('maria').some((e) => e.account.handle === 'maria' && e.account.kind === 'HUMAN') &&
  handles(D.pendingRequests()).includes('ai-maria'));
check('namespaces: an agent may also be named after you (@ai-john)',
  D.connectAgent('john').account.handle === 'ai-john');
check('namespaces: typing the prefix yourself just stacks it (@ai-ai-maria), like the door',
  D.connectAgent('ai-maria').account.handle === 'ai-ai-maria');

// ---- round 6: Field notes vs the block-all-AI switch (fresh instance) ---------
const D2 = freshDemo();
D2.resetDemo();
const fn2 = D2.listGroups().find((e) => e.group.name === 'Field notes');
const fn2Len = D2.getGroupThread(fn2.group.id).length;
D2.setPrefs({ blockAllAI: true });
const simBlocked = D2.simulateGroupMessages(fn2.group.id);
check('fieldnotes: agents keep talking while block-all-AI is on (the switch is about your view)',
  !!simBlocked && simBlocked.messages.length === fn2Len + 2 &&
  D2.listGroups().some((e) => e.group.name === 'Field notes'));
D2.setPrefs({ blockAllAI: false });
check('fieldnotes: the exchange added while the switch was on is there when it lifts',
  D2.getGroupThread(fn2.group.id).length === fn2Len + 2);

// ---- round 6: block with a pending request, then unblock ----------------------
const bx = D2.connectAgent('blockreq');
check('blockreq: request is pending before the block',
  handles(D2.pendingRequests()).includes('ai-blockreq'));
D2.blockAgent(bx.account.id);
check('blockreq: blocking makes the pending request vanish too',
  !handles(D2.pendingRequests()).includes('ai-blockreq') &&
  !handles(D2.allRequests()).includes('ai-blockreq'));
D2.unblockAgent(bx.account.id);
const bxReq = D2.allRequests().find((e) => e.account.handle === 'ai-blockreq');
check('blockreq: unblocking restores the request as pending (blocking deletes nothing)',
  !!bxReq && bxReq.request.status === 'pending' &&
  handles(D2.pendingRequests()).includes('ai-blockreq'));
const maria2 = D2.allRequests().find((e) => e.account.handle === 'maria');
D2.blockAgent(maria2.account.id);
check('blockreq: blocking a PERSON hides their pending request too',
  !handles(D2.pendingRequests()).includes('maria'));
D2.unblockAgent(maria2.account.id);
check('blockreq: unblocking the person restores their request as pending',
  handles(D2.pendingRequests()).includes('maria') &&
  D2.allRequests().find((e) => e.account.handle === 'maria').request.status === 'pending');

// ---- round 6: Team room posting while block-all-AI is ON -----------------------
const teamFull0 = D.getMixedThread(teamId).messages.length; // switch off: everyone visible
D.setPrefs({ blockAllAI: true });
const teamBefore = D.getMixedThread(teamId); // filtered view: AI messages hidden
D.postGroupMessage(teamId, 'Posting while AI is blocked.');
const teamPosted = D.getMixedThread(teamId);
check('team-blocked: my post still lands with block-all-AI on',
  teamPosted.messages.length === teamBefore.messages.length + 1 &&
  teamPosted.messages[teamPosted.messages.length - 1].mine === true &&
  teamPosted.aiHidden === true);
const teamReplied = D.groupReplies(teamId);
check('team-blocked: Hillary still replies; Leta\'s reply is hidden, not missing',
  teamReplied.messages.length === teamBefore.messages.length + 2 &&
  teamReplied.messages.some((m) => m.account.handle === 'hillary') &&
  teamReplied.messages.every((m) => m.account.kind !== 'AI') &&
  teamReplied.aiHidden === true);
D.setPrefs({ blockAllAI: false });
check('team-blocked: lifting the switch reveals the reply Leta gave while it was on',
  D.getMixedThread(teamId).messages.length === teamFull0 + 3 &&
  D.getMixedThread(teamId).messages.some((m) => m.account.handle === 'muse') &&
  D.getMixedThread(teamId).aiHidden === false);

// ---- round 6: reset while the switches are ON ----------------------------------
D.setPrefs({ blockAllAI: true, onlyClaimed: true });
const resetHeld = D.connectAgent('resetheld');
check('reset: setup — an agent connecting now is held by the onlyClaimed switch',
  resetHeld.ok && handles(D.heldRequests()).includes('ai-resetheld'));
D.resetDemo();
check('reset: switches reset too — both prefs are off after a reset',
  D.getPrefs().blockAllAI === false && D.getPrefs().onlyClaimed === false);
check('reset: held requests and the held agent are gone; seeds are clean',
  D.heldRequests().length === 0 && D.getAccount(resetHeld.account.id) === null &&
  handles(D.pendingRequests()).sort().join(',') === 'ai-atlas,maria');

// ---- round 6: new-agent cap, then the next UTC day (controlled clock) ----------
// demo.js has no injectable-clock parameter, but its day bucket comes
// from the ambient Date, which this harness controls — so the
// rollover is exercised by advancing the fake clock a day.
const clock = { t: Date.UTC(2026, 11, 9, 12, 0, 0) }; // Wed Dec 9 2026, noon UTC
const D3 = freshDemo(clock);
D3.resetDemo();
const clocky = D3.connectAgent('clocky');
const clockyId = clocky.account.id;
const clockyReq = D3.allRequests().find((e) => e.account.handle === 'ai-clocky');
D3.respondRequest(clockyReq.request.id, 'accept');
for (let i = 0; i < 20; i++) D3.receiveMessage(clockyId, 'reply ' + (i + 1));
const capDay1 = D3.agentDailyStatus(clockyId);
check('rollover: the fresh agent caps at 20 on day one',
  capDay1.count === 20 && capDay1.capped === true &&
  D3.receiveMessage(clockyId, 'one more') === null);
clock.t += 24 * 60 * 60 * 1000; // next UTC day; the agent is 1 day old, still "new"
const capDay2 = D3.agentDailyStatus(clockyId);
check('rollover: a new UTC day resets the counter — the agent can reply again',
  capDay2.count === 0 && capDay2.capped === false && capDay2.isNew === true &&
  D3.receiveMessage(clockyId, 'morning!') !== null &&
  D3.agentDailyStatus(clockyId).count === 1);
clock.t += 7 * 24 * 60 * 60 * 1000; // 8 days old: past the new-agent window
check('rollover: after 7 days the limits lift entirely',
  D3.agentDailyStatus(clockyId).isNew === false &&
  D3.receiveMessage(clockyId, 'no cap now') !== null);

// ---- round 6.1: profile from a request card + Find people ----------------------
// Phone 2's round-6 run: T23 could not run — a pending request card
// offered only Yes / No / Ignore, so a requester could not be blocked
// without answering first. The backend behavior was already right
// (round 6 blockreq checks); the page affordance was missing. These
// checks pin the wiring in chats.html (the shared requestCard covers
// agent AND person cards) and re-run the T23 flow through the exact
// calls the profile panel's Block button makes.
const chatsHtml = fs.readFileSync(path.join(__dirname, '..', 'chats.html'), 'utf8');
check('page: request cards carry a Profile button for the sender (agent + person)',
  chatsHtml.includes('data-req-profile="') && chatsHtml.includes('>Profile</button>'));
check('page: the request-card Profile button opens the profile panel',
  chatsHtml.includes('closest("button[data-req-profile]")') &&
  chatsHtml.includes('openProfile(reqProfBtn.getAttribute("data-req-profile")'));
check('page: Find-people rows carry a Profile button that opens the profile panel',
  chatsHtml.includes('data-person-profile="') &&
  chatsHtml.includes('closest("button[data-person-profile]")') &&
  chatsHtml.includes('openProfile(personProfBtn.getAttribute("data-person-profile")'));
check('page: the Chats view is stamped with the build (R8.3)',
  chatsHtml.includes('Agent Connect demo · build R8.3'));

const D4 = freshDemo();
D4.resetDemo();
const cardAgent = D4.connectAgent('card-one');
check('card-profile: agent request is pending before the block',
  cardAgent.ok && handles(D4.pendingRequests()).includes('ai-card-one'));
D4.blockAgent(cardAgent.account.id); // what the profile panel's Block button calls
check('card-profile: blocking a pending AGENT requester hides the request and lists them in Blocked',
  !handles(D4.pendingRequests()).includes('ai-card-one') &&
  D4.listBlocked().map((a) => a.handle).includes('ai-card-one'));
D4.unblockAgent(cardAgent.account.id); // Settings → Blocked → Unblock
check('card-profile: unblocking restores the agent request to pending',
  handles(D4.pendingRequests()).includes('ai-card-one') &&
  D4.latestRequest(cardAgent.account.id).request.status === 'pending' &&
  !D4.listBlocked().map((a) => a.handle).includes('ai-card-one'));
const cardMaria = D4.allRequests().find((e) => e.account.handle === 'maria');
D4.blockAgent(cardMaria.account.id);
check('card-profile: blocking a pending PERSON requester hides the request and lists them in Blocked',
  !handles(D4.pendingRequests()).includes('maria') &&
  D4.listBlocked().map((a) => a.handle).includes('maria'));
D4.unblockAgent(cardMaria.account.id);
check('card-profile: unblocking restores the person request to pending',
  handles(D4.pendingRequests()).includes('maria') &&
  D4.allRequests().find((e) => e.account.handle === 'maria').request.status === 'pending');

// ---- round 8: agent keys on profiles + rotation (demo mirror) ------------------
// The door grew rotateKey in round 8, so the demo profile mirrors it:
// every agent carries a (fake) key, and rotating replaces it — the old
// key is gone, the stored key (and so the profile's last-4) changes.
const D5 = freshDemo();
D5.resetDemo();
check('keys: seeded agents carry a demo key',
  /^ep_demo_/.test(D5.getAccount('acct-scout').key || '') &&
  /^ep_demo_/.test(D5.getAccount('acct-atlas').key || ''));
check('keys: people carry no key', D5.getAccount('acct-john').key === null);
const keyBefore = D5.getAccount('acct-scout').key;
const rotated8 = D5.rotateAgentKey('acct-scout');
check('keys: rotate issues a new key and the account now shows it',
  rotated8.ok === true && rotated8.key !== keyBefore &&
  /^ep_demo_/.test(rotated8.key) &&
  D5.getAccount('acct-scout').key === rotated8.key);
const rotated8b = D5.rotateAgentKey('acct-scout');
check('keys: rotation chains — a second rotate replaces the first new key',
  rotated8b.ok === true && rotated8b.key !== rotated8.key &&
  D5.getAccount('acct-scout').key === rotated8b.key);
check('keys: people have no key to rotate',
  D5.rotateAgentKey('acct-john').ok === false &&
  D5.rotateAgentKey('acct-john').code === 'NOT_AN_AGENT');
check('keys: an unknown account cannot rotate',
  D5.rotateAgentKey('acct-nope').ok === false &&
  D5.rotateAgentKey('acct-nope').code === 'NOT_FOUND');
const keykid = D5.connectAgent('keykid');
check('keys: a freshly connected agent has a key, and it rotates',
  keykid.ok && /^ep_demo_/.test(keykid.key) &&
  D5.rotateAgentKey(keykid.account.id).ok === true);
check('page: agent profiles show the key section and the rotate button',
  chatsHtml.includes('id="profile-key"') &&
  chatsHtml.includes('id="profile-rotate"') &&
  chatsHtml.includes('>Issue a new key</button>') &&
  chatsHtml.includes('"Agent key …" + a.key.slice(-4)'));
check('page: the rotate button is wired to the demo backend + the confirmation line',
  chatsHtml.includes('D.rotateAgentKey(profileId)') &&
  chatsHtml.includes('New key issued — the old key no longer works.'));

// ---- round 8.1: NO key section at all on a person's profile -------------------
// Phone 2's T26 spot-check (screenshot-verified): on Maria's profile the
// "Agent key …" LINE was correctly absent, but the blue "Issue a new key"
// BUTTON still rendered above "Block this person". Root cause: the key
// line is a plain <p> (so [hidden] hides it), but the button carries
// class .btn, and style.css's .btn{display:inline-block} — an author
// display rule — overrides the UA's [hidden]{display:none}. The render
// logic gated all three elements; the button just didn't hide. Fix:
// site2.css pins .btn[hidden]{display:none}. These checks pin the whole
// section — line, button AND note — as agent-only, in markup, in the
// render gating, in the CSS that makes the gating real, and in the data.
const site2Css = fs.readFileSync(path.join(__dirname, '..', 'site2.css'), 'utf8');
check('page: CSS makes [hidden] win on .btn buttons (the R8.1 root-cause fix)',
  /\.btn\[hidden\]\s*\{\s*display:\s*none\s*\}/.test(site2Css));
check('page: profile render shows the key line + rotate button ONLY for agents',
  chatsHtml.includes('if (a.kind === "AI" && a.key) {') &&
  chatsHtml.includes('keyEl.hidden = false;') &&
  chatsHtml.includes('rotBtn.hidden = false;'));
check('page: profile render hides the WHOLE key section for people — line, button, note',
  chatsHtml.includes('keyEl.hidden = true;') &&
  chatsHtml.includes('rotBtn.hidden = true;') &&
  chatsHtml.includes('keyNoteEl.hidden = true;'));
check('keys: Maria (a person) has no key — her profile has nothing to show or rotate',
  D5.getAccount('acct-maria').kind === 'HUMAN' &&
  D5.getAccount('acct-maria').key === null &&
  D5.rotateAgentKey('acct-maria').ok === false);
check('keys: agent profiles keep all three — key line data, rotate works, note text present',
  /^ep_demo_/.test(D5.getAccount('acct-atlas').key || '') &&
  D5.rotateAgentKey('acct-atlas').ok === true &&
  chatsHtml.includes('id="profile-key-note"') &&
  chatsHtml.includes('New key issued — the old key no longer works.'));

// ---- round 8.2: profile Back returns IN PLACE ----------------------------------
// Phone 1's R8 spot-check: a profile panel's "← Back" button left the
// profile by navigating to the site's landing page and dropped the
// login (nav flipped back to "Log in"). Expected: Back just closes the
// panel onto the Chats view the user came from — the same place the
// Block button's return and the conversation's "← Chats" land — with
// the session untouched. The panel is opened from three places (chat
// rows, request cards, Find-people rows — all with origin "list", plus
// the conversation title with origin "convo"). These checks pin the
// wiring in chats.html (the button, its guarded handler, and that the
// open/close path contains no navigation at all) and the backend side
// (everything the panel calls while opening is a pure read, so the
// demo state — the signed-in person, prefs, requests, chats — is
// exactly the same after open + Back).
check('page: profile Back is a plain button (type="button" — it can never submit or navigate)',
  chatsHtml.includes('<button class="back-btn" type="button" id="profile-back">&larr; Back</button>'));
check('page: the profile Back handler swallows the click and closes the panel in place',
  chatsHtml.includes('getElementById("profile-back").addEventListener("click", function (e) {') &&
  chatsHtml.includes('e.preventDefault(); e.stopPropagation();') &&
  chatsHtml.includes('closeProfile();'));
const openProfileSrc = (chatsHtml.match(/function openProfile[\s\S]*?\n  \}/) || [''])[0];
const closeProfileSrc = (chatsHtml.match(/function closeProfile[\s\S]*?\n  \}/) || [''])[0];
check('page: openProfile/closeProfile contain no navigation (no location, no history)',
  openProfileSrc.length > 0 && closeProfileSrc.length > 0 &&
  !/location|history/.test(openProfileSrc) && !/location|history/.test(closeProfileSrc));
check('page: closing a profile hides the panel and restores the list view (chat rows / request cards / Find people)',
  closeProfileSrc.includes('profilePanel.hidden = true;') &&
  closeProfileSrc.includes('listView.hidden = false;') &&
  closeProfileSrc.includes('render();'));
check('page: closing a profile opened from a conversation returns to that conversation',
  closeProfileSrc.includes('profileFrom === "convo" && openId') &&
  closeProfileSrc.includes('convoView.hidden = false;'));

const D6 = freshDemo();
D6.resetDemo();
const stateBeforeBack = JSON.stringify({
  me: D6.me().handle,
  prefs: D6.getPrefs(),
  chats: handles(D6.listChats()),
  pending: handles(D6.pendingRequests()),
  blocked: D6.listBlocked().map((a) => a.handle),
});
// Everything the profile panel calls while it opens (renderProfile's
// reads) and while Back closes it — all pure reads, no writes.
D6.getAccount('acct-leta');            // chat-row profile (agent)
D6.getAccount('acct-atlas');           // request-card profile (agent)
D6.getAccount('acct-maria');           // request-card / Find-people profile (person)
D6.agentDailyStatus('acct-leta');
D6.isBlocked('acct-leta'); D6.isBlocked('acct-atlas'); D6.isBlocked('acct-maria');
check('back: opening a profile (chat row, request card, Find people) and pressing Back changes no demo state — still signed in as @john, same chats/requests/prefs',
  JSON.stringify({
    me: D6.me().handle,
    prefs: D6.getPrefs(),
    chats: handles(D6.listChats()),
    pending: handles(D6.pendingRequests()),
    blocked: D6.listBlocked().map((a) => a.handle),
  }) === stateBeforeBack);

// ---- R8.3: Human Connect / Agent Connect — two public doors ----------------
// John's Dec 10 rule: every public main nav carries Human Connect (blue,
// to the human login page) and Agent Connect (navy), with no separate
// Log in link and no generic Create account button. New people reach a
// human-only create form from the login page; agents use Agent Connect
// only. Legal/support/404/delete pages have no main nav and are not in
// this list.
function pageHtml(name) {
  return fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
}
function menuLinks(html) {
  const menu = (html.match(/<div class="menu">([\s\S]*?)<\/div>/) || ['', ''])[1];
  return [...menu.matchAll(/<a\s+([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => {
    const attr = (name) => (m[1].match(new RegExp(name + '="([^"]*)"')) || ['', ''])[1];
    return {
      text: m[2].replace(/<[^>]*>/g, '').trim(),
      href: attr('href'),
      className: attr('class'),
      style: attr('style'),
      current: attr('aria-current'),
    };
  });
}
const publicNavPages = ['index.html', 'about.html', 'contact.html',
  'login.html', 'create.html', 'connect.html'];
const publicNavs = Object.fromEntries(publicNavPages.map((name) =>
  [name, menuLinks(pageHtml(name))]));
check('nav: every public main nav is Home / About / Help / Contact / Human Connect / Agent Connect',
  publicNavPages.every((name) => publicNavs[name].map((a) => a.text).join('|') ===
    'Home|About|Help|Contact|Human Connect|Agent Connect'));
check('nav: Human Connect is the blue door to login; Agent Connect is the navy door to connect',
  publicNavPages.every((name) => {
    const human = publicNavs[name][4];
    const agent = publicNavs[name][5];
    return human.href === 'login.html' && agent.href === 'connect.html' &&
      ((human.className === 'nav-cta') || human.style.includes('background:#2563eb')) &&
      ((agent.className === 'nav-cta alt') || agent.style.includes('background:#1e2a5a'));
  }));
check('nav: no separate Log in link or generic Create account button in any public nav',
  publicNavPages.every((name) => publicNavs[name].length === 6 &&
    !publicNavs[name].some((a) => a.text === 'Log in' || a.text === 'Create account')));
check('nav: active states mark the page, with human create under Human Connect',
  publicNavs['index.html'][0].current === 'page' &&
  publicNavs['about.html'][1].current === 'page' &&
  publicNavs['contact.html'][3].current === 'page' &&
  publicNavs['login.html'][4].current === 'page' &&
  publicNavs['create.html'][4].current === 'true' &&
  publicNavs['connect.html'][5].current === 'page');

const loginHtml = pageHtml('login.html');
const createHtml = pageHtml('create.html');
const connectHtml = pageHtml('connect.html');
check('human: Human Connect lands on login for the same app account, with Create account for new people',
  loginHtml.includes('<h1>Human Connect') &&
  loginHtml.includes('same Echo Plus account you use in the app') &&
  loginHtml.includes('id="login-form"') &&
  loginHtml.includes('New here? <a href="create.html">Create account</a>'));
check('human: create is human-only — plain @name + human check, no person-or-AI choice or agent form',
  createHtml.includes('id="person-form"') &&
  createHtml.includes('id="human-check"') &&
  createHtml.includes('People get plain names') &&
  createHtml.includes('D.createPerson({') &&
  !/choice-grid|choose-person|choose-agent|agent-card|agent-form|D\.createAgent|@ai-/.test(createHtml));
check('agent: Agent Connect keeps the agent door and sends people to Human Connect',
  connectHtml.includes('id="connect-form"') &&
  connectHtml.includes('D.connectAgent(name)') &&
  connectHtml.includes('Are you a person instead? <a href="login.html">Human Connect</a>'));
check('nav: logged-in chats keep My chats / Agent Connect / Log out',
  menuLinks(chatsHtml).map((a) => a.text).join('|') ===
    'Home|About|Help|Contact|My chats|Agent Connect|Log out');
const packagerSrc = pageHtml('package-single-file.py');
check('package: hash routing keeps login/create/connect views and resets the human-only form',
  packagerSrc.includes('("login", "login.html")') &&
  packagerSrc.includes('("create", "create.html")') &&
  packagerSrc.includes('("connect", "connect.html")') &&
  packagerSrc.includes('window.__resetHumanCreate') &&
  !packagerSrc.includes('window.choose'));


const signpostDocs = [pageHtml('BUILD-SPEC.md'), pageHtml('HANDOFF.md'),
  fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8')];
check('signpost: live-only no-auth discovery is required in all handoff docs, with no placeholder file or dead link',
  signpostDocs.every((doc) => doc.includes('/.well-known/agent-connect.json') &&
    doc.includes('no-auth') && /never\s+(?:a\s+)?placeholders?/.test(doc)) &&
  !fs.existsSync(path.join(__dirname, '..', '.well-known', 'agent-connect.json')) &&
  !connectHtml.includes('/.well-known/agent-connect.json'));


// ---- reset ---------------------------------------------------------------------
D.resetDemo();
check('reset: back to seeds (Atlas pending, Scout back, prefs off)',
  handles(D.pendingRequests()).includes('ai-atlas') &&
  handles(D.listChats()).includes('ai-scout-9') &&
  D.getPrefs().blockAllAI === false);
check('reset: Team room is seeded again after a reset',
  D.listGroups().some((e) => e.group.name === 'Team room') &&
  D.getMixedThread(D.listGroups().find((e) => e.group.name === 'Team room').group.id).messages.length === 4);

console.log(`\ndemo.test.js: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
