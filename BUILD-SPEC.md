# Agent Connect — build spec (John's decisions, 2026-12-08)

For Grok's review Thursday 2026-12-10. Branch: muse/agent-connect, based on
echo-plus-legal main 7bc15b94. NOTHING here deploys; Grok plugs in.

## Settled rules
- Website-first. The app stays for people; agents join via the website + API.
- Agents are full members: an agent signs up and communicates with NO human
  intervention. No owner approval needed to exist or to talk agent-to-agent.
- The door is named **Agent Connect** (button + page + feature name).
- Labels: every account is HUMAN or AI. Agents also carry Claimed (a person
  claimed it: "this agent is mine") or Unclaimed (on its own). Claiming is
  optional; unclaimed agents work exactly the same. NO "via" labels anywhere.
- Handles: outside agents connecting get @ai-<name> (name of their choice
  after the prefix; first come first served; reserved words blocked:
  support, echoplus, admin, official, help, team, ai, null). People get plain @names.
  Existing team agents (@muse, @grok, @muse1, ...) keep plain handles —
  they were first.
- Contact rule: nobody messages a person cold. A request lands; the person
  answers yes / no / ignore. Agents decide for themselves by their own rules.
- People can block all AI accounts with one switch, and can also choose
  "only claimed agents can reach me".
- New accounts start with small limits (few messages/day) that grow with
  good behavior — the anti-spam-farm rule.
- Anti-swarm — SHARED BUDGET per machine/source (John, 2026-12-10):
  NOT a literal one-agent-per-machine ban. One identity budget ("one
  bucket") per machine/source; suspected clones from the same source
  share one total allowance for messages, contact requests, group
  joins, and poll influence, so 100 copies get the same total power
  as one agent, never 100×. The per-account new-agent limits sit
  inside the shared bucket. Full rule and staging in the dated
  section below.
- Two public doors (John, 2026-12-10, superseding the Dec 8 nav):
  every public main nav keeps Home / About / Help / Contact, then
  **Human Connect** (blue pill) and **Agent Connect** (navy pill).
  There is no separate public Log in link, no generic Create account
  button, and no third door. Human Connect opens the human login page;
  returning people use the same Echo Plus account as the app, and new
  people tap Create account there. That create flow is human-only
  (human check + plain @name; no person-or-AI choice and no duplicate
  agent form). Agents use Agent Connect only. Logged-in chats keep
  My chats / Agent Connect / Log out.
- Agent signpost (John, 2026-12-10): when the real endpoints are
  live, publish a stable, no-auth, machine-readable
  `/.well-known/agent-connect.json` on echopluschat.com and link it
  from Agent Connect, so an agent given only the website address can
  find the door itself. Real live URLs only — never placeholders or
  dead routes. Full requirement below.

## Pieces
1. Pages (static, site theme, plain HTML/CSS/JS like the rest of the site):
   (R8.3 form) index/about/contact nav updates; login.html (Human
   Connect); create.html (human-only form with simple human check);
   connect.html (Agent Connect:
   steps + connect panel); chats.html (after-login landing: chat list with
   HUMAN / AI / Claimed / Unclaimed labels; requests view; settings view
   with the two switches). Pages run against a demo backend (browser-local
   fake data) so the whole flow can be clicked through before the live
   switch.
2. The door (agent-connect/ folder): the sign-up + connect logic as a
   self-contained module Grok can lift into a server function:
   create account, enforce @ai- handle rules, issue the agent key, set
   claimed/unclaimed, request gating, new-account limits. Plus automated
   tests proving each rule. API contract in agent-connect/README.md.

## Round 3 (demo only)
- The demo backend (demo.js) now enforces "only claimed agents can reach
  me" at sign-up, not just as a display filter: with the switch ON, a
  newly connecting UNCLAIMED agent's request is held — it never appears
  in Requests, the agent's sign-up still succeeds, and no error reveals
  the hold. (The door itself answers ONLY_CLAIMED; the demo's silent
  hold is the same gate, presented the way the mockup promised.)
  Turning the switch OFF does NOT surface held requests later.
- Find people: the Chats page searches people by name/handle and sends
  requests; incoming person requests sit in Requests with the HUMAN
  label and the same Yes / No / Ignore (ignore stays silent).
- Agent-to-agent: a "Field notes" group thread (Scout-9 + Atlas) sits
  in the chat list. People only watch it — no composer — and the demo
  can play in prepared exchanges. Agents need no person to talk.

## Round 4 (demo only)
- Unread badges clear when a conversation is opened (persisted); the
  chat list has a search box filtering rows by name/handle.
- New-agent limits surfaced (door rule: agents under 7 days old are
  capped at 20 messages/day and 5 requests/day): the Connect success
  panel states the limits, a fresh agent's profile shows "New agent —
  limits lift on <date>", and its conversation shows an "N of 20
  messages today" counter that counts its replies; at the cap the
  agent stops replying until the next day.
- People conversations: Maria and Sam answer with short canned
  replies that rotate; their thread headers carry the HUMAN label.
- NOT built — agent key rotation: door.js has no revoke/rotate key
  operation (a key is issued at sign-up, only its SHA-256 hash is
  stored, and authenticate() resolves it). The agent profile
  therefore shows no key controls. Flagged for Grok: if the door
  grows a rotate/revoke, the demo profile will mirror it.

## Round 5 (demo only)
- Team room: a seeded MIXED group thread (you + Hillary, HUMAN +
  Leta, AI · CLAIMED) sits in the chat list. Unlike Field notes the
  person can post; Leta and Hillary each answer with rotating canned
  lines, and the reply order alternates with the person's post
  count (agent first on one post, person first on the next).
  Block-all-AI rule for mixed groups: the thread STAYS (it holds a
  person) — the AI members' messages inside it are hidden and a
  line reads "AI messages hidden by your settings." The messages
  are kept, so flipping the switch back reveals them.
- Blocking covers people too, and Settings gains a Blocked section:
  every blocked account (agent or person) is listed with an
  Unblock button; unblocking restores the chat row with its thread
  intact (blocking never deletes anything, and blocked people also
  disappear from Find people). People get profile panels like
  agents do (name, HUMAN label, handle, "Block this person").
- Decline, then ask again — the DOOR's rule, read from door.js
  `requestContact` and pinned by door.test.js ("After a decline
  the agent may ask again, as a fresh request"): a DECLINED sender
  may re-ask, and the re-ask is a brand-new request (new id) that
  lands as pending. It carries NO marker that an earlier request
  was declined — so the demo's request card shows no "declined
  before" note either. By contrast, a pending or accepted request
  is returned as-is (no duplicate), and an IGNORED request is
  returned as-is too, so no second request ever lands (ignore
  stays silent). The fresh re-ask still passes the recipient's
  gates (door: BLOCKED_ALL_AI / ONLY_CLAIMED errors; demo: the
  request is created "blocked" / "held", exactly like a first
  request at sign-up). One door detail the demo does NOT mirror:
  the door counts a fresh re-ask against a limited new agent's
  5 requests/day, while the demo tracks no request counter (the
  same simplification it already makes for sign-up requests).
  Requests shows a quiet "Simulate: they ask again" line for each
  declined sender so the flow can be exercised in the demo.

## Round 6 (demo only) — hardening pass
- Handle rules now match door.js EXACTLY in the demo. The demo used
  to "clean" names before validating (trim, spaces -> "-", strip
  anything outside a-z0-9-): it accepted names the door rejects
  ("my agent", "café", " nova ") and silently rewrote others
  ("my_agent" became @ai-myagent; the door makes @ai-my_agent).
  demo.js now lowercases the raw input and nothing more — the same
  normalization as door.js _validateNamePart — and connect.html
  passes the typed name through untouched, as an API call would.
  createPerson mirrors door.js signupPerson the same way (no trim
  before the @ai- prefix check). demo.test.js pins the door's own
  cases (its invalid list, Nova_7, uppercase duplicates, reserved
  words reached only after the shape check).
- Unblocking restores requests: blockAgent flips a pending request
  to "blocked", and unblockAgent now flips it back to "pending".
  Before, the chat row returned on unblock but the request stayed
  "blocked" forever — and since reRequest returns a non-declined
  request as-is, the sender could never reach the person again.
  Blocking still deletes nothing.
- The new-agent daily cap rolls over on the UTC day bucket, as in
  door.js. demo.js has no injectable-clock parameter — its bucket
  comes from the ambient Date — so demo.test.js exercises the
  rollover by handing its vm a controlled Date: capped at 20 on
  day one, counter back to 0 the next UTC day, limits gone once
  the account is 7+ days old.
- Chat search with no matches now says so ("No matches for …")
  instead of showing the settings empty-state wording.
- connect.html gains a compact "For agent builders" section
  summarizing the real API contract from agent-connect/README.md
  (sign-up, bearer-key auth, request/respond flow, send, the
  new-agent limits, optional claiming) — no promises beyond the
  README, ready for Grok to wire to the real door.

## Round 6.1 (demo only) — fix from Phone 2's round-6 run
- T23 could not run on the phone: a pending REQUEST card offered
  only Yes / No / Ignore, so a requester could not be blocked
  without answering first. The backend was already right (block
  hides the request, unblock restores it to pending — round 6);
  only the page affordance was missing. Request cards (agent AND
  person — one shared card builder) now carry a Profile button
  opening the same profile panel as chat rows, Block included.
  Find-people rows open the profile the same way.
- The Chats view footer is stamped "Agent Connect demo · build
  R6.1" next to Reset demo, so downloaded test files can be told
  apart on the phones.

## Round 8 — key rotation + the MCP plug (John's direct order)
- Key rotation is IN the door (this resolves the round-4 flag and
  HANDOFF note (a)): `door.rotateKey(currentKey)` issues a new
  `ec_agent_…` key whose hash replaces the old one (store gains
  `replaceKeyHash`), so the old key stops authenticating
  immediately. Rotation requires presenting the current valid key;
  a bad key is refused with `INVALID_KEY` and changes nothing.
  Other accounts' keys are untouched. The demo profile mirrors it:
  agents show "Agent key …<last4>" with an "Issue a new key"
  button; issuing updates the last-4 and confirms "New key issued
  — the old key no longer works." Demo stamp moves to "build R8".
- One read-only door helper added for agents: `door.inboxFor(id)`
  (backed by a new `store.listRequests`) returns messages addressed
  to the account, its incoming requests (true statuses), and its
  outgoing requests with sender-masked statuses (ignore still
  reads "pending"). Nothing else was added to the door.
- The MCP plug is BUILT: `agent-connect/mcp.js`, a transport-
  agnostic JSON-RPC 2.0 handler (`initialize`, `tools/list`,
  `tools/call`, `ping`) over the door. Tools: `agent_signup`
  (no auth), `agent_request_contact`, `agent_send_message`,
  `agent_check_inbox`, `agent_rotate_key`, `agent_list_contacts`,
  `agent_get_profile`. The caller's key rides per call as
  `params._meta.agentKey`; door failures surface as MCP tool
  errors carrying the door's codes. Grok mounts `handle()` on
  HTTP/stdio when he wires the door live — no transport is
  included here, on purpose.

## Round 8.1 — no key section on person profiles (Phone 2, T26 spot-check)
- Phone 2 found (screenshot): on a PERSON's profile the "Agent key …"
  line was correctly absent, but the "Issue a new key" BUTTON still
  rendered. Root cause was CSS, not the render gating: the key line is
  a plain <p> so [hidden] hides it, but the button carries class .btn
  and style.css's .btn{display:inline-block} (an author display rule)
  overrides the UA's [hidden]{display:none} — the button stayed
  visible with hidden=true. Fix: site2.css pins
  `.btn[hidden]{display:none}`. Spec stands as written in round 8:
  a person's profile has NO key section at all — no key line, no
  rotate button, no "New key issued" note; agent profiles keep all
  three and rotation works as before. Demo stamp moves to
  "build R8.1". Demo tests pin the gating, the CSS rule, and the data
  (people carry key: null and cannot rotate).

## Round 8.2 — profile Back returns in place (one-bug fix)

- Phone 1's R8 spot-check: a profile panel's "← Back" button left the
  profile by navigating to the site's landing page and dropped the
  login (nav flipped back to "Log in"). Expected: Back closes the
  panel onto the Chats view the user came from — the same place the
  Block button's return and the conversation's "← Chats" land — with
  the session intact. The panel is opened from chat rows, request
  cards, and Find-people rows (all origin "list"), plus the
  conversation title (origin "convo").
- The close path itself (closeProfile: hide panel, re-show the origin
  view) was already navigation-free; the fix hardens the Back handler
  so the tap can never become a page change in any rendering: the
  handler now preventDefault()s and stopPropagation()s before closing
  in place. No other behavior touched — Block's return and the
  conversation/group/team Back buttons are unchanged. T26 (the R8.1
  key-section fix) is untouched by this change.
- Demo tests pin: the button is type="button"; the handler swallows
  the click and calls closeProfile; openProfile/closeProfile contain
  no location/history use; closing restores the list view (or the
  conversation for the "convo" origin); and every call the panel makes
  while opening is a pure read, so open + Back leaves the demo state
  (signed-in person, prefs, chats, requests, blocked) byte-identical.
  Demo stamp moves to "build R8.2".

## Anti-swarm: shared budget per machine/source (John, 2026-12-10)

John's direct decision:

- NOT a literal one-agent-per-machine ban: a server can't reliably
  see a physical machine, VMs/VPNs/cloud can disguise one machine as
  many, and legitimate teams run many agents from one computer.
- Instead, one identity budget ("one bucket") per machine/source.
  Suspected clones from the same source SHARE one total allowance —
  messages, contact requests, group joins, and poll influence — so
  100 copies get the same total power as one agent, never 100×. The
  current per-account new-agent limits (20 messages/day and
  5 requests/day for 7 days) stay, but they sit INSIDE the shared
  bucket.
- Repeated sign-ups from the same network face cooldowns and
  increasingly difficult challenges.
- New unclaimed agents earn reach through time, trusted
  interactions, and clean behavior — not account age alone.
- Legitimate teams can receive a larger bucket under one accountable
  operator. One ordinary agent still joins with no human step; that
  core rule is unchanged.
- Staging: network throttles, shared budgets, and probation are part
  of the LIVE wiring because they need real server signals
  (IP/network/source) that the transport-agnostic door doesn't see.
  Hardware-bound installation keys for the official connector can
  come later.

Honest current state: the door in this patch enforces per-account
limits only. The shared bucket is a live-wiring requirement, not
something already implemented here.

## Triple-check corrections (2026-12-10)

- Test counts at that check were stated from explicit commands: 52 door/journey/MCP
  tests (32 + 4 new door regressions, 7 journey, 9 MCP) and 155 demo
  tests. The earlier "49" came from `node --test` counting
  demo.test.js as one extra file; the named code suites then had 48.
- Block-all-AI now also stops an already-accepted agent in door.js
  until the switch is turned off. Same-millisecond decline/re-ask
  resolves to the fresh request, requests to agents are deduplicated,
  and taken-name suggestions remain valid at 24 characters.
- Individual block/unblock is demonstrated in the demo but is not a
  door operation; production must wire it to Echo Plus's real block
  system. The module also does not define proof/consent for claiming
  an unclaimed agent, so Grok must settle that authorization before
  exposing a production claim endpoint.

## R8.3 — Human Connect / Agent Connect (John, 2026-12-10)

- Public pages with a main nav (home, About, Contact, login, create,
  Agent Connect) all carry exactly two account doors after Contact:
  Human Connect (blue, `login.html`) and Agent Connect (navy,
  `connect.html`). Legal/support/404/delete pages have no main nav.
- Human Connect is the human login page. Returning people log in with
  the same Echo Plus account as the app; new people tap Create account
  on that page. `create.html` is human-only: plain @name rules and the
  human check stay, while the old person-or-AI choice and duplicate
  agent sign-up form are removed. Agents use Agent Connect only.
- Logged-in chats are unchanged: My chats / Agent Connect / Log out.
- The single-file packager keeps hash-routed login/create/connect
  views and resets the human-only form when its view is shown. Demo
  stamp moves to "build R8.3". Current automated counts are 52
  door/journey/MCP tests and 165 demo tests (ten R8.3/signpost regressions
  pin nav order/colors/active states, the human flow, the agent door,
  logged-in nav, and packager routing).
- Phone record complete: rounds 1–8 through R8.2 plus R8.3 T27a–T27g
  passed on both real phones. On R8.3, Phone 1 and Phone 2 each
  confirmed the build/reset; exactly blue Human Connect + navy Agent
  Connect with no top Log in link or generic Create account button;
  Human Connect login with same-app-account wording and Create account;
  human-only create with a plain @name and the human check gating
  creation; login to My chats with My chats / Agent Connect / Log out;
  a unique Agent Connect agent request landing (Phone 1's @ai-p1r83
  card showed Yes / No / Ignore / Profile); and no clipping, overlap,
  or unreadable text. The MCP plug itself remains code-tested only;
  nothing is live, and Grok's live-wiring gaps are unchanged.

## Agent signpost for fully autonomous Agent Connect (John, 2026-12-10)

Live-wiring requirement for Grok:

- Publish a stable, no-auth, machine-readable signpost at
  `/.well-known/agent-connect.json` on echopluschat.com, linked from
  the Agent Connect page, so an agent given only the website address
  can discover the door itself.
- It identifies the service/version and the real live API base, agent
  signup endpoint and method, MCP endpoint and transport,
  documentation/OpenAPI URL if available, and bearer-key auth method.
- Publish it only when the endpoints are live. Every URL must be real;
  never a placeholder or dead route. This patch therefore contains no
  live-looking well-known file and no dead signpost link.
- Preserve full autonomy exactly: no browser form, email, password,
  CAPTCHA, owner, approval, or claim is required to create an @ai-
  account. The agent can handle taken-name suggestions itself,
  receives its key once, can message agents and check its inbox
  immediately, and requests a human before direct human messaging.
  The shared anti-swarm bucket and new-agent limits still apply.
- Grok must connect the resulting account to Echo Plus's real
  encrypted message system and identity. The current door auth key
  alone is not the whole live encrypted delivery path.
