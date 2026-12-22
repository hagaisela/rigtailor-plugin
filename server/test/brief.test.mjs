import assert from "node:assert/strict";
import test from "node:test";

import { describe, makeToneLink, toolText } from "../src/brief.mjs";
import vocab from "../src/vocab.js";

// The worked example of the app's own generator prompt (whatever prompt_version the package's vocabulary names — Tone Architect v2.5 at plan 30-04).
const base = () => ({
  rigtailor_brief: "1",
  prompt_version: vocab.prompt_version,
  catalog_version: "2026-12-14",
  intent: {
    song: "Since I've Been Loving You",
    artist: "Led Zeppelin",
    record: "Led Zeppelin III (1970)",
    part: "solo",
    one_liner: "Slow-blues crying lead: neck-pickup warmth, touch-sensitive medium saturation, dark top, long musical sustain",
  },
  knowledge: {
    gear_lore: [
      "Community consensus: Les Paul neck pickup into a cranked 100 W Marshall-type stack",
      "Dynamics matter: guitar volume cleans it up",
      "Sparse warm verb",
    ],
  },
  targets: {
    tone_core: { type: "gt_model", model: "X-CRUNCH" },
    two_section: false,
    seed_hints: ["modded-stack-lead", "blues-crunch"],
    moves: [
      { move: "LESS_GAIN", size: "normal" },
      { move: "DARKER", size: "slight" },
      { move: "MORE_REVERB", size: "slight" },
      { move: "LESS_DELAY", size: "large" },
    ],
    fx_intent: ["reverb: small warm room, low mix", "delay: none"],
  },
});

// What the /tone page does with the link: read the one query parameter.
const specOf = (url) => new URL(url).searchParams.get("spec");

test("a good brief gives a link with no warnings, and the page's own decode returns the brief's essentials", () => {
  const result = makeToneLink(base(), vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.ok(result.url.startsWith("https://rigtailor.com/tone?spec="));
  assert.equal(result.linkCharacters, result.url.length);

  const spec = specOf(result.url);
  const brief = JSON.parse(spec);
  assert.deepEqual(Object.keys(brief), ["rigtailor_brief", "prompt_version", "catalog_version", "intent", "targets"]);
  assert.deepEqual(Object.keys(brief.targets), ["tone_core", "two_section", "seed_hints", "moves", "fx_intent"]);
  assert.deepEqual(brief.intent, base().intent);
  assert.deepEqual(brief.targets, base().targets);
  assert.equal(spec, JSON.stringify(brief), "the spec is one compact line, as the app's rule asks");
  assert.ok(!/%2B|\+/.test(result.url), "spaces ride as %20, never as +");

  // The page re-encodes the spec for the app's custom scheme — that round trip must be lossless.
  assert.equal(decodeURIComponent(encodeURIComponent(spec)), spec);
});

test("lore and evidence never ride the link, and the tool says so", () => {
  const brief = base();
  brief.characterization_source = "web_research";
  brief.evidence = [{ source_url: "https://example.test/a", quote: "he used a fuzz" }];
  const result = makeToneLink(brief, vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.keptOut, [
    "knowledge.gear_lore (3 lines) — lore is context for the chat and never rides the link",
    "evidence (1 citation) — citations are context for the chat and never ride the link",
  ]);
  const decoded = specOf(result.url);
  assert.ok(!decoded.includes("Marshall-type") && !decoded.includes("example.test"));
  assert.equal(JSON.parse(decoded).characterization_source, "web_research");
  assert.ok(toolText(result).includes("Kept out of the link"));
});

test("not a Tone Brief: no sentinel, a sentinel of the wrong type, a sentinel of another version", () => {
  const none = base();
  delete none.rigtailor_brief;
  assert.match(makeToneLink(none, vocab).error, /no "rigtailor_brief" sentinel/);
  const numeric = { ...base(), rigtailor_brief: 1 };
  assert.match(makeToneLink(numeric, vocab).error, /must be the string "1", got the number 1/);
  const future = { ...base(), rigtailor_brief: "2" };
  assert.match(makeToneLink(future, vocab).error, /unsupported Tone Brief major version '2'/);
  assert.equal(makeToneLink("just text", vocab).ok, false);
  assert.equal(makeToneLink(null, vocab).ok, false);
  assert.equal(makeToneLink([base()], vocab).ok, false);
  assert.match(toolText(makeToneLink(none, vocab)), /^No link was made\. /);
});

test("a move survives only when both its words are on the cards; a near-miss in case is accepted", () => {
  const brief = base();
  brief.targets.moves = [
    { move: "FUZZ", size: "normal" },
    { move: "DARKER", size: "huge" },
    { move: "darker ", size: "Slight" },
    { move: "NOT_A_TONE_CHANGE", size: "slight" },
    "LESS_GAIN",
    { move: "TIGHTER" },
  ];
  const result = makeToneLink(brief, vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(specOf(result.url)).targets.moves, [{ move: "DARKER", size: "slight" }]);
  assert.equal(result.warnings.length, 5);
  assert.match(result.warnings[0], /^targets\.moves\[0\]: unknown move "FUZZ" — not in the ToneMove vocabulary/);
  assert.match(result.warnings[1], /^targets\.moves\[1\]: unknown size "huge" — expected one of slight\/normal\/large/);
  assert.match(result.warnings[2], /^targets\.moves\[3\]: unknown move "NOT_A_TONE_CHANGE"/);
  assert.match(result.warnings[3], /^targets\.moves\[4\]: expected a \{move, size\} object, got a string/);
  assert.match(result.warnings[4], /^targets\.moves\[5\]: unknown size "\(missing\)"/);
});

test("moves are capped at six and seed hints at three — the first valid ones win, as in the app", () => {
  const brief = base();
  brief.targets.moves = vocab.moves.slice(0, 7).map((move) => ({ move, size: "normal" }));
  brief.targets.seed_hints = ["jazz-clean", "not-a-recipe", "funk-clean", "blues-crunch", "twang-clean"];
  const result = makeToneLink(brief, vocab);
  const targets = JSON.parse(specOf(result.url)).targets;
  assert.equal(targets.moves.length, vocab.max_moves);
  assert.deepEqual(targets.moves.map((m) => m.move), vocab.moves.slice(0, 6));
  assert.deepEqual(targets.seed_hints, ["jazz-clean", "funk-clean", "blues-crunch"]);
  assert.ok(result.warnings.some((w) => w.includes("capped at MAX_MOVES=6")));
  assert.ok(result.warnings.some((w) => w.includes('unknown recipe id "not-a-recipe"')));
  assert.ok(result.warnings.some((w) => w.includes("dropped — seed_hints is capped at 3")));
});

test("the tone core: an unknown model or channel drops the core, not the brief", () => {
  const unknownModel = base();
  unknownModel.targets.tone_core = { type: "gt_model", model: "JCM-800" };
  let result = makeToneLink(unknownModel, vocab);
  assert.equal(result.ok, true);
  assert.equal("tone_core" in JSON.parse(specOf(result.url)).targets, false);
  assert.match(result.warnings[0], /unknown AIRD model "JCM-800" — not on the card; the seed recipe's own core stands/);

  const lower = base();
  lower.targets.tone_core = { type: "GT_MODEL", model: "x-crunch" };
  result = makeToneLink(lower, vocab);
  assert.deepEqual(JSON.parse(specOf(result.url)).targets.tone_core, { type: "gt_model", model: "X-CRUNCH" });

  const orange = base();
  orange.targets.tone_core = { type: "orange", channel: "Natural" };
  assert.deepEqual(JSON.parse(specOf(makeToneLink(orange, vocab).url)).targets.tone_core, { type: "orange", channel: "natural" });
  const dirty = base();
  dirty.targets.tone_core = { type: "orange", channel: "crunch" };
  result = makeToneLink(dirty, vocab);
  assert.match(result.warnings[0], /the orange core requires channel "natural" or "dirty", got "crunch"/);

  const odd = base();
  odd.targets.tone_core = { type: "plexi" };
  assert.match(makeToneLink(odd, vocab).warnings[0], /unknown tone_core type "plexi"/);
  const typed = base();
  typed.targets.tone_core = { type: "gt_model", model: 7 };
  assert.match(makeToneLink(typed, vocab).warnings[0], /the gt_model core requires an AIRD model NAME from the card \(got the number 7\)/);
});

test("a number or a string where another type belongs is dropped with its path, never fatal", () => {
  const brief = base();
  brief.targets.two_section = "false";
  brief.intent.part = 2;
  brief.targets.fx_intent = ["reverb: room", 30, null, "delay: none"];
  brief.targets.seed_hints = "jazz-clean";
  brief.targets.moves = "MORE_GAIN";
  const result = makeToneLink(brief, vocab);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((w) => w.startsWith("targets.two_section: expected a boolean, got a string")));
  assert.ok(result.warnings.some((w) => w === "intent.part: expected a string, got the number 2 — numbers are code-owned"));
  assert.ok(result.warnings.some((w) => w === "targets.fx_intent[1]: expected a string, got the number 30"));
  assert.ok(result.warnings.some((w) => w.startsWith("targets.seed_hints: expected an array")));
  assert.ok(result.warnings.some((w) => w.startsWith("targets.moves: expected an array")));
  const decoded = JSON.parse(specOf(result.url));
  assert.equal("two_section" in decoded.targets, false);
  assert.equal("part" in decoded.intent, false);
  assert.deepEqual(decoded.targets.fx_intent, ["reverb: room", "delay: none"]);
  assert.equal("seed_hints" in decoded.targets, false);
});

test("unknown keys at every depth are named and left out; nothing outside the schema rides the link", () => {
  const brief = base();
  brief.gain = 80;
  brief.intent.gain = 80;
  brief.knowledge.amp = "JCM-800";
  brief.targets.chain_order = ["OD", "AMP"];
  brief.targets.tone_core.level = 3;
  const result = makeToneLink(brief, vocab);
  assert.equal(result.ok, true);
  // In the app's walk order: each key of an object as it is met, inner keys before the next outer one.
  assert.deepEqual(result.warnings, [
    "intent.gain: unknown key — the brief schema is closed; nothing outside it is read",
    "knowledge.amp: unknown key — the brief schema is closed; nothing outside it is read",
    "targets.tone_core.level: unknown key — the brief schema is closed; nothing outside it is read",
    "targets.chain_order: unknown key — the brief schema is closed; nothing outside it is read",
    "gain: unknown key — the brief schema is closed; nothing outside it is read",
  ]);
  const decoded = specOf(result.url);
  assert.ok(!decoded.includes("chain_order") && !decoded.includes("JCM-800") && !decoded.includes("gain"));
});

test("params keep their wire shape; booleans, fractions, nested values and routing-shaped keys are dropped by path", () => {
  const brief = base();
  brief.targets.params = {
    dist: { type: "T-SCREAM", drive: 40, level: 80 },
    // "on" is itself a routing word to the app, so a switch is tested under a plain key.
    reverb: { type: "ROOM1", time: "1.7s", effect_level: 30.5, reverse: true, depth: { value: 3 } },
    preamp: [{ gain: 95 }, { gain: 70 }, { gain: 50 }],
    chain: { order: "OD>AMP" },
    ns: { threshold: 10, send: 2, "send/return": 3, threshold2: null },
  };
  const result = makeToneLink(brief, vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(specOf(result.url)).targets.params, {
    dist: { type: "T-SCREAM", drive: 40, level: 80 },
    reverb: { type: "ROOM1", time: "1.7s" },
    preamp: [{ gain: 95 }, { gain: 70 }],
    // To the app "send" is a routing word; "send/return" is not — it strips only spaces, underscores and hyphens.
    ns: { threshold: 10, "send/return": 3 },
  });
  assert.deepEqual(result.warnings, [
    "targets.params.reverb.effect_level: expected a whole number or a values-map NAME, got the number 30.5",
    "targets.params.reverb.reverse: a boolean value is a switch — switches are code-owned territory, not a parameter value",
    "targets.params.reverb.depth: expected a values-map NAME or a range int, got an object",
    "targets.params.preamp: a preamp array carries 3 blocks — at most 2 (dual-amp)",
    "targets.params.chain: a routing-shaped key — the app flags it as a ROUTING INVENTION and drops it; routing is code-owned",
    "targets.params.ns.send: a routing-shaped key — the app flags it as a ROUTING INVENTION and drops it; routing is code-owned",
  ]);
});

test("characterization_source takes the four words, case-leniently", () => {
  for (const [raw, canonical] of [["Catalog", "catalog"], ["WEB_RESEARCH", "web_research"], ["request_only", "request_only"], ["Declined", "declined"]]) {
    const brief = { ...base(), characterization_source: raw };
    assert.equal(JSON.parse(specOf(makeToneLink(brief, vocab).url)).characterization_source, canonical);
  }
  const brief = { ...base(), characterization_source: "vibes" };
  const result = makeToneLink(brief, vocab);
  assert.equal("characterization_source" in JSON.parse(specOf(result.url)), false);
  assert.match(result.warnings[0], /unknown characterization_source "vibes" — expected one of catalog\/web_research\/request_only\/declined/);
});

test("a brief with nothing usable still gives a link, and says the app will retrieve on its own", () => {
  const empty = { rigtailor_brief: "1", targets: { moves: [{ move: "FUZZ", size: "normal" }] } };
  const result = makeToneLink(empty, vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(specOf(result.url)), { rigtailor_brief: "1" });
  assert.ok(result.warnings.some((w) => w.startsWith("targets: nothing usable is left")));
  const absent = makeToneLink({ rigtailor_brief: "1" }, vocab);
  assert.ok(absent.warnings.some((w) => w.startsWith("targets: absent")));
});

test("the versions echo as sent — the tool never invents them", () => {
  const stale = { ...base(), prompt_version: "2.0", catalog_version: "2026-11-01" };
  const decoded = JSON.parse(specOf(makeToneLink(stale, vocab).url));
  assert.equal(decoded.prompt_version, "2.0");
  assert.equal(decoded.catalog_version, "2026-11-01");
  const none = makeToneLink({ rigtailor_brief: "1", targets: {} }, vocab);
  const bare = JSON.parse(specOf(none.url));
  assert.equal("prompt_version" in bare, false);
  assert.equal("catalog_version" in bare, false);
});

test("a version echo that differs from the package's, or is missing, is reported the way the app flags it: older instructions", () => {
  // The app's own law (BriefImporter.kt): `stale = catalogVersion != currentCatalogVersion` and
  // `promptStale = promptVersion != PROMPT_VERSION` — "a stale brief still imports cleanly, flagged".
  // Seen in the owner's chat on 2026-12-16: a brief that carried "1" for both, and this tool passed it in silence.
  const stale = makeToneLink({ ...base(), prompt_version: "1", catalog_version: "1" }, vocab);
  assert.equal(stale.ok, true);
  assert.deepEqual(stale.older, [
    `prompt_version: "1" is not "${vocab.prompt_version}", the version your instructions name — the app will show this brief as written against an older prompt; write "${vocab.prompt_version}"`,
    'catalog_version: "1" is not "2026-12-14", the version your instructions name — the app will show this brief as written against an older catalog; write "2026-12-14"',
  ]);
  assert.deepEqual(stale.warnings, stale.older);
  const missing = makeToneLink({ rigtailor_brief: "1", intent: { one_liner: "warm" }, characterization_source: "request_only" }, vocab);
  assert.deepEqual(missing.older, [
    `prompt_version: absent — the app will show this brief as written against an older prompt; write "${vocab.prompt_version}", as your instructions name it`,
    'catalog_version: absent — the app will show this brief as written against an older catalog; write "2026-12-14", as your instructions name it',
  ]);
  // The link is still made, and echoes what was sent.
  const decoded = JSON.parse(specOf(stale.url));
  assert.equal(decoded.prompt_version, "1");
  assert.equal(decoded.catalog_version, "1");
  // What else can arrive: the package's own versions, a padded one, an empty string, a wrong type, an explicit null.
  assert.deepEqual(makeToneLink(base(), vocab).older, []);
  assert.deepEqual(makeToneLink({ ...base(), prompt_version: ` ${vocab.prompt_version} ` }, vocab).older.map((note) => note.split(":")[0]), ["prompt_version"]);
  assert.equal(makeToneLink({ ...base(), catalog_version: "" }, vocab).older.length, 1);
  assert.match(makeToneLink({ ...base(), catalog_version: "" }, vocab).older[0], /^catalog_version: "" is not /);
  const typed = makeToneLink({ ...base(), prompt_version: 2, catalog_version: 14 }, vocab);
  assert.deepEqual(typed.older, [], "a wrong TYPE is one report, the type's own");
  assert.equal(typed.warnings.length, 2);
  assert.ok(typed.warnings[0].startsWith("prompt_version: expected a string, got the number 2"));
  assert.equal(makeToneLink({ ...base(), prompt_version: null, catalog_version: null }, vocab).older.length, 2);
});

test("the tool's text keeps a dropped part and an older version apart", () => {
  const both = toolText(makeToneLink({ ...base(), prompt_version: "1", targets: { ...base().targets, seed_hints: ["not-a-recipe"] } }, vocab));
  assert.ok(both.startsWith("Send to RigTailor link (ready"));
  const droppedAt = both.indexOf("The app will not use these parts. Repair the brief and call again if they matter:");
  const olderAt = both.indexOf("The app would show this link's brief as written by older instructions. Repair the versions and call again:");
  assert.ok(droppedAt > 0 && olderAt > droppedAt);
  const droppedBlock = both.slice(droppedAt, olderAt);
  assert.match(droppedBlock, /unknown recipe id "not-a-recipe"/);
  assert.ok(!droppedBlock.includes("prompt_version"));
  assert.match(both.slice(olderAt), new RegExp(`prompt_version: "1" is not "${vocab.prompt_version}"`));
  const onlyOlder = toolText(makeToneLink({ ...base(), prompt_version: "1" }, vocab));
  assert.ok(!onlyOlder.includes("The app will not use these parts"));
  assert.match(onlyOlder, new RegExp(`written by older instructions\\. Repair the versions and call again:\\n- prompt_version: "1" is not "${vocab.prompt_version}"`));
  assert.ok(!toolText(makeToneLink(base(), vocab)).includes("older instructions"));
});

test("a link over the cap is refused with its length, never truncated", () => {
  const brief = base();
  brief.intent.one_liner = "warm ".repeat(3000);
  const result = makeToneLink(brief, vocab);
  assert.equal(result.ok, false);
  assert.match(result.error, /^the link would be \d+ characters, over the 8000 this tool returns — shorten the brief/);
});

test("every name on the cards passes, and only those", () => {
  const names = [];
  for (const move of vocab.moves) for (const size of vocab.sizes) names.push({ move, size });
  for (let i = 0; i < names.length; i += 191) {
    const brief = base();
    brief.targets.moves = [names[i]];
    const result = makeToneLink(brief, vocab);
    assert.equal(result.ok, true, `${names[i].move} ${names[i].size}`);
    assert.deepEqual(result.warnings, [], `${names[i].move} ${names[i].size}`);
  }
  for (const model of vocab.aird_models) {
    const brief = base();
    brief.targets.tone_core = { type: "gt_model", model };
    assert.deepEqual(makeToneLink(brief, vocab).warnings, [], model);
  }
  for (const recipe of vocab.recipes) {
    const brief = base();
    brief.targets.seed_hints = [recipe];
    assert.deepEqual(makeToneLink(brief, vocab).warnings, [], recipe);
  }
  assert.equal(new Set(vocab.moves).size, vocab.moves.length);
  assert.ok(vocab.moves.includes("MORE_OCTAVE") && !vocab.moves.includes("NOT_A_TONE_CHANGE"));
});

test("the tool's text leads with the link and carries no clock, identifier or log", () => {
  const good = toolText(makeToneLink(base(), vocab));
  assert.ok(good.startsWith("Send to RigTailor link (ready"));
  assert.ok(good.includes("https://rigtailor.com/tone?spec="));
  assert.ok(!/\b(request|session|trace|id)\b|\d{2}:\d{2}|20\d\d-\d\d-\d\dT/i.test(good.split("\n")[1]));
  const bad = toolText(makeToneLink({}, vocab));
  assert.ok(bad.startsWith("No link was made."));
});

test("describe() names a wrong-typed value the way the app's importer does", () => {
  assert.equal(describe({}), "an object");
  assert.equal(describe([]), "an array");
  assert.equal(describe(null), "null");
  assert.equal(describe("x"), "a string");
  assert.equal(describe(true), "the boolean true");
  assert.equal(describe(3.5), "the number 3.5");
});
