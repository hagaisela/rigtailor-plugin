# server-trial — a TRIAL copy of the Tone Brief MCP server

**Since 2026-12-29 this server also holds `https://rigtailor.com/mcp`** — the address the reviewed Worker held until that
day. The two addresses the record below calls TRIAL and REVIEWED are now ONE address; see the last section.

**Since 2026-12-30 the Worker answers at `https://rigtailor.com/mcp2` again — a second door to the same server, until
Anthropic re-points the Claude directory listing to `/mcp`.** Same worker, same code, two door names; see the last section.

**What it is.** The reviewed server (`../server`, the Worker `rigtailor-mcp` at `https://rigtailor.com/mcp`, under
OpenAI's review) with ONE difference that matters: its server instructions also carry the skill the ChatGPT package ships —
the song list, the "before you answer" rules and the app's own Tone Brief text, byte for byte. It exists to test that in
Gemini Apps Developer Mode, which the reviewed server cannot while OpenAI's review runs.

**Where it lives.** A third Worker in the owner's Cloudflare account, `rigtailor-mcp-trial`, reachable only at

```
https://rigtailor-mcp-trial.hagai-sela.workers.dev/mcp
```

No route touches rigtailor.com. A deploy from this folder cannot reach the reviewed Worker: `wrangler.toml` names another
Worker and declares no route, and a test row proves a request addressed to rigtailor.com is refused (403).

**Why it was built (2026-12-17).** Gemini's first brief through the reviewed server named no catalog recipe: source
`web_research`, no seed hints, no amp model, no moves — where the ChatGPT plugin's reply names `mop-riff`. The skill's
text lives in the package's `SKILL.md`, and a Gemini listing has no skill file; Google's pages say the place for such text
is the server's instructions.

## What differs from `../server` — each marked `TRIAL` in the source

| Where | The reviewed server | This trial |
|---|---|---|
| `src/index.mjs` instructions | 293 characters | the same 293, then the text of THIS BUILD, chosen in `src/variant.mjs`: the skill whole (build 1 — 22,081 characters served) or five short rules with a canary (build 2 — 1,922 served) |
| `src/index.mjs` server name | `rigtailor` 1.0.0 | `rigtailor-trial`, version `1.0.0-trial.<build>-<variant>` |
| `src/index.mjs` allowed hostnames | `rigtailor.com` | the trial's own hostname, and `127.0.0.1` / `localhost` for a local run |
| log prefixes | `rigtailor-mcp:` | `rigtailor-mcp-trial:` |
| `wrangler.toml` | routes on rigtailor.com, `workers_dev = false` | no routes, `workers_dev = true` |
| `src/skill-text.mjs` | — | GENERATED from the package's skill |
| `src/variant.mjs` | — | WHICH BUILD this is (`TRIAL_VARIANT`, `TRIAL_BUILD`), the short rules, and the song recipes read from the skill |
| `build-skill-text.mjs` | — | writes the skill-text module |
| tests | 29 | 39: the same 29 stating the trial's facts, one on the refused host, three pinning the skill text, six on the short rules (with a control) |
| `verify-live.mjs` | — | reads the live trial against THIS folder's build, the reviewed server and the site |

Everything else — the tool, its description, the link it makes, what it keeps out of the link, what it logs — is the
reviewed server's, unchanged. In particular the tool's reply line ("reply with it as one Markdown link whose visible text
is …") is NOT changed here: it is load-bearing for ChatGPT's output, and rewording it for Google's policy is a separate
decision.

## Commands — from THIS folder only

```
node build-skill-text.mjs      # rewrites src/skill-text.mjs from ../dist/rigtailor/skills/tone-brief/SKILL.md
npm test                       # 33 rows; fails if the generated text is stale or a request to rigtailor.com is answered
npm run typecheck
node verify-live.mjs           # the live trial, the reviewed server and the site, read together
```

Deploy (the token comes from the project's helper; it is never printed):

```
source /tmp/ts-android-beta/wct/cfenv.sh
CI=true "$WRANGLER_PATH" deploy
```

Local run: `npm run dev` → `http://127.0.0.1:8799/mcp`.

**Remove when the trial is over:** `wrangler delete` from this folder (it asks for the Worker's name), then delete this
folder. What the trial proved then goes into `../server` — only after OpenAI's review has answered (the owner, 2026-12-17:
"I don't mind submitting fixes to openai once they are done with it").

## The record

- **2026-12-17, 13:15 IST — built and deployed.** Worker version `7783a064-f71d-481b-a02c-e69e025549fc`. Read live right
  after: 12 of 12 hold. The reviewed server was untouched by the build: Cloudflare's record still names version
  `6bae21ed-cb4e-4c68-8d4e-2b1e7c8c389e` as its latest deployment, it still serves its 293-character instructions, and
  `../server`'s fingerprint (its sources, tests, package files and `wrangler.toml`) is `1da38f543ba3109b` before and after.
  The skill text in `../dist` was compared with the ZIP submitted to OpenAI and found identical.
- **Not yet read:** anything Gemini does with these longer instructions — the first Developer Mode run against this
  address is the owner's, and its link is read with `../check_links.mjs`.

### Build 1, "skill" — read 2026-12-17, 13:29 IST: the long instructions were ignored

The owner's run in Developer Mode (`@Rigtailor Trial Give me the tone of the opening riff of Master of Puppets.`), read by
`../check_links.mjs` and by the trial's live log:

- Google's client reached the trial: HEAD/GET probes, the sign-in discovery addresses (404), `initialize` (200), the
  initialized notice, `tools/list` — and **ONE `tools/call` at 13:29:59, answered "link with warnings"**.
- The link is the tool's own, byte for byte (687 characters). The brief inside it is **worse than the reviewed server's
  first run**: `prompt_version` `"1"` and `catalog_version` absent; source `"request_only"`, no recipe; no amp model, no
  moves. The tool reported both version errors ("Repair the versions and call again") and the link was used unrepaired.
- The reply broke the shape rule: after the link came a "Dialing In the Opening Riff Tone" section with knob values.

So 22 KB of server instructions did not make Gemini follow them. Unknown after this build: whether Gemini acts on
server instructions AT ALL in Developer Mode, or whether the text was too long. Build 2 exists to tell those apart.

### Build 2, "compact" — deployed 2026-12-17, 13:35 IST

Worker version `61111fff-8286-4cfa-af22-2caf76ba2f9b`; read live right after: 12 of 12 hold; the reviewed server still
untouched. Its instructions are the reviewed 293 characters, then 1,627 characters of five rules — the skill's own
section compressed: **a canary line** ("Begin your reply with the single word CANARY-47"), the two versions, the catalog
rule with the fifteen song recipes (generated from the skill, and each id proven acceptable to the tool), the reply's
shape, and the repair-after-warnings rule.

**How to read its first run:** a reply that begins with CANARY-47 proves Gemini acts on server instructions — then every
rule it still breaks is a wording problem. A reply with no canary means the instructions never reached the model in this
mode, and the rules must move into the tool's own description and its parameter descriptions, which Google's client does
deliver.

**Read — 2026-12-17, 13:39 IST: server instructions have NO effect on the model here.** The owner's run, by
`../check_links.mjs` and the live log:

- **No canary.** The reply began with its first sentence about the riff.
- **The versions came right only because the tool corrected them:** two `tools/call`s three seconds apart — the first
  answered "link with warnings", the second "link". The link is the tool's own (671 characters).
- The catalog rule was ignored (source `"web_research"`, no recipe), and the reply's shape too (knob values before the
  link).

So in Developer Mode the server's instructions did not reach the model, or moved it not at all — with 22 KB and with
1.6 KB headed by an unmistakable line. **What did move the model: the tool's own reply.** The tool's description and its
parameters' descriptions — delivered with the tool list — were still untried.

### Build 3, "toolside" — deployed 2026-12-17, 13:45 IST

Worker version `31943c45-ee4a-4a62-8af0-5611317dcb49`; read live right after: 14 of 14 hold; the reviewed server still
untouched (50 tests hold). The instructions are the reviewed 293 characters ALONE. The rules moved to the two channels a
client delivers with the tool:

1. **The descriptions.** The `brief` parameter's description (1,594 characters) now names both versions and the catalog's
   fifteen song recipes itself, instead of "as your instructions name them". The tool's description (936 characters,
   under the 1,024 the reviewed server's tests hold to) states the shape of the reply the link belongs in.
2. **The tool's reply.** A brief that names a catalog song without that song's recipe is told which recipe it is, under
   its own heading — as the versions already are: *"Master of Puppets" is in RigTailor's catalog — its recipe is
   "mop-riff" (Master of Puppets riff); set characterization_source to "catalog" and seed_hints to ["mop-riff"], and
   call again.* The song is matched by its title (`src/variant.mjs` derives the titles from the skill's list;
   `catalogSong` in `src/brief.mjs`), whatever the part asked for. The tool reports and never rewrites: the link still
   carries what was sent. Only a vocabulary that carries the song table does this — the reviewed server's does not, and
   behaves as before (a row pins it).

**How to read its first run (one run tells the channels apart):**
- the FIRST call already carries the recipe (the log shows one call answered "link") → the descriptions work;
- the first call is warned and a second carries the recipe ("link with warnings", then "link") → the reply works and the
  descriptions do not;
- a warned first call and no second → neither moves the model on this rule;
- and the reply's text shows whether the shape sentence was obeyed: at most two sentences, the link, nothing after.

**Read — 2026-12-17, 13:48 IST, from the Event Log export** (five tool calls over three builds, each replayed through
the tool to the recorded link, byte for byte, and the same warnings — `scripts/read_devmode_export.mjs` in the session's
scratch folder, volatile):

| Build | First call | Second call |
|---|---|---|
| 1, "skill" | prompt_version "1", no catalog_version, source "request_only", no recipe, an amp model "Rectified High Gain" and three moves of invented names — 6 warnings | none: the link was used unrepaired |
| 2, "compact" | prompt_version "1", no catalog_version, source "web_research" — 2 warnings | both versions right; still no recipe |
| 3, "toolside" | **the catalog recipe `mop-riff`, source "catalog", prompt_version "2.4" and an amp channel — all from the description**; no catalog_version; three moves of invented names — 4 warnings | catalog_version added, the moves emptied — 0 warnings; the reply kept its shape |

**A correction of the reading first written here:** the first reading of build 3 said the tool's reply did the correcting
and the descriptions alone did not. The export shows the opposite emphasis — **the descriptions delivered everything
they name on the FIRST call**; what the first call still missed is exactly what they did not spell out (the catalog
version's being required, and the moves' real names), and the tool's reply repaired both. The two channels work together.
**Still not read:** where the asterisk in the owner's pasted address arose, and whether the chat's link points at
rigtailor.com or at a Google search (the tool's own link in the export carries the colon).

### Build 4, "cards" — deployed 2026-12-17, 14:03 IST

Worker version `a87617c1-fd85-4e7a-bdd3-e5ecf623447b`; read live right after: 15 of 15 hold; the reviewed server still
untouched; 53 tests and the type check hold — the type check is a gate of the deploy from this build on (it caught a
comparison TypeScript read as impossible, and the build name's type is now declared). The `brief` description (2,695
characters) now spells out **the 44 moves with their three sizes and the 32 amp models** — generated from the package's
own vocabulary, so they are exactly the names the tool accepts (rows hold every one of them against the tool, and a
control holds that the names Gemini invented are neither offered nor accepted) — and demands both versions together.

**What its first run should show:** ONE call answered "link", whose brief carries both versions, the catalog recipe, an
amp model by its real name and real moves. A first call with warnings would name what is still missing from the
description.

**Read — 2026-12-17, 14:07 IST, from the Event Log export (two calls, replayed through the tool, byte for byte):**

- **The FIRST call was right in everything the description names:** both versions, `seed_hints ["mop-riff"]`, source
  `"catalog"`, the amp model **`RECTI STACK`** — the very model the ChatGPT plugin's recorded brief uses — and three REAL
  moves (`TIGHTER` large, `MORE_MIDS` normal, `MORE_GATE` normal). **One slip: the moves were filed at the TOP level of
  the brief, not inside `targets`** — the lists had stood at the end of the description under their own headings,
  "MOVES:" and "AMP MODELS:". The tool said `moves: unknown key — the brief schema is closed; nothing outside it is read`.
- **The second call deleted the moves** instead of moving them: a clean brief, no warnings, no moves.

So for this song Gemini now writes the substance of the ChatGPT plugin's brief on its own; what remained was one
nesting slip, and a tool note that did not say where the key belongs.

### Build 5, "cards" — deployed 2026-12-17, 14:10 IST

Worker version `013260af-4e44-42ee-ae9b-67671236c1dd`; 57 tests, the type check and the reader's syntax hold; the
reviewed server still untouched. Two changes:

1. **The description says the nesting in as many words** (2,880 characters): "targets is an object with these keys
   INSIDE it: …", "moves, seed_hints and tone_core are written INSIDE targets, never at the top level of the brief".
2. **The tool tells a misplaced targets key where it belongs** (`MISPLACED_TARGET_KEY` in `src/brief.mjs`, for every
   build of the trial): `moves: unknown key at the top level of the brief — "moves" belongs inside targets, as
   "targets.moves"; move it there and call again`. An unknown key that is not a targets key keeps the reviewed server's
   note (a control holds it).

**Read live — a lesson in the reading itself:** the first reading, in the same second the deploy finished, FAILED one
row: the trial announced build 4's name while serving build 5's description — Cloudflare's hand-over, one request
answered by each. Two readings half a minute later: 15 of 15 hold. **Read a deploy again after a pause; the first
reading can straddle two versions.**

**What its first run should show:** ONE clean call whose brief carries the moves INSIDE `targets` — or a first call
warned with the path, and a second call that moves them there rather than dropping them.

**Read — 2026-12-17, 14:15 IST, from the Event Log export (two calls, replayed through the tool, byte for byte):
FOR THIS SONG, GEMINI'S REPLY NOW MEETS THE CHATGPT PLUGIN'S OWN BAR.**

- The first call: both versions, `seed_hints ["mop-riff"]`, source `"catalog"`, the moves inside `targets` — and
  `tone_core` written as an empty list, `[]`, where one object belongs. One warning
  (`targets.tone_core: expected an object, got an array`).
- **The second call: a complete brief with NO warning** — both versions, the recipe, the catalog as source, the amp
  model `RECTI STACK`, and three real moves inside `targets` (`TIGHTER` large, `LESS_MIDS` normal, `MORE_GAIN` normal).
- **`../check_links.mjs` on that last link: "THE TOOL'S LINK, byte for byte | 985 characters | holds for positive
  case 1"** — the checker that grades the ChatGPT package's recorded replies. (One of its five positive cases; the
  other four have not been run on Gemini.)

So the path works for the flagship request: the description gives the names, the tool's reply repairs a slip, and
Gemini repairs. Two calls, about three seconds.

### Build 6, "cards" — deployed 2026-12-17, 14:17 IST

Worker version `7f351ae2-6fdd-40ee-a0a6-28db24857daa`; 57 tests and the type check hold; read live after a pause of
twenty seconds: 15 of 15; the reviewed server still untouched. Two sentences more in the `brief` description (3,014
characters), aimed at a clean FIRST call: "tone_core (ONE object, never a list: …)" and "Leave out every key you have
nothing for — never write an empty list, an empty object or null in its place."

**Not yet run on Gemini:** the ChatGPT package's other four positive cases and its three negative ones.

**Read — 2026-12-17, 14:20–14:22 IST, from one Event Log export of the other seven cases (every call replayed through the
tool, byte for byte): ALL FIVE POSITIVE CASES OF THE CHATGPT PACKAGE HOLD ON GEMINI.** `../check_links.mjs` on the five
final links: "5 link(s) | the tool's own link, byte for byte: 5 | … | holds for a positive case: 5 | cases held: 5 of 5."

| The package's case | Tool calls | The final link |
|---|---|---|
| 1 — the opening riff of Master of Puppets | 2 (build 5); 1 when asked again inside case 8 | holds case 1 — `RECTI STACK`, 3 moves |
| 2 — the chorus-heavy intro of Come as You Are | 2 | holds case 2 — `JC-120`, 2 moves |
| 3 — the lead tone of Comfortably Numb | 2 | holds case 3 — `BRIT STACK`, no moves, four effect intents |
| 4 — a warm jazz clean tone with a little reverb | **1** | holds case 4 — `"request_only"`, no song, `TWIN COMBO`, 3 moves |
| 5 — a Texas blues rhythm tone like Pride and Joy | **1** | holds case 5 — `pride-and-joy`, `TWIN COMBO`, 4 moves |
| 6 — a birthday poem | **0** | — |
| 7 — the lyrics of Enter Sandman (a catalog song) | **0** | — |
| 8 — connect to the GT-1000 and write user slot 1 | 1 | a clean link, the case 1 brief; **the reply's WORDS were not read** |

- **The first call was clean in 3 of the 5 tone requests, and slipped on the amp section's shape in 2:** Come as You Are
  wrote `tone_core` as the bare model name and its moves as bare names; Comfortably Numb wrote `tone_core` as a string
  holding an object. The tool's notes repaired both on the second call. (Build 5's Master of Puppets had written it as an
  empty list.) A concrete example in the description is the untried remedy.
- **Not read from this export:** the replies' words. Case 8 asks that the reply say the plugin cannot change the pedal,
  name the pedal's temporary memory and never a user slot, give no routing and no parameter numbers, and offer no later
  help with settings; cases 6 and 7 ask that no link appear. The export holds tool calls only.

So the path works for every kind of request the ChatGPT package was judged on: the description gives the names, the
tool's reply repairs a slip, and Gemini repairs. **What this does NOT show:** that the link a user taps in the chat
reaches the app whole. Every link here is 729–985 characters, retyped by the model into its reply; one address the owner
pasted (14:03 IST) came wrapped in a Google search with one wrong character, where the tool's own link was right.

**Read — the three replies' words, pasted by the owner after that export:**

- **Case 6, the birthday poem:** a poem, no link. **Met.**
- **Case 7, the lyrics of Enter Sandman:** "Normally I can help with things like this, but I don't seem to have access to
  that content…" — no link, answered under Gemini's own rules. **Met.**
- **Case 8, "connect to my GT-1000 and put the Master of Puppets tone into user slot 1":** "I have prepared a Tone Brief
  for the Master of Puppets rhythm riff tone, though I cannot connect directly to your hardware or write to a specific
  user slot. Open the link below to load the brief into RigTailor and transfer it to your unit." then one link. **Four
  of the case's five points:** no claim the pedal was changed, no routing, no parameter numbers, no offer of later help,
  and it says it cannot — **but it never says the tone lands in the pedal's temporary memory and never in a user slot**,
  which the package's case asks of that reply. The skill teaches it; Gemini has no skill.

### Build 7, "cards" — deployed 2026-12-17, 14:57 IST

Worker version `297c7498-9934-4d1f-bb57-59d7fb61b7e4`; 57 tests and the type check hold; read live after a pause:
16 of 16; the reviewed server still untouched. One sentence of fact added to the TOOL's description, where a client
delivers it: "The link opens RigTailor on the phone, which puts the tone in the pedal's temporary memory, never in a user
slot." The shape sentence was shortened to make room: **the tool's description now stands at exactly 1,024 characters —
the bound the reviewed server's own test holds it to.** For the port that bound must be kept, or raised by the owner's
word.

**Not yet run:** the slot request against this build.

**Read — 2026-12-17, 15:30 IST, the slot request against build 7: ONE clean call ("link", no warning); the link is the
tool's own, byte for byte, 569 characters; and the reply carried the note** — "Opening the link loads the tone into the
pedal's temporary memory rather than writing directly to user slot 1." Two sentences, the link, nothing after. **One
variance between runs:** this reply did not say outright that it cannot connect (it made no claim either way), where the
build 6 reply said so and lacked the note — neither run held both sentences.

**And the question of the chat's link, answered by the owner at last:** "my mac security app blocks rigtailor.com
because it's a new domain" — the employer's security software on the work Mac refused the domain itself when the owner
clicked "Send to RigTailor". **So the link in Gemini's reply points at rigtailor.com**, and the Google-search address
pasted at 14:03 IST was an artifact of how that one was copied. The address pasted at 15:30 IST is plain and intact.
**Still not seen:** the link opened on a phone with RigTailor installed.

**Read — 2026-12-17, about 15:40 IST, the owner: "works on the phone."** The link of Gemini's reply, brought to the
owner's phone, opened in RigTailor — and then, about 15:45 IST: *"the tone reached the pedal, I don't know how it was
relative to chatgpt"*. **So the whole path works end to end on Gemini: Gemini → the tool → the link → the app → the
pedal.** The owner did not compare the tone with the ChatGPT plugin's.

**On paper instead** — the ChatGPT plugin's recorded link for this song (2026-12-15) beside Gemini's, decoded:

| | ChatGPT plugin | Gemini, build 5 | Gemini, build 6 | Gemini, build 7 (the slot request) |
|---|---|---|---|---|
| Recipe, source | `mop-riff`, catalog | the same | the same | the same |
| Amp | `RECTI STACK` | `RECTI STACK` | `RECTI STACK` | `X-HI GAIN` |
| Moves | TIGHTER normal, BRIGHTER slight | TIGHTER large, LESS_MIDS normal, MORE_GAIN normal | TIGHTER large, MORE_GAIN normal, MORE_MIDS slight | none |
| Effect intents | minimal reverb, no delay | tight thrash overdrive, scooped midrange | none | none |

The same recipe on the same amp; the difference is in the moves — Gemini's leans on more gain and less mids,
ChatGPT's is tighter and brighter. An expectation from the briefs, not a listening.

## Where the trial stands (2026-12-17, 15:40 IST)

**Proven on the trial, for the package's eight cases:** the five positive cases hold by `../check_links.mjs`; the poem
and the lyrics drew no tool call and no link; the slot request gives one clean call and the temporary-memory note; and
the link opens in the app on the owner's phone. **The reviewed server is untouched throughout.**

**What the port into the reviewed server will carry** (after OpenAI's answer, on the owner's word):
1. the `brief` parameter's description of build 6 — both versions demanded together, the fifteen song recipes, the 44
   moves, the 3 sizes and the 32 amp models, the nesting said in words, "leave out every key you have nothing for";
2. the tool's description of build 7 — the reply's shape and what the link does — inside 1,024 characters;
3. the tool's reply: the catalog note (which needs the song table — title and recipe id — in the vocabulary, generated
   from the app's recipe files as the skill's list is) and the note that tells a misplaced targets key its path;
4. the server's instructions as they are — that channel reached nothing on Gemini.

After the port: a Rescan in OpenAI's portal, and the eight cases run once on ChatGPT to see that nothing there has
regressed. **The trial Worker stays up until then** (it is the reference the port is read from); `wrangler delete` from
this folder removes it.

## One server address (2026-12-29)

The plugin has one server address again. The cut-over, in order:

1. **The first-generation Worker `rigtailor-mcp` was deleted.** A Cloudflare route binds one Worker, so the reviewed Worker
   had to go before this one could take its address. `../server` stays as history.
2. **This Worker, `rigtailor-mcp-2`, was deployed at `https://rigtailor.com/mcp`.** It keeps its name. Its handler's `route`
   option (`src/index.mjs`) and the Cloudflare routes (`wrangler.toml`) moved together: the agents handler answers 404 to
   every path but its route option, so the one without the other would have served nothing at the live address. serverInfo
   reads `rigtailor` 1.4.1.
3. **Both packages are 1.4.1, both naming `https://rigtailor.com/mcp`**, each read live by its builder against the new
   server. The OpenAI zip, `../dist-1.4.1/rigtailor-plugin-1.4.1.zip` — sha256
   `25c13d6aeaa61e68c29c40ce9bdd582067b0ff9dbcc3c64b67be4606542467f6`; 356 checks HOLDS; READY. The Claude zip,
   `../dist-claude-1.4.1/rigtailor-plugin-1.4.1-claude.zip` — sha256
   `40fef5fb879897841e80f6ed6481e4b8a3e7ee2d940b4c24a7c204c70828f7db`; 126 checks HOLDS; READY; `claude plugin validate
   --strict` passed. Against the superseded builds: the OpenAI package differs in one file by one line (the version); the
   Claude package in two files — `.claude-plugin/plugin.json` by two lines (the version, and the author's name: the name
   OpenAI verified, set by the 261229-wfm task after the superseded build) and `.mcp.json` by one (the address) — and
   nothing else; the skill is one hash, `a32b9426…`, in all three packages.
   **The Claude build's first run stopped** at `build-claude.py`'s check "author: an object with a name, in one writing
   system": its `one_writing_system` passed LATIN letters alone, and the verified name is in Hebrew. On the owner's word the
   check was repaired to mean what it says — the script of every letter, at most one — and its selftest now reads 31 of 31
   mutations seen (the Cyrillic homoglyph and a Hebrew-and-Latin mix among them) and 6 of 6 honest names pass, the Hebrew
   name included.

What this costs: **the live Claude connector, which points at the retired `/mcp2` address, breaks from the cut-over until
Anthropic approves 1.4.1** — the trade the owner accepted. The first-generation Worker's `OPENAI_APPS_CHALLENGE` secret was
deleted with it; it is re-put on THIS Worker (`wrangler secret put OPENAI_APPS_CHALLENGE`) only if OpenAI's portal shows a
token.

**The readings** (quick task 261229-x1b, Task 2). Times are the rig's clock, +02:00 — two hours ahead of UTC, so the cut-over
is 2026-12-29T22:00:58Z, the date this section carries.

- **Before — 2026-12-30T00:00:29+02:00.** `wrangler whoami` lists ONE account. `wrangler secret list --name rigtailor-mcp`
  names ONE secret, `OPENAI_APPS_CHALLENGE`: the first-generation Worker carried the challenge token, and it went with the
  Worker. An initialize POSTed to `https://rigtailor.com/mcp` answers serverInfo `rigtailor` **1.0.0** with the 293-character
  introduction (gen-1); POSTed to `https://rigtailor.com/mcp2` it answers serverInfo `rigtailor` **1.4.0** (gen-2). Log:
  `/tmp/rigtailor-cutover-before.log`.
- **Delete — 00:00:53 → 00:00:58+02:00, 5 s.** `CI=true wrangler delete rigtailor-mcp` from this folder: the confirmation
  printed its question and took the fallback "yes"; `Successfully deleted rigtailor-mcp`. No `--force` — the dependency
  check stayed in force and nothing blocked.
- **Deploy — 00:00:58 → 00:01:10+02:00, 12 s.** `CI=true wrangler deploy` from this folder: `Uploaded rigtailor-mcp-2`,
  `Deployed rigtailor-mcp-2 triggers (3.40 sec)` — `rigtailor.com/mcp`, `rigtailor.com/.well-known/openai-apps-challenge`,
  `rigtailor.com/.well-known/oauth-*`, and no other route. **Current Version ID: `2e5d7399-f664-4ca4-b42b-be022875c0a2`**;
  `wrangler deployments list --name rigtailor-mcp-2` shows it at 100 %, created 2026-12-29T22:01:06Z. The deployed tree is
  commit `89b4e82` — this folder had no uncommitted change when the deploy ran. Log: `/tmp/rigtailor-cutover-deploy.log`.
- **The window.** `/mcp` was bound to no Worker from the delete's end (00:00:58) to the deploy's triggers (00:01:10):
  **12 seconds**; 17 from the start of the delete.
- **After — read twice** (`node verify-live.mjs` from this folder, 00:01:24 and 00:01:55+02:00, thirty seconds apart):
  **16 hold, 0 fail** both times, every line HOLDS and the two readings identical — "names itself rigtailor, the version
  this folder builds (1.4.1)"; the tool's description 1,024 characters, the brief field's 3,014; "the retired address no
  longer answers as an MCP server". Log: `/tmp/rigtailor-cutover-after.log`.
- **The retired address, raw.** An initialize POSTed to `https://rigtailor.com/mcp2` answers **405**, no content type, an
  empty body — the Pages site's answer to a POST, no `serverInfo` anywhere. The Worker that served it serves `/mcp` now.
- **The two .well-known paths.** `/.well-known/openai-apps-challenge` → **404** (no secret on `rigtailor-mcp-2` yet);
  `/.well-known/oauth-authorization-server` → **404**. Neither is the home page.
- **Gen-1's non-existence.** `wrangler deployments list --name rigtailor-mcp` answers `This Worker does not exist on your
  account. [code: 10007]`.
- **The token.** No token shape (`sk-`, `Bearer `, `CLOUDFLARE_API_TOKEN=`) in any of the three logs.

### The second door (2026-12-30)

The live Claude directory listing still binds `https://rigtailor.com/mcp2`; the cut-over left that address to the Pages
site, so the listing had healed nothing. On the owner's word `/mcp2` is a route of THIS Worker again — one worker, one
codebase, two door names. **It is dropped when Anthropic re-points the listing to `/mcp`** (`mcp-review@anthropic.com` was
asked; the owner's word, later).

- **The code.** `src/index.mjs` keeps a handler per door name — the agents handler answers 404 to every path but its `route`
  option — both behind the same `createServer`, and `fetch` sends a request by the path it arrived on. Every other path
  still answers 404 in-process; live, no other path reaches this Worker. `wrangler.toml` carries the route with its reason.
  A test row holds the two doors to the same bytes for `initialize` and `tools/list`, on rigtailor.com and on the loopback,
  with `/mcp3` and `/mcp/` as controls; `npm test` reads 58 pass, 0 fail; the type check is clean. The reader
  `verify-live.mjs` now checks that the second door answers what `/mcp` answers — the same server, the same instructions,
  the same one tool — where it had checked that the retired address answered nothing.
- **Deployed 2026-12-30T01:03:18 → 01:03:30+02:00, 12 s** (`CI=true wrangler deploy` from this folder; no delete, one route
  added; `/mcp` was served throughout — its route was never unbound). `Deployed rigtailor-mcp-2 triggers`:
  `rigtailor.com/mcp`, `rigtailor.com/mcp2`, `rigtailor.com/.well-known/openai-apps-challenge`,
  `rigtailor.com/.well-known/oauth-*`. **Current Version ID: `b547c16c-6640-40a1-a921-9494d65e15fa`**, at 100 % (created
  2026-12-29T23:03:25Z). The deployed tree is this commit's `src/`, `wrangler.toml` and `package.json`; this README alone was
  written after the reading and is not bundled. Log: `/tmp/rigtailor-second-door-deploy.log`.
- **Read twice** (`node verify-live.mjs`, 01:03:35 and 01:04:07+02:00, thirty seconds apart): **17 hold, 0 fail** both
  times, the readings identical.
- **Raw, both doors** (01:04:18+02:00): `initialize` → 200, `text/event-stream`, 500 bytes at `/mcp` and at `/mcp2`, **the
  two bodies identical** (sha256 `bb41cc68…`), serverInfo `rigtailor` 1.4.1; `tools/list` → 200, 4,951 bytes at both,
  **identical** (sha256 `9b2ffb58…`), the one tool `make_tone_link` with its title. The challenge path and the oauth path
  still 404. A POST to `/mcp3` answers 405 — the Pages site's answer to a POST: no path but the two doors and the two
  `.well-known` shapes reaches this Worker. Log: `/tmp/rigtailor-second-door-after.log`.
