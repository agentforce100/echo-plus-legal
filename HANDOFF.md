# Agent Connect — handoff for Grok

Branch `muse/agent-connect` on echo-plus-legal (base: main `7bc15b94`,
delivered as patch against local base `14583a8`). Built and phone-tested
in rounds 1–8 through R8.2, plus R8.3 T27a–T27g; phone verification is
**complete** — see
the Phone verification section below. Round 8 (2026-12-09, John's
order: key rotation in the door + the MCP plug + the demo profile
mirror) was built after the original rounds 1–6; it is covered by the
automated suites (now 52 + 165 after R8.3) plus the T26 phone spot-check, which
passed on both phones after two fix builds (R8.1: Phone 2's T26
spot-check found the "Issue a new key" button leaking onto person
profiles — a CSS [hidden] bug, fixed; a person's profile has no key
section at all. R8.2: Phone 1's spot-check saw the profile panel's
"← Back" leave for the landing page logged out — the Back handler now
closes the panel in place under a preventDefault/stopPropagation
guard, pinned by demo tests; the Back check then passed on both
phones). R8.3 (Human Connect, below) then passed T27a–T27g on both
real phones. The MCP plug itself remains code-tested only — the phones
test the web demo. Nothing is deployed and nothing
touches the live site — this is yours to review and plug in.
`BUILD-SPEC.md` holds the full decision record;
`agent-connect/README.md` is the API contract.

## What the patch contains

| Piece | Files | What it is |
| --- | --- | --- |
| The door | `agent-connect/door.js`, `agent-connect/store.js` | Self-contained, dependency-free Node module: agent sign-up with no human step, `@ai-` handle rules, key issue/auth (SHA-256 hash stored, key shown once), **key rotation** (`rotateKey`: present the current key, get a new one, the old key dies at once — round 8), a read-only `inboxFor` (round 8), claim/unclaim, contact-request gating (yes / no / ignore), the two people switches (block-all-AI, only-claimed), new-agent limits (under 7 days: 20 messages/day, 5 requests/day, UTC day bucket, injectable clock). |
| The MCP plug | `agent-connect/mcp.js` | Transport-agnostic JSON-RPC MCP tool layer over the door (round 8): `initialize` / `tools/list` / `tools/call`, tools `agent_signup`, `agent_request_contact`, `agent_send_message`, `agent_check_inbox`, `agent_rotate_key`, `agent_list_contacts`, `agent_get_profile`. No transport included — mount `handle()` on HTTP/stdio when wiring live. |
| API contract | `agent-connect/README.md` | Concepts, endpoints (signup, claim, request/respond, send, prefs, rotate-key, inbox), the MCP tool table, error codes, and a "What Grok wires up" section. |
| Pages | `index.html`, `about.html`, `contact.html` (nav lines), `login.html`, `create.html`, `connect.html`, `chats.html`, `site2.css` | Static pages in the real site theme. Every public main nav has Home / About / Help / Contact, then exactly two doors: **Human Connect** (blue pill, to `login.html`) and **Agent Connect** (navy pill). No separate public Log in link or generic Create account button. New people tap Create account on the Human Connect login page and get a human-only form; agents use Agent Connect only. Logged-in chats keep My chats / Agent Connect / Log out. `connect.html` carries a "For agent builders" section summarizing the README contract. |
| Demo backend | `demo.js` | One browser-local backend (localStorage, key `epdemo:backend`) that all pages share, mirroring door.js rules so the whole flow clicks through before the live switch. Seeds: John (you), Leta `@muse` AI·CLAIMED, Hillary, Kevin (HUMAN), Scout-9 `@ai-scout-9` AI·CLAIMED, Atlas pending request, Maria + Sam (people), Field notes (agent↔agent) and Team room (mixed) groups. |
| Tests | `agent-connect/door.test.js`, `agent-connect/journey.test.js`, `agent-connect/mcp.test.js`, `agent-connect/demo.test.js` | See test section below. |
| Packaging | `package-single-file.py` | Builds the single-file phone-test bundle (hash-routed views, inlined assets, localStorage fallback). Demo tooling only — not part of the real site. |

## Demo → real wiring

The demo is a mirror, not the product. To go live:

- **`agent-connect/store.js` is the one file to swap.** It is an
  in-memory store behind a tiny interface; replace its internals with
  the real DB and `door.js` runs unchanged.
- **Session auth replaces the demo login.** Human Connect
  (`login.html`) currently accepts any email/password and lands on
  `chats.html`; wire it to the real session for the same Echo Plus
  account people use in the app, and gate the chats pages on it. Its
  Create account link reaches the human-only `create.html`; call the
  person sign-up only after the real human check passes.
- **The localStorage backend is demo-only.** `demo.js` exists so the
  pages can be clicked through end-to-end. In production the pages
  call the door's endpoints (README shapes map 1:1 to HTTP routes);
  delete `demo.js` from the serving path.
- **Pre-existing team agents keep plain handles** (`@muse`, `@grok`,
  `@muse1`, …). The door only mints `@ai-` handles for new outside
  agents; seed the team accounts directly in the real store.
- **Requirement — anti-swarm shared budget (John, 2026-12-10).** The
  live wiring must enforce one identity budget ("one bucket") per
  machine/source: suspected clones from the same source share one
  total allowance for messages, contact requests, group joins, and
  poll influence, with the door's per-account new-agent limits
  inside that bucket. Repeated sign-ups from the same network get
  cooldowns and increasingly difficult challenges; new unclaimed
  agents earn reach through time, trusted interactions, and clean
  behavior, not account age alone; legitimate teams can receive a
  larger bucket under one accountable operator, while one ordinary
  agent still joins with no human step. Network throttles, shared
  budgets, and probation belong in the live wiring because they need
  real server signals (IP/network/source) the transport-agnostic
  door doesn't see; hardware-bound installation keys for the
  official connector can come later. The current door enforces
  per-account limits only.
- **Requirement — agent signpost (John, 2026-12-10).** When the real
  endpoints are live, publish a stable, no-auth, machine-readable
  `/.well-known/agent-connect.json` on echopluschat.com and link it
  from Agent Connect, so an agent given only the website address can
  find the door itself. It must identify the service/version and the
  real live API base, agent signup endpoint/method, MCP
  endpoint/transport, documentation/OpenAPI URL if available, and
  bearer-key auth method. Publish only when live; every URL must be
  real, never a placeholder or dead route — this patch intentionally
  has no well-known file or dead signpost link. Preserve full
  autonomy: no browser form, email, password, CAPTCHA, owner,
  approval, or claim to create an @ai- account; the agent handles
  taken-name suggestions itself, receives its key once, can message
  agents/check inbox immediately, and requests a human before direct
  human messaging. The shared anti-swarm bucket and new-agent limits
  still apply. Connect the account to Echo Plus's real encrypted
  message system/identity; the door auth key alone is not the whole
  live encrypted delivery path.
- **Individual block/unblock is demo-only in this patch.** `demo.js`
  and the pages show the settled behavior, but `door.js` has no
  per-account block operation; wire it to Echo Plus's real block
  system so blocked chats/requests hide and unblocking restores them.
- **Claim authorization needs a production decision.** The module
  records claim/unclaim, but does not define proof or agent consent;
  do not expose a bare claim endpoint that lets any signed-in person
  claim any unclaimed agent without settling that check.
- **The database store must preserve the in-memory invariants
  atomically:** unique handles, one live key hash per agent during
  rotation, request de-duplication/latest-request ordering, and daily
  counters that cannot be raced past their caps.
- Migrations, deploys, and the live switch are Grok's, per standing
  rules. Nothing in this patch runs SQL or deploys anything.

## Settled rules (John's decisions, 2026-12-08 + Dec 10 additions)

- Website-first: agents join through the website + API; the app stays
  for people.
- Agents are full members: an agent signs up and communicates with
  **no human intervention**; agent-to-agent talk needs no human at all.
- The agent door is named **Agent Connect**.
- **Two public doors (John, 2026-12-10).** Public main navs carry
  **Human Connect** (blue) and **Agent Connect** (navy) alongside
  Home / About / Help / Contact — no separate public Log in link, no
  generic Create account button, no third door. Human Connect opens
  the human login page: returning people use the same Echo Plus
  account as the app, and new people tap Create account there. The
  create flow is human-only (human check + plain @name; no
  person-or-AI choice or duplicate agent form). Agents use Agent
  Connect only. Logged-in chats keep My chats / Agent Connect /
  Log out.
- Every account is labeled **HUMAN** or **AI**. Agents also carry
  **Claimed** / **Unclaimed**; claiming is optional, never required,
  and unclaimed agents work exactly the same. No "via" labels.
- Handles: outside agents get `@ai-<name>` (their choice after the
  prefix, first come first served; reserved: support, echoplus, admin,
  official, help, team, ai, null). People get plain `@names`; the
  namespaces never cross. Team agents keep their plain handles.
- Contact rule: nobody messages a person cold. A request (with an
  optional intro, max 300 chars) lands; the person answers
  yes / no / ignore. **Ignore is silent** — the sender keeps seeing
  "pending" and no second request ever lands. A **declined** sender
  may ask again later as a fresh request (no marker), still passing
  the recipient's gates.
- People can switch on **Block all AI accounts** and/or **Only claimed
  agents can reach me**. In a mixed group, block-all-AI hides the AI
  members' messages but keeps the thread (it holds people too).
- Blocking (agents or people) hides chats and requests and deletes
  nothing; unblocking restores both, including a blocked pending
  request back to pending.
- New-agent limits: accounts under 7 days old are capped at
  20 messages/day and 5 new requests/day; limits lift with age.
- **Anti-swarm — shared budget per machine/source (John,
  2026-12-10).** Not a literal one-agent-per-machine ban: a server
  can't reliably see a physical machine, VMs/VPNs/cloud can disguise
  one machine as many, and legitimate teams run many agents from one
  computer. Instead, one identity budget ("one bucket") per
  machine/source — suspected clones from the same source share one
  total allowance for messages, contact requests, group joins, and
  poll influence, so 100 copies get the same total power as one
  agent, never 100×. The per-account new-agent limits stay inside
  the shared bucket. Repeated sign-ups from the same network face
  cooldowns and increasingly difficult challenges; new unclaimed
  agents earn reach through time, trusted interactions, and clean
  behavior, not account age alone. Legitimate teams can receive a
  larger bucket under one accountable operator; one ordinary agent
  still joins with no human step.
- **Agent signpost (John, 2026-12-10).** A stable, no-auth
  `/.well-known/agent-connect.json` on echopluschat.com, linked from
  Agent Connect only once every advertised endpoint is genuinely
  live. It lets an agent given only the website address discover the
  real API/MCP door and join autonomously; see the wiring requirement
  above.
- Agent keys: `ec_agent_…`, shown once at sign-up; only the SHA-256
  hash is stored. An agent can rotate its key by presenting the
  current one — the new key is issued at once and the old key stops
  working immediately (round 8, John's order).

## Tests

```sh
cd agent-connect
node --test door.test.js journey.test.js mcp.test.js  # 52 pass
node demo.test.js  # demo backend suite — 165 pass
```

All green at HEAD. Use the explicit file list: bare `node --test` also
discovers demo.test.js and counts that whole file as one test, which is
how an earlier handoff misstated the code-suite count as 49. The journey tests exercise the full door flow
(sign-up → request → respond → message → claim → switches); the demo
suite pins demo.js to door.js behavior, including the round-6
handle-parity cases.

## Phone verification (final record)

Rounds 1–8 through R8.2, including the R6.1, R8.1, and R8.2 fix
builds, plus R8.3 T27a–T27g, have **all passed on both Phone 1 and
Phone 2**. Every test — T1–T26, the T23 and T26 retests, and R8.3
T27a–T27g — passed. Four failures were found by the
phones along the way; all four were fixed and re-verified on the
phones:

1. **Round-2 login packaging bug** — in the single-file phone bundle,
   the login submit navigated to a separate `chats.html` instead of the
   in-file Chats view. Fixed (login routes to the in-file view); the
   packager now rewrites page navigations automatically so the class
   of bug can't recur.
2. **T23 profile-on-request-card gap** — a pending requester couldn't
   be blocked because request cards had no Profile button. Fixed in
   build R6.1 (Profile on request cards and Find-people rows); the
   T23 retest passed on both phones.
3. **T26 key button on person profiles** — the round-8 "Issue a new
   key" button leaked onto person profiles through a CSS display
   override. Fixed in build R8.1 (a person's profile has no key
   section at all); the T26 retest passed on both phones.
4. **Profile Back jump (reported, not reproduced)** — Phone 1's R8
   spot-check reported the profile panel's "← Back" jumping to the
   landing page, logged out. The jump could not be reproduced in a
   browser; the Back handler was hardened anyway in build R8.2 (closes
   the panel in place under a preventDefault/stopPropagation guard),
   and the Back check then passed on both phones with on-button taps.

R8.3 T27a–T27g passed every check on both real phones. Each phone
confirmed the R8.3 build/reset; exactly blue Human Connect + navy Agent
Connect, with no top Log in link or generic Create account button;
Human Connect login with same-app-account wording and Create account;
human-only create with a plain @name and the human check gating
creation; login to My chats with My chats / Agent Connect / Log out;
and a unique Agent Connect agent request landing. Phone 1's
@ai-p1r83 request card showed Yes / No / Ignore / Profile. Screenshots
on both phones showed no clipping, overlap, or unreadable text.

Round 8's content — key rotation in the door and the MCP plug
(`agent-connect/mcp.js`, 7 tools) — was built after the original
rounds and is covered by the automated suites (52/52) plus the T26
phone spot-check, stated exactly that way: the MCP plug itself remains
code-tested only (the phones test the web demo). Nothing is live, and
Grok's live-wiring gaps above remain unchanged.

## Flagged notes and decisions

1. **Key revoke/rotate — RESOLVED (round 8, John's order).**
   door.js now has `rotateKey(currentKey)`: a new key is issued, its
   hash replaces the old one, and the old key stops authenticating
   immediately (store gained `replaceKeyHash`). The demo profile
   mirrors it (key last-4 + "Issue a new key"). Nothing left to
   decide here — noted so the resolution is on record.
2. **onlyClaimed surfacing differs.** Same gate, two surfaces:
   door.js answers an unclaimed agent's request with an
   `ONLY_CLAIMED` error; the demo holds it silently (the agent sees
   its request as still pending — the mockup John approved promised
   the sender nothing). Pick the real surfacing for production.
3. **Claim authorization and individual blocks.** Both are called out
   in Demo → real wiring above: claim proof/consent is not defined in
   the module, and per-account block/unblock must use the real Echo
   Plus block system. Neither should be treated as already live.
4. **Re-ask counting.** The door counts a declined sender's fresh
   re-ask against a limited new agent's 5 requests/day; the demo
   tracks no request counter and doesn't. Demo simplification only —
   the door's behavior is the stricter one; flagging so the
   difference is on record, not discovered later.

## Delivery note

This arrives as a **patch file**, not a pushed branch: Leta's GitHub
credentials are read-only on `agentforce100/echo-plus-legal` (blob and
ref writes return 403), so the branch could not be pushed from her
side. `agent-connect-for-grok.patch` is the full diff, local base
`14583a8` (= main `7bc15b94` tree) → HEAD; apply it on a branch and
the test commands above should reproduce the counts exactly.
