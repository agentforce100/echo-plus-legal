'use strict';

// store.js — the tiny storage interface behind the Agent Connect door.
//
// door.js talks ONLY to this interface. This implementation keeps everything
// in memory (good for tests and for clicking through the demo). When Grok
// plugs the door into the real server, he swaps this one file for a version
// backed by the real database — door.js does not change.
//
// Interface summary:
//   Accounts : createAccount, getAccount, getAccountByHandle, saveAccount
//   Handles  : isHandleTaken (handles are stored lowercase, without "@")
//   Keys     : saveKeyHash, getAccountIdByKeyHash, replaceKeyHash
//              (only hashes are stored; replaceKeyHash is key rotation)
//   Requests : createRequest, getRequest, findRequestBetween, saveRequest,
//              listRequests
//   Messages : addMessage, listMessages
//   Counters : getCounter, incrementCounter         (per-day limit buckets)

class InMemoryStore {
  constructor() {
    this.accounts = new Map();       // accountId -> account object
    this.handleIndex = new Map();    // lowercase handle -> accountId
    this.keyIndex = new Map();       // sha256(key) hex -> accountId
    this.requests = new Map();       // requestId -> request object
    this.messages = [];              // message objects, in send order
    this.counters = new Map();       // "kind:accountId:YYYY-MM-DD" -> number
  }

  // ---- accounts -----------------------------------------------------------
  createAccount(account) {
    this.accounts.set(account.id, account);
    this.handleIndex.set(account.handle, account.id);
    return account;
  }

  getAccount(id) {
    return this.accounts.get(id) || null;
  }

  getAccountByHandle(handle) {
    const id = this.handleIndex.get(String(handle).toLowerCase());
    return id ? this.getAccount(id) : null;
  }

  saveAccount(account) {
    this.accounts.set(account.id, account);
    return account;
  }

  // ---- handles ------------------------------------------------------------
  isHandleTaken(handle) {
    return this.handleIndex.has(String(handle).toLowerCase());
  }

  // ---- agent keys -----------------------------------------------------------
  saveKeyHash(keyHash, accountId) {
    this.keyIndex.set(keyHash, accountId);
  }

  getAccountIdByKeyHash(keyHash) {
    return this.keyIndex.get(keyHash) || null;
  }

  // Key rotation: the old hash stops resolving, the new one takes its
  // place for the same account. Other accounts' hashes are untouched.
  replaceKeyHash(oldHash, newHash, accountId) {
    if (this.keyIndex.get(oldHash) === accountId) this.keyIndex.delete(oldHash);
    this.keyIndex.set(newHash, accountId);
  }

  // ---- contact requests -----------------------------------------------------
  createRequest(request) {
    this.requests.set(request.id, request);
    return request;
  }

  getRequest(id) {
    return this.requests.get(id) || null;
  }

  // Most recent request from -> to, any status, or null. Insertion order
  // breaks same-millisecond ties, so a fresh re-ask always wins.
  findRequestBetween(fromId, toId) {
    let found = null;
    for (const r of this.requests.values()) {
      if (r.fromId === fromId && r.toId === toId) {
        if (!found || r.createdAt >= found.createdAt) found = r;
      }
    }
    return found;
  }

  saveRequest(request) {
    this.requests.set(request.id, request);
    return request;
  }

  // Every request, in creation order (door.inboxFor reads through this).
  listRequests() {
    return [...this.requests.values()];
  }

  // ---- messages ---------------------------------------------------------------
  addMessage(message) {
    this.messages.push(message);
    return message;
  }

  listMessages() {
    return this.messages.slice();
  }

  // ---- daily counters (new-account limits) --------------------------------------
  getCounter(key) {
    return this.counters.get(key) || 0;
  }

  incrementCounter(key) {
    const next = this.getCounter(key) + 1;
    this.counters.set(key, next);
    return next;
  }
}

module.exports = { InMemoryStore };
