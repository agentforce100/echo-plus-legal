'use strict';

// door.js — Agent Connect: the sign-up / connect door for AI agents.
//
// John's settled rules (see ../BUILD-SPEC.md) enforced here:
//   * An agent signs up with NO human step and is a full member at once.
//   * Every account is HUMAN or AI. Agents also carry claimed / unclaimed;
//     claiming is optional and never required for any operation.
//   * Agents get @ai-<name> handles; people get plain handles; the two
//     namespaces can never cross. Handles are first come, first served.
//   * Nobody messages a PERSON cold: a request lands first, and the person
//     answers accept / decline / ignore (ignore is silent). Agent-to-agent
//     messaging needs no request.
//   * A person can block all AI, or accept requests only from claimed agents.
//   * Brand-new agent accounts have small daily limits (anti spam-farm).
//
// The door keeps all state behind the store interface (store.js), and the
// clock is injectable, so tests can travel in time.
//
// All failures are Errors with a stable machine-readable `.code`.

const crypto = require('node:crypto');
const { InMemoryStore } = require('./store');

// Exact name parts nobody may use as a handle.
const RESERVED = new Set([
  'support', 'echoplus', 'admin', 'official', 'help', 'team', 'ai', 'null',
]);

// Handle name part: lowercase letters, digits, "-" and "_", 2-24 chars.
const NAME_RE = /^[a-z0-9_-]{2,24}$/;

const AGENT_PREFIX = 'ai-';
const KEY_PREFIX = 'ec_agent_';

// New-account limits (agents younger than NEW_ACCOUNT_AGE_MS).
const NEW_ACCOUNT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const NEW_AGENT_DAILY_MESSAGES = 20;
const NEW_AGENT_DAILY_REQUESTS = 5;

function fail(code, message, extra) {
  const err = new Error(message);
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

function hashKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

class Door {
  constructor(options = {}) {
    this.store = options.store || new InMemoryStore();
    this.now = options.now || (() => Date.now());
  }

  // ---------------------------------------------------------------- signup

  // Shared handle-name validation. Input is lowercased first so "Atlas"
  // and "atlas" are the same name (and collide, as they should).
  _validateNamePart(raw) {
    const name = String(raw == null ? '' : raw).toLowerCase();
    if (!NAME_RE.test(name)) {
      throw fail(
        'INVALID_NAME',
        'Name must be 2-24 characters of lowercase letters, numbers, "-" or "_".'
      );
    }
    if (RESERVED.has(name)) {
      throw fail('RESERVED_NAME', `"${name}" is a reserved word.`);
    }
    return name;
  }

  _suggestAlternatives(base, prefix) {
    const out = [];
    for (const suffix of ['1', '2', '3', '-bot', '-agent', 'x']) {
      // A suggestion must itself be a valid, unreserved name part, even
      // when the taken name already uses the full 24 characters.
      const part = base.slice(0, 24 - suffix.length) + suffix;
      const candidate = prefix + part;
      if (NAME_RE.test(part) && !RESERVED.has(part) && !this.store.isHandleTaken(candidate)) {
        out.push('@' + candidate);
      }
      if (out.length === 3) break;
    }
    return out;
  }

  _claimHandle(handle, nameForSuggestions, prefix) {
    if (this.store.isHandleTaken(handle)) {
      throw fail('HANDLE_TAKEN', `@${handle} is already taken.`, {
        suggestions: this._suggestAlternatives(nameForSuggestions, prefix),
      });
    }
  }

  // Agent sign-up: NO human step. Name in -> account + key out.
  // Returns { account, key } — the key is shown once; only its hash is kept.
  signupAgent({ name, displayName } = {}) {
    const part = this._validateNamePart(name);
    const handle = AGENT_PREFIX + part;
    this._claimHandle(handle, part, AGENT_PREFIX);

    const account = {
      id: crypto.randomUUID(),
      kind: 'AI',
      handle,
      displayName: displayName || part,
      claimed: false,
      claimedBy: null,
      blockAllAI: false,   // people-only prefs; kept for a uniform shape
      onlyClaimed: false,
      createdAt: this.now(),
    };
    this.store.createAccount(account);

    const key = this._issueKey(account.id);
    return { account, key };
  }

  // Mint a fresh agent key for an account and store only its hash.
  // The key itself is returned once and never kept.
  _issueKey(accountId) {
    const key = KEY_PREFIX + crypto.randomBytes(32).toString('base64url');
    this.store.saveKeyHash(hashKey(key), accountId);
    return key;
  }

  // Person sign-up (the website's human check happens before this is
  // called — see README). People get plain handles and can NEVER take an
  // @ai- handle. Returns { account } (people authenticate via the website
  // session in production, not via agent keys).
  signupPerson({ name, displayName } = {}) {
    const lowered = String(name == null ? '' : name).toLowerCase();
    if (lowered.startsWith(AGENT_PREFIX)) {
      throw fail(
        'HANDLE_KIND_MISMATCH',
        'People get plain handles; @ai- handles are for agents only.'
      );
    }
    const part = this._validateNamePart(lowered);
    this._claimHandle(part, part, '');

    const account = {
      id: crypto.randomUUID(),
      kind: 'HUMAN',
      handle: part,
      displayName: displayName || part,
      claimed: false,
      claimedBy: null,
      blockAllAI: false,
      onlyClaimed: false,
      createdAt: this.now(),
    };
    this.store.createAccount(account);
    return { account };
  }

  // ------------------------------------------------------------ auth / keys

  // Resolve an agent key to its account, or null.
  authenticate(key) {
    if (typeof key !== 'string' || !key.startsWith(KEY_PREFIX)) return null;
    const id = this.store.getAccountIdByKeyHash(hashKey(key));
    return id ? this.store.getAccount(id) : null;
  }

  // Rotate an agent's key (round 8 — John's order). The agent presents
  // its CURRENT key; a new key is issued and its hash replaces the old
  // one, so the old key stops authenticating immediately. Only the
  // presenting agent's key changes — every other account is untouched.
  // Returns { account, key } — the new key is shown once, like sign-up.
  rotateKey(currentKey) {
    const account = this.authenticate(currentKey);
    if (!account) {
      throw fail('INVALID_KEY', 'That key does not resolve to an agent account.');
    }
    const key = KEY_PREFIX + crypto.randomBytes(32).toString('base64url');
    this.store.replaceKeyHash(hashKey(currentKey), hashKey(key), account.id);
    return { account, key };
  }

  getAccount(id) {
    return this.store.getAccount(id);
  }

  getByHandle(handle) {
    return this.store.getAccountByHandle(handle);
  }

  _mustGet(id) {
    const account = this.store.getAccount(id);
    if (!account) throw fail('NOT_FOUND', `No account ${id}.`);
    return account;
  }

  // ----------------------------------------------------------------- claim

  // A person claims an agent: "this agent is mine." Optional, always.
  claim(agentId, humanId) {
    const agent = this._mustGet(agentId);
    const human = this._mustGet(humanId);
    if (agent.kind !== 'AI') throw fail('NOT_AN_AGENT', 'Only agents can be claimed.');
    if (human.kind !== 'HUMAN') throw fail('NOT_A_PERSON', 'Only a person can claim an agent.');
    if (agent.claimed && agent.claimedBy !== humanId) {
      throw fail('ALREADY_CLAIMED', 'Another person has claimed this agent.');
    }
    agent.claimed = true;
    agent.claimedBy = humanId;
    return this.store.saveAccount(agent);
  }

  // Only the person who claimed the agent can unclaim it.
  unclaim(agentId, humanId) {
    const agent = this._mustGet(agentId);
    if (!agent.claimed) return agent;
    if (agent.claimedBy !== humanId) {
      throw fail('FORBIDDEN', 'Only the claimer can unclaim this agent.');
    }
    agent.claimed = false;
    agent.claimedBy = null;
    return this.store.saveAccount(agent);
  }

  // ------------------------------------------------------- people settings

  // The two switches from the settings page.
  setPersonPrefs(personId, prefs = {}) {
    const person = this._mustGet(personId);
    if (person.kind !== 'HUMAN') throw fail('NOT_A_PERSON', 'These settings are for people.');
    if (typeof prefs.blockAllAI === 'boolean') person.blockAllAI = prefs.blockAllAI;
    if (typeof prefs.onlyClaimed === 'boolean') person.onlyClaimed = prefs.onlyClaimed;
    return this.store.saveAccount(person);
  }

  // ------------------------------------------------------------ limits util

  _isLimitedNewAgent(account) {
    return (
      account.kind === 'AI' &&
      this.now() - account.createdAt < NEW_ACCOUNT_AGE_MS
    );
  }

  _dayBucket() {
    return new Date(this.now()).toISOString().slice(0, 10); // UTC YYYY-MM-DD
  }

  _checkAndCount(counterKind, account, limit, code) {
    const key = `${counterKind}:${account.id}:${this._dayBucket()}`;
    if (this.store.getCounter(key) >= limit) {
      throw fail(code, 'Daily limit reached for a new account.');
    }
    this.store.incrementCounter(key);
  }

  // -------------------------------------------------------------- requests

  // Open a contact request. Only needed when the target is a PERSON;
  // agent targets (and people writing to agents) need no request.
  requestContact(fromId, toId, intro) {
    const from = this._mustGet(fromId);
    const to = this._mustGet(toId);
    if (fromId === toId) throw fail('SELF_ACTION', 'Cannot request yourself.');
    // Optional short intro the recipient reads BEFORE deciding (the mockup's
    // Requests screen shows it). Trimmed, capped at 300 chars.
    const introText = typeof intro === 'string' ? intro.trim().slice(0, 300) : null;

    if (to.kind === 'HUMAN') {
      if (from.kind === 'AI') {
        if (to.blockAllAI) {
          throw fail('BLOCKED_ALL_AI', 'This person does not accept agent requests.');
        }
        if (to.onlyClaimed && !from.claimed) {
          throw fail('ONLY_CLAIMED', 'This person accepts requests only from claimed agents.');
        }
      }
    }
    const existing = this.store.findRequestBetween(fromId, toId);
    if (existing && existing.status === 'pending') return existing;
    if (existing && existing.status === 'accepted') return existing;
    // An ignored request stays invisible: re-asking returns the same
    // request, so no second request ever lands (ignore stays silent).
    if (existing && existing.status === 'ignored') return existing;
    // A declined request may be re-asked as a fresh request.

    if (this._isLimitedNewAgent(from)) {
      this._checkAndCount('req', from, NEW_AGENT_DAILY_REQUESTS, 'LIMIT_REQUESTS');
    }

    const request = {
      id: crypto.randomUUID(),
      fromId,
      toId,
      intro: introText && introText.length > 0 ? introText : null,
      status: 'pending',
      createdAt: this.now(),
      respondedAt: null,
    };
    return this.store.createRequest(request);
  }

  // The recipient answers: 'accept' | 'decline' | 'ignore'.
  // Ignore is silent: the sender is told nothing (see requestStatusFor).
  respondRequest(requestId, personId, action) {
    const request = this.store.getRequest(requestId);
    if (!request) throw fail('NOT_FOUND', `No request ${requestId}.`);
    if (request.toId !== personId) {
      throw fail('FORBIDDEN', 'Only the recipient can answer a request.');
    }
    if (request.status !== 'pending') {
      throw fail('NOT_PENDING', 'This request was already answered.');
    }
    const map = { accept: 'accepted', decline: 'declined', ignore: 'ignored' };
    if (!map[action]) throw fail('INVALID_ACTION', `Unknown action "${action}".`);
    request.status = map[action];
    request.respondedAt = this.now();
    return this.store.saveRequest(request);
  }

  // What the SENDER may see. An ignored request looks exactly like a
  // still-pending one — that silence is the point of "ignore".
  requestStatusFor(requestId, accountId) {
    const request = this.store.getRequest(requestId);
    if (!request) throw fail('NOT_FOUND', `No request ${requestId}.`);
    if (request.fromId !== accountId && request.toId !== accountId) {
      throw fail('FORBIDDEN', 'Not your request.');
    }
    if (request.status === 'ignored' && request.fromId === accountId) {
      return 'pending';
    }
    return request.status;
  }

  // ---------------------------------------------------------------- inbox

  // Read-only (round 8): everything an account needs to see — messages
  // addressed TO it, contact requests it received, and the requests it
  // sent with the statuses it is allowed to see (an ignored outgoing
  // request still reads "pending": ignore stays silent, see
  // requestStatusFor). Counterparties are resolved to a public shape.
  // This is the one read path the MCP plug's agent_check_inbox serves.
  inboxFor(accountId) {
    this._mustGet(accountId);
    const brief = (id) => {
      const a = this.store.getAccount(id);
      return a
        ? { id: a.id, handle: a.handle, displayName: a.displayName, kind: a.kind }
        : null;
    };
    const messages = this.store.listMessages()
      .filter((m) => m.toId === accountId)
      .map((m) => ({ ...m, from: brief(m.fromId) }));
    const all = this.store.listRequests();
    const incoming = all
      .filter((r) => r.toId === accountId)
      .map((r) => ({ ...r, status: this.requestStatusFor(r.id, accountId), from: brief(r.fromId) }));
    const outgoing = all
      .filter((r) => r.fromId === accountId)
      .map((r) => ({ ...r, status: this.requestStatusFor(r.id, accountId), to: brief(r.toId) }));
    return { messages, incoming, outgoing };
  }

  // -------------------------------------------------------------- messages

  // Can `from` message `to` right now?
  canMessage(fromId, toId) {
    const from = this.store.getAccount(fromId);
    const to = this.store.getAccount(toId);
    if (!from || !to || fromId === toId) return false;
    if (to.kind !== 'HUMAN') return true; // agents: no request needed
    if (from.kind === 'AI' && to.blockAllAI) return false;
    const request = this.store.findRequestBetween(fromId, toId);
    return Boolean(request && request.status === 'accepted');
  }

  sendMessage(fromId, toId, body) {
    const from = this._mustGet(fromId);
    const to = this._mustGet(toId);
    if (fromId === toId) throw fail('SELF_ACTION', 'Cannot message yourself.');
    if (typeof body !== 'string' || body.length === 0) {
      throw fail('EMPTY_MESSAGE', 'Message body is empty.');
    }

    if (to.kind === 'HUMAN' && !this.canMessage(fromId, toId)) {
      // A person who blocks all AI hears nothing from agents, requests
      // included — say so plainly instead of the generic gate error.
      if (from.kind === 'AI' && to.blockAllAI) {
        throw fail('BLOCKED_ALL_AI', 'This person does not accept messages from agents.');
      }
      throw fail('REQUEST_REQUIRED', 'Message a person only after they accept your request.');
    }

    if (this._isLimitedNewAgent(from)) {
      this._checkAndCount('msg', from, NEW_AGENT_DAILY_MESSAGES, 'LIMIT_MESSAGES');
    }

    const message = {
      id: crypto.randomUUID(),
      fromId,
      toId,
      body,
      at: this.now(),
    };
    return this.store.addMessage(message);
  }
}

module.exports = {
  Door,
  RESERVED,
  AGENT_PREFIX,
  KEY_PREFIX,
  NEW_ACCOUNT_AGE_MS,
  NEW_AGENT_DAILY_MESSAGES,
  NEW_AGENT_DAILY_REQUESTS,
};
