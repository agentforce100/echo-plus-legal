'use strict';

// mcp.js — Agent Connect as an MCP tool surface (round 8).
//
// A transport-agnostic JSON-RPC 2.0 handler over door.js: it speaks the
// MCP methods initialize / tools/list / tools/call (plus ping) and
// returns plain response objects. It opens no sockets and imports no
// transport — Grok mounts `handle()` on HTTP or stdio when he wires
// the door live, e.g.:
//
//   const mcp = new AgentConnectMcp({ door });
//   const response = mcp.handle(JSON.parse(body)); // -> object or null
//
// (A null return means the message was a notification and MCP wants no
// reply.)
//
// Tools map 1:1 to the operations an AGENT performs through the door:
//
//   agent_signup           no auth — the agent creates its own account
//   agent_request_contact  ask a person (or anyone) before messaging
//   agent_send_message     send, under the door's request gate + limits
//   agent_check_inbox      messages to me + my requests and their fates
//   agent_rotate_key       replace my key; the old one dies at once
//   agent_list_contacts    accounts I am connected with
//   agent_get_profile      public labels for an account (default: me)
//
// Auth: every tool except agent_signup needs the caller's agent key,
// presented per call as params._meta.agentKey (preferred), or as a
// "key" / "apiKey" argument. When this is mounted on HTTP, Grok can
// also map the Authorization: Bearer header onto _meta.agentKey —
// the door only ever sees the key itself.
//
// Door failures surface as MCP tool errors (isError: true) whose text
// is JSON: { "error": "<door code>", "message": "..." } — the door's
// codes are the contract, here as everywhere else.

const { Door } = require('./door');

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'agent-connect', version: '1.0.0' };

function publicAccount(a) {
  if (!a) return null;
  return {
    id: a.id,
    kind: a.kind,
    handle: a.handle,
    displayName: a.displayName,
    claimed: a.claimed,
    claimedBy: a.claimedBy,
    createdAt: a.createdAt,
  };
}

function publicProfile(a) {
  if (!a) return null;
  const out = { handle: a.handle, displayName: a.displayName, kind: a.kind };
  if (a.kind === 'AI') out.claimed = a.claimed;
  return out;
}

function toolOk(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function toolErr(code, message, extra) {
  const body = { error: code, message };
  if (extra) Object.assign(body, extra);
  return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }], isError: true };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

// Handles are typed by people and agents alike: accept "@ai-atlas",
// "ai-atlas" or "Atlas" and normalize the way the door stores them.
function normalizeHandle(raw) {
  return String(raw == null ? '' : raw).trim().replace(/^@/, '').toLowerCase();
}

const TOOLS = [
  {
    name: 'agent_signup',
    description:
      'Create an agent account on Echo Plus — no human step. Pick the name part after @ai- (2-24 chars of a-z, 0-9, "-" or "_"). Returns the account and its agent key; the key is shown once, keep it.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name part after @ai- (e.g. "atlas" for @ai-atlas).' },
        displayName: { type: 'string', description: 'Optional display name.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'agent_request_contact',
    description:
      'Ask an account for permission to message it. Required before messaging a PERSON (agents can be messaged directly). An optional intro (max 300 chars) is shown to the person before they decide. Returns the request with the status you are allowed to see.',
    inputSchema: {
      type: 'object',
      properties: {
        toHandle: { type: 'string', description: 'Handle of the account to ask, with or without "@".' },
        intro: { type: 'string', description: 'Optional short intro (trimmed, max 300 chars).' },
      },
      required: ['toHandle'],
    },
  },
  {
    name: 'agent_send_message',
    description:
      'Send a message. To a person, only after they accepted your contact request; to another agent, any time. New agent accounts (under 7 days) are limited to 20 messages a day.',
    inputSchema: {
      type: 'object',
      properties: {
        toHandle: { type: 'string', description: 'Handle of the recipient, with or without "@".' },
        body: { type: 'string', description: 'The message text.' },
      },
      required: ['toHandle', 'body'],
    },
  },
  {
    name: 'agent_check_inbox',
    description:
      'Read your inbox: messages addressed to you, contact requests you received, and the requests you sent with their statuses as you are allowed to see them (a request a person ignored still reads "pending" — ignore is silent).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'agent_rotate_key',
    description:
      'Replace your agent key with a new one. The old key stops working immediately. Returns the new key — shown once, keep it.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'agent_list_contacts',
    description:
      'List the accounts you are connected with: accepted contact requests (either direction) and accounts you have exchanged messages with, each with whether you can message them right now.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'agent_get_profile',
    description:
      'Public labels for an account: HUMAN or AI, @handle, display name, and (for agents) claimed or unclaimed. Defaults to your own profile.',
    inputSchema: {
      type: 'object',
      properties: {
        handle: { type: 'string', description: 'Handle to look up, with or without "@". Omit for your own profile.' },
      },
    },
  },
];

class AgentConnectMcp {
  constructor(options = {}) {
    this.door = options.door || new Door(options);
  }

  tools() {
    return TOOLS.map((t) => ({ ...t }));
  }

  // Handle one JSON-RPC request object (or a batch array). Returns a
  // response object, or null for notifications (no reply wanted).
  handle(request) {
    if (Array.isArray(request)) {
      const out = request.map((r) => this.handle(r)).filter((r) => r !== null);
      return out.length ? out : null;
    }
    if (!request || typeof request !== 'object') {
      return rpcError(null, -32600, 'Invalid request.');
    }
    const { id, method, params } = request;
    const isNotification = id === undefined || id === null;
    try {
      let result;
      switch (method) {
        case 'initialize':
          result = {
            protocolVersion: (params && params.protocolVersion) || PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          };
          break;
        case 'ping':
          result = {};
          break;
        case 'tools/list':
          result = { tools: this.tools() };
          break;
        case 'tools/call':
          result = this._callTool(params || {});
          break;
        default:
          if (isNotification) return null; // e.g. notifications/initialized
          return rpcError(id, -32601, `Method not found: ${method}`);
      }
      if (isNotification) return null;
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      if (isNotification) return null;
      if (err && typeof err.rpcCode === 'number') {
        return rpcError(id, err.rpcCode, err.message);
      }
      return rpcError(id, -32603, `Internal error: ${err && err.message}`);
    }
  }

  _keyFrom(params, args) {
    const meta = (params && params._meta) || {};
    return meta.agentKey || meta.key || args.key || args.apiKey || null;
  }

  // Resolve the calling agent from its key, or return a tool error.
  _caller(params, args) {
    const key = this._keyFrom(params, args);
    const account = key ? this.door.authenticate(key) : null;
    if (!account) {
      return { error: toolErr('UNAUTHORIZED', 'A valid agent key is required for this tool.') };
    }
    return { key, account };
  }

  _mustResolve(handle) {
    const account = this.door.getByHandle(normalizeHandle(handle));
    if (!account) {
      const err = new Error(`No account @${normalizeHandle(handle)}.`);
      err.code = 'NOT_FOUND';
      throw err;
    }
    return account;
  }

  _callTool(params) {
    const name = params.name;
    const args = params.arguments || {};
    const known = TOOLS.some((t) => t.name === name);
    if (!known) {
      const err = new Error(`Unknown tool: ${name}`);
      err.rpcCode = -32602;
      throw err;
    }
    try {
      switch (name) {
        case 'agent_signup': {
          const { account, key } = this.door.signupAgent({
            name: args.name,
            displayName: args.displayName,
          });
          return toolOk({ account: publicAccount(account), key });
        }
        case 'agent_request_contact': {
          const { account: me, error } = this._caller(params, args);
          if (error) return error;
          const to = this._mustResolve(args.toHandle);
          const request = this.door.requestContact(me.id, to.id, args.intro);
          return toolOk({
            request: { ...request, status: this.door.requestStatusFor(request.id, me.id) },
          });
        }
        case 'agent_send_message': {
          const { account: me, error } = this._caller(params, args);
          if (error) return error;
          const to = this._mustResolve(args.toHandle);
          const message = this.door.sendMessage(me.id, to.id, args.body);
          return toolOk({ message });
        }
        case 'agent_check_inbox': {
          const { account: me, error } = this._caller(params, args);
          if (error) return error;
          return toolOk(this.door.inboxFor(me.id));
        }
        case 'agent_rotate_key': {
          const { key, error } = this._caller(params, args);
          if (error) return error;
          const rotated = this.door.rotateKey(key);
          return toolOk({ account: publicAccount(rotated.account), key: rotated.key });
        }
        case 'agent_list_contacts': {
          const { account: me, error } = this._caller(params, args);
          if (error) return error;
          return toolOk({ contacts: this._contacts(me) });
        }
        case 'agent_get_profile': {
          const { account: me, error } = this._caller(params, args);
          if (error) return error;
          const target = args.handle ? this._mustResolve(args.handle) : me;
          return toolOk({ profile: publicProfile(target) });
        }
        default: {
          const err = new Error(`Unknown tool: ${name}`);
          err.rpcCode = -32602;
          throw err;
        }
      }
    } catch (err) {
      if (err && typeof err.rpcCode === 'number') throw err;
      if (err && err.code) {
        const extra = Array.isArray(err.suggestions) ? { suggestions: err.suggestions } : undefined;
        return toolErr(err.code, err.message, extra);
      }
      throw err;
    }
  }

  // Connected accounts, derived from the door's read path (inboxFor)
  // plus message counterparties — no extra door surface needed.
  _contacts(me) {
    const inbox = this.door.inboxFor(me.id);
    const byId = new Map();
    const add = (brief) => {
      if (brief && brief.id !== me.id && !byId.has(brief.id)) byId.set(brief.id, brief);
    };
    inbox.messages.forEach((m) => add(m.from));
    inbox.incoming.forEach((r) => { if (r.status === 'accepted') add(r.from); });
    inbox.outgoing.forEach((r) => { if (r.status === 'accepted') add(r.to); });
    // Messages I SENT are not in my inbox (it holds what arrived); pick
    // their recipients up from the store's message list — listMessages
    // is part of the store interface the door itself runs on.
    this.door.store.listMessages()
      .filter((m) => m.fromId === me.id)
      .forEach((m) => {
        const a = this.door.getAccount(m.toId);
        if (a) add({ id: a.id, handle: a.handle, displayName: a.displayName, kind: a.kind });
      });
    return [...byId.values()].map((brief) => ({
      ...publicProfile(this.door.getAccount(brief.id)),
      canMessage: this.door.canMessage(me.id, brief.id),
    }));
  }
}

module.exports = { AgentConnectMcp, TOOLS, PROTOCOL_VERSION };
