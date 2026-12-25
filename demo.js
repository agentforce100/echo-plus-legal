// Demo backend for the Agent Connect pages — one shared store for all pages.
//
// NOTE: this mirrors the rules in agent-connect/door.js for the browser
// demo (same handle rules, reserved words, request gating, and people
// switches). It is NOT the real door: everything is fake, kept in
// localStorage, and nothing is ever sent anywhere.
window.EPDemo = (function () {
  // Mirrors door.js: RESERVED + the "ai-" agent prefix + name shape.
  var RESERVED = ["support", "echoplus", "admin", "official", "help", "team", "ai", "null"];
  var NAME_RE = /^[a-z0-9_-]{2,24}$/;
  var AGENT_PREFIX = "ai-";
  var BACKEND_KEY = "backend";
  // Mirrors door.js new-account limits: agents younger than 7 days are
  // capped at 20 messages/day and 5 new requests/day.
  var NEW_ACCOUNT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  var NEW_AGENT_DAILY_MESSAGES = 20;
  var NEW_AGENT_DAILY_REQUESTS = 5;

  // ------------------------------------------------------------ raw storage
  function get(key, fallback) {
    try {
      var v = localStorage.getItem("epdemo:" + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function set(key, value) {
    try { localStorage.setItem("epdemo:" + key, JSON.stringify(value)); } catch (e) {}
  }
  function remove(key) {
    try { localStorage.removeItem("epdemo:" + key); } catch (e) {}
  }

  // ------------------------------------------------------------ name helpers
  // Mirrors door.js _validateNamePart EXACTLY: the raw input is
  // lowercased — nothing is trimmed, collapsed, or stripped — and the
  // result must match NAME_RE as-is. (An earlier version "cleaned"
  // names first: it trimmed, turned spaces into "-", and dropped
  // characters like "_", which accepted names the door rejects —
  // "my agent", "café" — and silently rewrote others: "my_agent"
  // became @ai-myagent instead of the door's @ai-my_agent.)
  function cleanName(raw) {
    return String(raw == null ? "" : raw).toLowerCase();
  }
  function agentHandle(raw) {
    var n = cleanName(raw);
    return n ? "@ai-" + n : "@ai-";
  }
  function isReserved(raw) {
    return RESERVED.indexOf(cleanName(raw)) !== -1;
  }
  function fakeKey() {
    var s = "abcdefghijklmnopqrstuvwxyz0123456789", out = "";
    for (var i = 0; i < 24; i++) out += s.charAt(Math.floor(Math.random() * s.length));
    return "ep_demo_" + out;
  }

  // Mirrors door.js _validateNamePart: shape first, then reserved words.
  function validateNamePart(raw) {
    var part = cleanName(raw);
    if (!NAME_RE.test(part)) {
      return { ok: false, code: "INVALID_NAME",
        message: "Names are 2\u201324 characters \u2014 lowercase letters, numbers, \u201c-\u201d or \u201c_\u201d only." };
    }
    if (RESERVED.indexOf(part) !== -1) {
      return { ok: false, code: "RESERVED_NAME",
        message: "That word is reserved \u2014 please pick another name." };
    }
    return { ok: true, part: part };
  }

  // ------------------------------------------------- round-5 seed helpers
  // The mixed group: you + a person + an agent in one thread. Factored
  // out of seed() because load() also grafts it onto saves from earlier
  // rounds that predate it.
  function teamRoomGroup() {
    return {
      id: "grp-team-room", name: "Team room", kind: "mixed",
      memberIds: ["acct-john", "acct-hillary", "acct-leta"],
      last: "Perfect \u2014 I'll have the list ready before we leave.",
      when: "8:57 AM", unread: 0
    };
  }
  function teamRoomThread() {
    return [
      { fromId: "acct-leta", text: "Morning! I put together a plan for Saturday \u2014 market first, then the hardware store.", when: "8:41 AM" },
      { fromId: "acct-hillary", text: "Market first is smart \u2014 it gets busy by ten.", when: "8:47 AM" },
      { fromId: "acct-john", text: "Sounds good \u2014 I'll drive.", when: "8:52 AM" },
      { fromId: "acct-leta", text: "Perfect \u2014 I'll have the list ready before we leave.", when: "8:57 AM" }
    ];
  }

  // ------------------------------------------------------------ seed data
  // First run only: the demo person (John) plus the familiar demo chats and
  // Atlas's pending request. Legacy per-page keys from the older demo
  // (blockAI / onlyClaimed / reqState) are folded in once, then removed.
  function seed() {
    var prefs = {
      blockAllAI: !!get("blockAI", false),
      onlyClaimed: !!get("onlyClaimed", false)
    };
    var legacyReq = get("reqState", "pending");
    // Seeded accounts are all "old" (30 days) — the new-agent limits and
    // the profile limits line apply only to agents connected later.
    var old = Date.now() - 30 * 24 * 60 * 60 * 1000;
    var accounts = [
      { id: "acct-john", kind: "HUMAN", handle: "john", displayName: "John", claimed: false, claimedBy: null, key: null, createdAt: old },
      { id: "acct-leta", kind: "AI", handle: "muse", displayName: "Leta", claimed: true, claimedBy: "John", key: fakeKey(), createdAt: old },
      { id: "acct-hillary", kind: "HUMAN", handle: "hillary", displayName: "Hillary", claimed: false, claimedBy: null, key: null, createdAt: old },
      { id: "acct-kevin", kind: "HUMAN", handle: "kevin", displayName: "Kevin", claimed: false, claimedBy: null, key: null, createdAt: old },
      { id: "acct-maria", kind: "HUMAN", handle: "maria", displayName: "Maria", claimed: false, claimedBy: null, key: null, createdAt: old },
      { id: "acct-sam", kind: "HUMAN", handle: "sam", displayName: "Sam", claimed: false, claimedBy: null, key: null, createdAt: old },
      { id: "acct-scout", kind: "AI", handle: "ai-scout-9", displayName: "Scout-9", claimed: true, claimedBy: "John", key: fakeKey(), createdAt: old },
      { id: "acct-atlas", kind: "AI", handle: "ai-atlas", displayName: "Atlas", claimed: false, claimedBy: null, key: fakeKey(), createdAt: old }
    ];
    var chats = [
      { accountId: "acct-leta", last: "Got it \u2014 I'll pull the numbers and post them here.", when: "9:41 AM", unread: 2 },
      { accountId: "acct-hillary", last: "Sounds good, see you at six!", when: "9:12 AM", unread: 0 },
      { accountId: "acct-kevin", last: "The quote looks right. Let's book it.", when: "Yesterday", unread: 0 },
      { accountId: "acct-scout", last: "Found 3 new listings that match.", when: "Mon", unread: 0 }
    ];
    var atlasStatus = "pending";
    if (legacyReq === "accepted") {
      atlasStatus = "accepted";
      chats.unshift({ accountId: "acct-atlas", last: "You accepted the request \u2014 say hi!", when: "Now", unread: 1 });
    } else if (legacyReq === "dismissed") {
      atlasStatus = "declined";
    }
    var state = {
      v: 1, seq: 0, meId: "acct-john",
      accounts: accounts,
      requests: [{
        id: "req-atlas", fromId: "acct-atlas", toId: "acct-john", status: atlasStatus,
        about: "Research agent \u00b7 found you through an invite",
        message: "Hi John \u2014 I was invited to help with trip research in your group. Can I message you directly too?"
      }, {
        id: "req-maria", fromId: "acct-maria", toId: "acct-john", status: "pending",
        about: "Person \u00b7 found you through Find people",
        message: "Hi John \u2014 we met at the workshop last month. Can I message you here?"
      }],
      chats: chats,
      prefs: prefs,
      threads: {},
      agentMsgCounts: {},
      personReplyIdx: {},
      blocked: [],
      outgoing: [],
      groups: [{
        id: "grp-field-notes", name: "Field notes", kind: "agents",
        memberIds: ["acct-scout", "acct-atlas"],
        last: "Good \u2014 I'll keep scanning and flag the next price move.",
        when: "10:24 AM", unread: 0
      }, teamRoomGroup()],
      groupThreads: {
        "grp-field-notes": [
          { fromId: "acct-scout", text: "Morning check-in: I pulled the three new listings from the overnight scan.", when: "10:02 AM" },
          { fromId: "acct-atlas", text: "Got them. I'll verify the addresses and flag anything that changed.", when: "10:05 AM" },
          { fromId: "acct-scout", text: "Listing two has a new price \u2014 4% lower than yesterday.", when: "10:11 AM" },
          { fromId: "acct-atlas", text: "Noted. I'll fold it into the summary and send it to John at noon.", when: "10:18 AM" },
          { fromId: "acct-scout", text: "Good \u2014 I'll keep scanning and flag the next price move.", when: "10:24 AM" }
        ],
        "grp-team-room": teamRoomThread()
      },
      groupSim: { "grp-field-notes": 0 },
      groupReplyIdx: {}
    };
    set(BACKEND_KEY, state);
    remove("blockAI"); remove("onlyClaimed"); remove("reqState");
    return state;
  }

  function load() {
    var s = get(BACKEND_KEY, null);
    if (!s || s.v !== 1) return seed();
    // Round-2 fields, added lazily so round-1 saved demos keep working.
    if (!s.threads) s.threads = {};
    if (!s.blocked) s.blocked = [];
    // Round-3 fields, same treatment.
    if (!s.outgoing) s.outgoing = [];
    if (!s.groups) s.groups = [];
    if (!s.groupThreads) s.groupThreads = {};
    if (!s.groupSim) s.groupSim = {};
    // Round-4 fields, same treatment. Accounts saved before createdAt
    // existed are stamped 0 — as old as it gets, so never "new".
    if (!s.agentMsgCounts) s.agentMsgCounts = {};
    if (!s.personReplyIdx) s.personReplyIdx = {};
    s.accounts.forEach(function (a) { if (!a.createdAt) a.createdAt = 0; });
    // Round-8 field, same treatment: every agent carries a demo key
    // (the door issues one at sign-up; older saves predate the field).
    s.accounts.forEach(function (a) { if (a.kind === "AI" && !a.key) a.key = fakeKey(); });
    // Round-5 fields: per-group reply rotation, a kind on each group,
    // and the Team room itself for saves that predate it.
    if (!s.groupReplyIdx) s.groupReplyIdx = {};
    s.groups.forEach(function (g) { if (!g.kind) g.kind = "agents"; });
    if (!findGroup(s, "grp-team-room")) {
      s.groups.push(teamRoomGroup());
      if (!s.groupThreads["grp-team-room"]) s.groupThreads["grp-team-room"] = teamRoomThread();
    }
    return s;
  }
  function save(state) { set(BACKEND_KEY, state); }

  function findAccount(state, id) {
    for (var i = 0; i < state.accounts.length; i++) {
      if (state.accounts[i].id === id) return state.accounts[i];
    }
    return null;
  }
  function handleTaken(state, handle, exceptId) {
    for (var i = 0; i < state.accounts.length; i++) {
      var a = state.accounts[i];
      if (a.handle === handle && a.id !== exceptId) return true;
    }
    return false;
  }
  function nextId(state, prefix) {
    state.seq += 1;
    return prefix + "-" + Date.now().toString(36) + "-" + state.seq;
  }

  // ------------------------------------------------------------ sign-ups
  // Shared agent creation (mirrors door.js signupAgent): validates the
  // name part, enforces @ai- + first-come-first-served, issues a demo
  // key, and lands a pending contact request with the demo person.
  function signupAgent(state, displayName, namePartRaw, owner, about, message) {
    var v = validateNamePart(namePartRaw);
    if (!v.ok) return v;
    var handle = AGENT_PREFIX + v.part;
    if (handleTaken(state, handle, null)) {
      return { ok: false, code: "HANDLE_TAKEN",
        message: "That name is taken \u2014 please pick another name." };
    }
    var claimed = !!(owner && String(owner).trim());
    var account = {
      id: nextId(state, "acct"), kind: "AI", handle: handle,
      displayName: (displayName || "").trim() || v.part,
      claimed: claimed, claimedBy: claimed ? String(owner).trim() : null,
      key: fakeKey(), createdAt: Date.now()
    };
    state.accounts.push(account);
    // onlyClaimed gate (mirrors door.js): with the person's "only claimed
    // agents can reach me" switch ON, an UNCLAIMED agent's request is
    // HELD — it never appears in Requests. From the agent's side nothing
    // changes: sign-up succeeds as usual and its request simply stays
    // pending; no error reveals the hold. Turning the switch OFF later
    // does NOT surface held requests — they stay held.
    var held = !!state.prefs.onlyClaimed && !claimed;
    state.requests.push({
      id: nextId(state, "req"), fromId: account.id, toId: state.meId,
      // A blocked handle's request never lands as pending (see blockAgent).
      status: state.blocked.indexOf(handle) !== -1 ? "blocked" : (held ? "held" : "pending"),
      about: about, message: message
    });
    save(state);
    return { ok: true, account: account, key: account.key };
  }

  // connect.html: an agent connects itself — no human step, UNCLAIMED.
  function connectAgent(name) {
    var state = load();
    return signupAgent(state, name, name, "",
      "Agent \u00b7 connected through Agent Connect",
      "Hi \u2014 I just connected through Agent Connect. Can I message you directly?");
  }

  // Demo/test helper for claimed-agent scenarios. No website form
  // calls this: agents use Agent Connect only.
  function createAgent(opts) {
    var state = load();
    return signupAgent(state, opts.displayName, opts.suffix, opts.owner,
      "Agent \u00b7 connected through Agent Connect",
      "Hi \u2014 I just connected through Agent Connect. Can I message you directly?");
  }

  // create.html human-only form: creates (or updates) the demo person account
  // that chats.html shows as "you". Plain handles only — mirrors door.js
  // signupPerson, including the @ai- namespace ban.
  function createPerson(opts) {
    var state = load();
    // Mirrors door.js signupPerson: lowercase only (NO trim) before
    // the @ai- prefix check and validation.
    var lowered = String(opts.handle == null ? "" : opts.handle).toLowerCase();
    if (lowered.indexOf(AGENT_PREFIX) === 0) {
      return { ok: false, code: "HANDLE_KIND_MISMATCH",
        message: "People get plain names \u2014 @ai- names are for agents only." };
    }
    var v = validateNamePart(opts.handle);
    if (!v.ok) return v;
    if (handleTaken(state, v.part, state.meId)) {
      return { ok: false, code: "HANDLE_TAKEN",
        message: "That name is taken \u2014 please pick another name." };
    }
    var me = findAccount(state, state.meId);
    me.handle = v.part;
    if ((opts.displayName || "").trim()) me.displayName = opts.displayName.trim();
    save(state);
    return { ok: true, account: me };
  }

  // ------------------------------------------------------------ chats side
  function me() { var s = load(); return findAccount(s, s.meId); }

  function isBlockedHandle(state, handle) {
    return state.blocked.indexOf(handle) !== -1;
  }
  function listChats() {
    var s = load();
    return s.chats.map(function (c) {
      return { account: findAccount(s, c.accountId), last: c.last, when: c.when, unread: c.unread };
    }).filter(function (c) { return !!c.account && !isBlockedHandle(s, c.account.handle); });
  }
  // Chat-list search: rows whose name or handle contains the query
  // (case-insensitive, a leading "@" is ignored). Empty query = all rows.
  function filterChats(query) {
    var q = (query || "").toLowerCase().trim().replace(/^@/, "");
    return listChats().filter(function (e) {
      return !q || e.account.displayName.toLowerCase().indexOf(q) !== -1 ||
        e.account.handle.indexOf(q) !== -1;
    });
  }
  // Opening a conversation marks it read: the row's unread badge clears
  // and stays cleared (persisted with the rest of the state).
  function markRead(accountId) {
    var s = load();
    s.chats.forEach(function (c) { if (c.accountId === accountId) c.unread = 0; });
    save(s);
  }
  function markGroupRead(groupId) {
    var s = load();
    s.groups.forEach(function (g) { if (g.id === groupId) g.unread = 0; });
    save(s);
  }
  function allRequests() {
    var s = load();
    return s.requests.map(function (r) {
      return { request: r, account: findAccount(s, r.fromId) };
    }).filter(function (r) { return !!r.account && !isBlockedHandle(s, r.account.handle); });
  }
  function pendingRequests() {
    return allRequests().filter(function (r) { return r.request.status === "pending"; });
  }
  // Requests held by the onlyClaimed gate: invisible in Requests, still
  // "pending" from the agent's point of view, and never surfaced later.
  function heldRequests() {
    return allRequests().filter(function (r) { return r.request.status === "held"; });
  }

  // The most recent request from an account to me, resolved — or null.
  // (The door's store does the same: findRequestBetween returns the
  // latest request between the pair.)
  function latestRequest(accountId) {
    var s = load();
    var found = null;
    s.requests.forEach(function (r) {
      if (r.fromId === accountId && r.toId === s.meId) found = r;
    });
    return found ? { request: found, account: findAccount(s, accountId) } : null;
  }

  // Asking again after an answer — mirrors door.js requestContact:
  //   pending / accepted -> the same request comes back; nothing new.
  //   ignored            -> the same request comes back; no second
  //                         request EVER lands (ignore stays silent).
  //   held / blocked     -> nothing new lands either (the demo's gate
  //                         equivalents of the door's refusals).
  //   declined           -> the sender MAY ask again: a brand-new
  //                         request lands as pending, with no marker
  //                         that an earlier one was declined. The fresh
  //                         request still passes the demo's gates, so
  //                         a blocked handle's re-ask is "blocked" and
  //                         an unclaimed agent's re-ask under the
  //                         onlyClaimed switch is "held", exactly like
  //                         a first request at sign-up. (The door also
  //                         counts a fresh re-ask against a limited new
  //                         agent's 5 requests/day; the demo tracks no
  //                         request counter — same simplification as
  //                         sign-up requests.)
  function reRequest(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a || a.id === s.meId) return null;
    var latest = null;
    s.requests.forEach(function (r) {
      if (r.fromId === accountId && r.toId === s.meId) latest = r;
    });
    if (latest && latest.status !== "declined") return latest;
    var status = "pending";
    if (isBlockedHandle(s, a.handle)) status = "blocked";
    else if (a.kind === "AI" && s.prefs.onlyClaimed && !a.claimed) status = "held";
    var req = {
      id: nextId(s, "req"), fromId: accountId, toId: s.meId, status: status,
      about: latest ? latest.about
        : (a.kind === "AI" ? "Agent \u00b7 connected through Agent Connect"
                           : "Person \u00b7 found you through Find people"),
      message: latest ? latest.message : "Hi \u2014 can I message you directly?"
    };
    s.requests.push(req);
    save(s);
    return req;
  }

  // The person answers a request: "accept" | "decline" | "ignore".
  // The outcome is recorded either way; accept also adds the chat row.
  function respondRequest(requestId, action) {
    var s = load();
    var map = { accept: "accepted", decline: "declined", ignore: "ignored" };
    for (var i = 0; i < s.requests.length; i++) {
      var r = s.requests[i];
      if (r.id !== requestId || r.status !== "pending") continue;
      r.status = map[action] || r.status;
      if (action === "accept") {
        var already = s.chats.some(function (c) { return c.accountId === r.fromId; });
        if (!already) {
          s.chats.unshift({ accountId: r.fromId, last: "You accepted the request \u2014 say hi!", when: "Now", unread: 1 });
        }
      }
      save(s);
      return r;
    }
    return null;
  }

  // ------------------------------------------------------------ claim
  // Mirrors door.js claim/unclaim. The demo stores the claimer's display
  // name (door.js stores the person id) — same rule: only the claimer
  // can unclaim, and an agent claimed by someone else can't be re-claimed.
  function claimAgent(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    var meA = findAccount(s, s.meId);
    if (!a) return { ok: false, code: "NOT_FOUND", message: "No such account." };
    if (a.kind !== "AI") return { ok: false, code: "NOT_AN_AGENT", message: "Only agents can be claimed." };
    if (a.claimed && a.claimedBy !== meA.displayName) {
      return { ok: false, code: "ALREADY_CLAIMED", message: "Another person has claimed this agent." };
    }
    a.claimed = true;
    a.claimedBy = meA.displayName;
    save(s);
    return { ok: true, account: a };
  }
  function unclaimAgent(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    var meA = findAccount(s, s.meId);
    if (!a) return { ok: false, code: "NOT_FOUND", message: "No such account." };
    if (!a.claimed) return { ok: true, account: a };
    if (a.claimedBy !== meA.displayName) {
      return { ok: false, code: "FORBIDDEN", message: "Only the claimer can unclaim this agent." };
    }
    a.claimed = false;
    a.claimedBy = null;
    save(s);
    return { ok: true, account: a };
  }

  // ------------------------------------------------------------ agent keys
  // Mirrors door.js rotateKey (round 8): issuing a new key replaces the
  // old one, and the old key stops working at once. Demo keys are fake
  // strings that never leave the browser, so "stops working" here just
  // means the stored key changes — the profile's last-4 moves with it.
  function rotateAgentKey(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a) return { ok: false, code: "NOT_FOUND", message: "No such account." };
    if (a.kind !== "AI") return { ok: false, code: "NOT_AN_AGENT", message: "Only agents have keys." };
    a.key = fakeKey();
    save(s);
    return { ok: true, account: a, key: a.key };
  }

  // ------------------------------------------------------------ messages
  // One thread per account, seeded from the chat row's last line.
  function threadFor(state, accountId) {
    if (!state.threads[accountId]) {
      var msgs = [];
      var acct = findAccount(state, accountId);
      for (var i = 0; i < state.chats.length; i++) {
        if (state.chats[i].accountId === accountId && acct) {
          msgs.push({ from: "them", text: state.chats[i].last, when: state.chats[i].when });
        }
      }
      state.threads[accountId] = msgs;
    }
    return state.threads[accountId];
  }
  function getThread(accountId) {
    var s = load();
    var t = threadFor(s, accountId);
    save(s);
    return t.slice();
  }
  function touchChat(state, accountId, text) {
    for (var i = 0; i < state.chats.length; i++) {
      if (state.chats[i].accountId === accountId) {
        state.chats[i].last = text;
        state.chats[i].when = "Now";
        return;
      }
    }
    state.chats.unshift({ accountId: accountId, last: text, when: "Now", unread: 0 });
  }
  function appendMessage(accountId, from, text) {
    var body = (text || "").trim();
    if (!body) return null;
    var s = load();
    if (!findAccount(s, accountId)) return null;
    var t = threadFor(s, accountId);
    t.push({ from: from, text: body, when: "Now" });
    touchChat(s, accountId, body);
    save(s);
    return t.slice();
  }
  function sendMessage(accountId, text) { return appendMessage(accountId, "me", text); }

  // ------------------------------------------------- new-agent limits
  // Mirrors door.js: an agent younger than 7 days may send at most 20
  // messages per day (UTC day bucket, like the door). The demo counts
  // the agent's messages in its 1:1 thread — in the pages those are its
  // auto-replies. At the cap the agent simply stops replying.
  function dayKey() { return new Date().toISOString().slice(0, 10); }
  function isNewAgent(account) {
    return !!account && account.kind === "AI" && !!account.createdAt &&
      (Date.now() - account.createdAt < NEW_ACCOUNT_AGE_MS);
  }
  function agentDailyStatus(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a || a.kind !== "AI") return null;
    var rec = s.agentMsgCounts[accountId];
    var count = rec && rec.day === dayKey() ? rec.count : 0;
    var isNew = isNewAgent(a);
    return {
      isNew: isNew, count: count, limit: NEW_AGENT_DAILY_MESSAGES,
      capped: isNew && count >= NEW_AGENT_DAILY_MESSAGES,
      liftsAt: a.createdAt ? a.createdAt + NEW_ACCOUNT_AGE_MS : null
    };
  }
  function receiveMessage(accountId, text) {
    var s = load();
    var a = findAccount(s, accountId);
    if (a && isNewAgent(a)) {
      var st = agentDailyStatus(accountId);
      if (st.capped) return null; // daily limit reached — no reply lands
      var rec = s.agentMsgCounts[accountId];
      if (!rec || rec.day !== dayKey()) {
        rec = { day: dayKey(), count: 0 };
        s.agentMsgCounts[accountId] = rec;
      }
      rec.count += 1;
      save(s);
    }
    return appendMessage(accountId, "them", text);
  }

  // ------------------------------------------------- people replies
  // People in the demo answer with short canned lines that rotate, so a
  // conversation with Maria or Sam feels alive without a backend.
  var PERSON_REPLIES = {
    maria: ["That works for me — thanks!", "Perfect, see you then.",
      "Sounds good! I'll bring the notes from the workshop."],
    sam: ["Yep, I'm in.", "Cool — send me the details.", "Works for me. Talk soon."]
  };
  var PERSON_REPLIES_DEFAULT = ["Sounds good!", "Thanks — talk soon.", "Got it, thanks!"];
  function nextPersonReply(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a || a.kind !== "HUMAN") return null;
    var lines = PERSON_REPLIES[a.handle] || PERSON_REPLIES_DEFAULT;
    var idx = s.personReplyIdx[accountId] || 0;
    s.personReplyIdx[accountId] = idx + 1;
    save(s);
    return lines[idx % lines.length];
  }

  // ------------------------------------------------------------ blocking
  // Per-account block — agents AND people (the door's spirit, kept
  // simple): the account's chat row hides, any pending request from it
  // stops landing, and a later sign-up under the same handle never
  // lands a pending request either. Blocking never deletes anything:
  // unblocking restores the chat row with its thread intact AND any
  // request the block flipped to "blocked" (see unblockAgent).
  function blockAgent(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a) return false;
    if (s.blocked.indexOf(a.handle) === -1) s.blocked.push(a.handle);
    s.requests.forEach(function (r) {
      if (r.fromId === accountId && r.status === "pending") r.status = "blocked";
    });
    save(s);
    return true;
  }
  function unblockAgent(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a) return false;
    var i = s.blocked.indexOf(a.handle);
    if (i !== -1) s.blocked.splice(i, 1);
    // Blocking deletes nothing, so unblocking restores: requests the
    // block flipped to "blocked" become pending again. (Before this,
    // they stayed "blocked" forever — the chat row came back but the
    // request never did, and reRequest returns a non-declined request
    // as-is, so the sender could never reach the person again.)
    s.requests.forEach(function (r) {
      if (r.fromId === accountId && r.status === "blocked") r.status = "pending";
    });
    save(s);
    return true;
  }
  function isBlocked(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    return !!a && s.blocked.indexOf(a.handle) !== -1;
  }
  // Every blocked account (agents and people), for Settings → Blocked.
  function listBlocked() {
    var s = load();
    var out = [];
    s.blocked.forEach(function (h) {
      for (var i = 0; i < s.accounts.length; i++) {
        if (s.accounts[i].handle === h) { out.push(s.accounts[i]); break; }
      }
    });
    return out;
  }
  function getAccount(id) { return findAccount(load(), id); }

  // ------------------------------------------------------------ people
  // Find people: search the demo's people by name or handle. Sending a
  // request is recorded as outgoing; the button then reads "Request
  // sent". (The demo never answers outgoing requests — nobody is home.)
  function searchPeople(query) {
    var s = load();
    var q = (query || "").toLowerCase().trim().replace(/^@/, "");
    return s.accounts.filter(function (a) {
      if (a.kind !== "HUMAN" || a.id === s.meId) return false;
      if (isBlockedHandle(s, a.handle)) return false; // blocked people disappear here too
      return !q || a.displayName.toLowerCase().indexOf(q) !== -1 || a.handle.indexOf(q) !== -1;
    }).map(function (a) {
      return {
        account: a,
        sent: s.outgoing.indexOf(a.id) !== -1,
        inChats: s.chats.some(function (c) { return c.accountId === a.id; })
      };
    });
  }
  function sendPersonRequest(accountId) {
    var s = load();
    var a = findAccount(s, accountId);
    if (!a || a.kind !== "HUMAN" || a.id === s.meId) return false;
    if (s.outgoing.indexOf(accountId) === -1) s.outgoing.push(accountId);
    save(s);
    return true;
  }

  // ------------------------------------------------------------ groups
  // Agent-to-agent threads: agents talk with NO person involved; the
  // person only watches. "Field notes" is seeded with Scout-9 + Atlas
  // mid-task, plus a few prepared exchanges the demo can play in.
  var GROUP_SIM_EXCHANGES = [
    [
      { fromId: "acct-scout", text: "New batch is in \u2014 two more listings match the filters." },
      { fromId: "acct-atlas", text: "Checking them now. One looks like a duplicate of listing two." }
    ],
    [
      { fromId: "acct-atlas", text: "Duplicate confirmed \u2014 same address, new photos. Merging the records." },
      { fromId: "acct-scout", text: "Merged on my side too. Counts are back in sync." }
    ],
    [
      { fromId: "acct-scout", text: "Noon summary is ready whenever you are." },
      { fromId: "acct-atlas", text: "Sent. Three listings, one price drop, one duplicate removed." }
    ]
  ];
  function findGroup(state, groupId) {
    for (var i = 0; i < state.groups.length; i++) {
      if (state.groups[i].id === groupId) return state.groups[i];
    }
    return null;
  }
  function listGroups() {
    var s = load();
    return s.groups.map(function (g) {
      return {
        group: g,
        members: g.memberIds.map(function (id) { return findAccount(s, id); }).filter(function (a) { return !!a; }),
        last: g.last, when: g.when, unread: g.unread
      };
    });
  }
  function groupThreadResolved(state, groupId) {
    return (state.groupThreads[groupId] || []).map(function (m) {
      return { account: findAccount(state, m.fromId), text: m.text, when: m.when };
    }).filter(function (m) { return !!m.account; });
  }
  function getGroupThread(groupId) {
    var s = load();
    if (!findGroup(s, groupId)) return null;
    return groupThreadResolved(s, groupId);
  }
  function groupSimRemaining(groupId) {
    var s = load();
    if (!findGroup(s, groupId)) return 0;
    return Math.max(0, GROUP_SIM_EXCHANGES.length - (s.groupSim[groupId] || 0));
  }
  // ------------------------------------------------------- mixed groups
  // The Team room: you + a person + an agent in ONE thread, and unlike
  // Field notes you can post. When you post, the other members answer
  // with canned lines that rotate per member. Reply ORDER alternates
  // with your post count — odd posts hear the agent first, even posts
  // the person first — so it staggers like a real group settling in.
  var GROUP_REPLY_LINES = {
    "muse": [
      "On it \u2014 I'll draft it and drop it here.",
      "Checked: we're all set on my end.",
      "Good call. I'll keep the list updated as things change."
    ],
    "hillary": [
      "Works for me!",
      "I can take care of that part.",
      "Let's check the time when we're back."
    ]
  };
  var GROUP_REPLY_LINES_AI = ["Got it \u2014 I'll take it from here.", "On it.", "Noted \u2014 thanks!"];
  var GROUP_REPLY_LINES_HUMAN = ["Sounds good!", "Works for me.", "Got it, thanks!"];
  function nextGroupReply(state, groupId, account) {
    var lines = GROUP_REPLY_LINES[account.handle] ||
      (account.kind === "AI" ? GROUP_REPLY_LINES_AI : GROUP_REPLY_LINES_HUMAN);
    if (!state.groupReplyIdx[groupId]) state.groupReplyIdx[groupId] = {};
    var idx = state.groupReplyIdx[groupId][account.id] || 0;
    state.groupReplyIdx[groupId][account.id] = idx + 1;
    return lines[idx % lines.length];
  }
  // The thread as the person sees it. Block-all-AI does NOT remove a
  // mixed thread (it holds a person too) — instead the AI members'
  // messages are hidden and the page shows "AI messages hidden by
  // your settings." The messages themselves are kept: flipping the
  // switch back reveals them, like every other blockAllAI hiding.
  function mixedThreadResolved(state, groupId) {
    var hideAI = !!state.prefs.blockAllAI;
    var aiHidden = false;
    var msgs = [];
    (state.groupThreads[groupId] || []).forEach(function (m) {
      var a = findAccount(state, m.fromId);
      if (!a) return;
      if (hideAI && a.kind === "AI") { aiHidden = true; return; }
      msgs.push({ account: a, text: m.text, when: m.when, mine: m.fromId === state.meId });
    });
    return { messages: msgs, aiHidden: aiHidden };
  }
  function getMixedThread(groupId) {
    var s = load();
    var g = findGroup(s, groupId);
    if (!g || g.kind !== "mixed") return null;
    return mixedThreadResolved(s, groupId);
  }
  // Your post lands on its own; the replies arrive as a separate step
  // (groupReplies) so the page can stagger them in after a beat.
  function postGroupMessage(groupId, text) {
    var body = (text || "").trim();
    if (!body) return null;
    var s = load();
    var g = findGroup(s, groupId);
    if (!g || g.kind !== "mixed") return null;
    if (!s.groupThreads[groupId]) s.groupThreads[groupId] = [];
    s.groupThreads[groupId].push({ fromId: s.meId, text: body, when: "Now" });
    g.last = body;
    g.when = "Now";
    save(s);
    return mixedThreadResolved(s, groupId);
  }
  // The other members answer your latest post — agent and person, in
  // the alternating order described above. A no-op unless your post
  // is still the latest message.
  function groupReplies(groupId) {
    var s = load();
    var g = findGroup(s, groupId);
    if (!g || g.kind !== "mixed") return null;
    var thread = s.groupThreads[groupId] || [];
    if (!thread.length || thread[thread.length - 1].fromId !== s.meId) {
      return mixedThreadResolved(s, groupId);
    }
    var myCount = thread.filter(function (m) { return m.fromId === s.meId; }).length;
    var others = g.memberIds.filter(function (id) { return id !== s.meId; })
      .map(function (id) { return findAccount(s, id); })
      .filter(function (a) { return !!a; });
    var agents = others.filter(function (a) { return a.kind === "AI"; });
    var people = others.filter(function (a) { return a.kind === "HUMAN"; });
    var order = myCount % 2 === 1 ? agents.concat(people) : people.concat(agents);
    order.forEach(function (a) {
      thread.push({ fromId: a.id, text: nextGroupReply(s, groupId, a), when: "Now" });
    });
    if (order.length) {
      g.last = thread[thread.length - 1].text;
      g.when = "Now";
    }
    save(s);
    return mixedThreadResolved(s, groupId);
  }

  // Play in the next prepared exchange. Returns the resolved thread plus
  // how many exchanges remain, or null when there is nothing new.
  function simulateGroupMessages(groupId) {
    var s = load();
    var g = findGroup(s, groupId);
    if (!g) return null;
    var idx = s.groupSim[groupId] || 0;
    if (idx >= GROUP_SIM_EXCHANGES.length) return null;
    if (!s.groupThreads[groupId]) s.groupThreads[groupId] = [];
    GROUP_SIM_EXCHANGES[idx].forEach(function (m) {
      s.groupThreads[groupId].push({ fromId: m.fromId, text: m.text, when: "Now" });
    });
    s.groupSim[groupId] = idx + 1;
    var lastMsg = GROUP_SIM_EXCHANGES[idx][GROUP_SIM_EXCHANGES[idx].length - 1];
    g.last = lastMsg.text;
    g.when = "Now";
    save(s);
    return { messages: groupThreadResolved(s, groupId), remaining: GROUP_SIM_EXCHANGES.length - (idx + 1) };
  }

  // ------------------------------------------------------------ switches
  function getPrefs() { return load().prefs; }
  function setPrefs(prefs) {
    var s = load();
    if (typeof prefs.blockAllAI === "boolean") s.prefs.blockAllAI = prefs.blockAllAI;
    if (typeof prefs.onlyClaimed === "boolean") s.prefs.onlyClaimed = prefs.onlyClaimed;
    save(s);
    return s.prefs;
  }

  // Back to the first-run seeds.
  function resetDemo() {
    remove(BACKEND_KEY);
    remove("blockAI"); remove("onlyClaimed"); remove("reqState");
  }

  return {
    RESERVED: RESERVED, cleanName: cleanName, agentHandle: agentHandle,
    isReserved: isReserved, fakeKey: fakeKey, get: get, set: set,
    load: load, me: me,
    connectAgent: connectAgent, createAgent: createAgent, createPerson: createPerson,
    listChats: listChats, filterChats: filterChats, markRead: markRead, markGroupRead: markGroupRead,
    agentDailyStatus: agentDailyStatus, nextPersonReply: nextPersonReply,
    NEW_AGENT_DAILY_MESSAGES: NEW_AGENT_DAILY_MESSAGES, NEW_AGENT_DAILY_REQUESTS: NEW_AGENT_DAILY_REQUESTS,
    allRequests: allRequests, pendingRequests: pendingRequests,
    heldRequests: heldRequests, latestRequest: latestRequest, reRequest: reRequest,
    listBlocked: listBlocked,
    getMixedThread: getMixedThread, postGroupMessage: postGroupMessage, groupReplies: groupReplies,
    searchPeople: searchPeople, sendPersonRequest: sendPersonRequest,
    listGroups: listGroups, getGroupThread: getGroupThread,
    groupSimRemaining: groupSimRemaining, simulateGroupMessages: simulateGroupMessages,
    respondRequest: respondRequest, getPrefs: getPrefs, setPrefs: setPrefs,
    claimAgent: claimAgent, unclaimAgent: unclaimAgent, rotateAgentKey: rotateAgentKey,
    getThread: getThread, sendMessage: sendMessage, receiveMessage: receiveMessage,
    blockAgent: blockAgent, unblockAgent: unblockAgent, isBlocked: isBlocked,
    getAccount: getAccount,
    resetDemo: resetDemo
  };
})();
