// RigTailor Tone Brief → the Send to RigTailor link. Pure functions: no I/O, no clock, no state.
//
// This mirrors the app's own importer (core/…/brief/BriefImporter.kt, read 2026-12-15 at commit 3ca76362; its version
// echoes read again 2026-12-16 at c183917a): a brief is LENIENT ON UNKNOWN KEYS and STRICT ON TYPED FIELDS — every
// miss drops that field with a reason, never the whole brief. Here the same walk produces `kept` (what the app would
// keep, in the brief's canonical key order), `warnings` (the drops, by path) and `older` (the version echoes the app
// would flag), so a model can repair a brief before a player opens it. The vocabularies come from vocab.js, which
// vocab.py renders from the app's own Tone Brief text.
//
// What rides the link is the brief's ESSENTIALS only (the app's generator rule 1): knowledge.gear_lore and
// evidence are context for the chat and never enter the URL — they are reported under `keptOut`.

export const MAX_LINK_CHARACTERS = 8000;

const SENTINEL_KEY = "rigtailor_brief";
const INTENT_KEYS = ["song", "artist", "record", "part", "one_liner"];
const TARGET_KEYS = ["tone_core", "two_section", "seed_hints", "moves", "fx_intent", "params"];
const BRIEF_KEYS = [SENTINEL_KEY, "prompt_version", "catalog_version", "intent", "knowledge", "targets",
  "characterization_source", "evidence"];
const UNKNOWN_KEY = "unknown key — the brief schema is closed; nothing outside it is read";
// TRIAL (build 5): a targets key found at the TOP level of the brief is told where it belongs. Read 2026-12-17 in the
// Event Log export: with the cards spelled out, Gemini's first call carried three real moves — filed at the top level;
// told only "unknown key", its second call deleted them.
const MISPLACED_TARGET_KEY = (key) =>
  `unknown key at the top level of the brief — "${key}" belongs inside targets, as "targets.${key}"; move it there and call again`;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const present = (object, key) => Object.prototype.hasOwnProperty.call(object, key) && object[key] !== null && object[key] !== undefined;

/** The app's own `describe()`: what a wrong-typed value is called in a drop reason. */
export function describe(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  const kind = typeof value;
  if (kind === "object") return "an object";
  if (kind === "string") return "a string";
  if (kind === "boolean") return `the boolean ${value}`;
  if (kind === "number") return `the number ${value}`;
  return kind === "undefined" ? "nothing" : `a ${kind}`;
}

/** The app's case-lenient membership: trimmed, case-insensitive, answered in the vocabulary's own spelling. */
function canonicalIn(raw, vocabulary) {
  const needle = String(raw).trim().toLowerCase();
  return vocabulary.find((member) => member.toLowerCase() === needle) ?? null;
}

function stringField(value, path, warn) {
  if (!present({ value }, "value")) return null;
  if (typeof value !== "string") {
    warn(path, `expected a string, got ${describe(value)}${typeof value === "number" ? " — numbers are code-owned" : ""}`);
    return null;
  }
  return value;
}

function stringList(value, path, warn) {
  if (!Array.isArray(value)) {
    warn(path, `expected an array of strings, got ${describe(value)}`);
    return null;
  }
  const out = [];
  value.forEach((item, index) => {
    if (item === null) return;
    if (typeof item !== "string") warn(`${path}[${index}]`, `expected a string, got ${describe(item)}`);
    else out.push(item);
  });
  return out;
}

function toneCore(value, vocab, warn) {
  const path = "targets.tone_core";
  if (!isObject(value)) {
    warn(path, `expected an object, got ${describe(value)}`);
    return null;
  }
  for (const key of Object.keys(value)) {
    if (!["type", "channel", "model"].includes(key) && value[key] !== null) warn(`${path}.${key}`, UNKNOWN_KEY);
  }
  const type = typeof value.type === "string" ? value.type.toLowerCase() : null;
  if (type === null) {
    warn(path, `requires type: "orange" or "gt_model"${present(value, "type") ? ` (got ${describe(value.type)})` : ""}`);
    return null;
  }
  if (type === "orange") {
    const channel = typeof value.channel === "string" ? canonicalIn(value.channel, vocab.amp_channels) : null;
    if (channel === null) {
      warn(`${path}.channel`, `the orange core requires channel "natural" or "dirty"` +
        (typeof value.channel === "string" ? `, got "${value.channel}"` : " (missing)"));
      return null;
    }
    return { type: "orange", channel };
  }
  if (type === "gt_model") {
    if (typeof value.model !== "string") {
      warn(`${path}.model`, "the gt_model core requires an AIRD model NAME from the card" +
        (present(value, "model") ? ` (got ${describe(value.model)})` : " (missing)"));
      return null;
    }
    const model = canonicalIn(value.model, vocab.aird_models);
    if (model === null) {
      // The app's own two answers: a wrong TYPE is a shape miss, a name not on the card is an unknown model.
      warn(`${path}.model`, `unknown AIRD model "${value.model}" — not on the card; the seed recipe's own core stands`);
      return null;
    }
    return { type: "gt_model", model };
  }
  warn(path, `unknown tone_core type "${value.type}" — expected "orange" or "gt_model"`);
  return null;
}

function seedHints(value, vocab, warn) {
  const path = "targets.seed_hints";
  const items = stringList(value, path, warn);
  if (items === null) return null;
  const kept = [];
  const dropped = [];
  value.forEach((item, index) => {
    if (item === null) return;
    if (typeof item !== "string") return;
    if (!vocab.recipes.includes(item)) {
      dropped.push(`${path}[${index}]: unknown recipe id "${item}" — not in the catalog; the app's own retrieval substitutes`);
      return;
    }
    if (kept.length >= vocab.max_seed_hints) {
      dropped.push(`${path}[${index}]: dropped — seed_hints is capped at ${vocab.max_seed_hints}`);
      return;
    }
    kept.push(item);
  });
  dropped.forEach((warning) => warn(warning));
  return kept;
}

function moves(value, vocab, warn) {
  const path = "targets.moves";
  if (!Array.isArray(value)) {
    warn(`${path}: expected an array of {move, size} objects, got ${describe(value)}`);
    return null;
  }
  const kept = [];
  value.forEach((item, index) => {
    const at = `${path}[${index}]`;
    if (!isObject(item)) {
      warn(`${at}: expected a {move, size} object, got ${describe(item)}`);
      return;
    }
    for (const key of Object.keys(item)) {
      if (!["move", "size"].includes(key) && item[key] !== null) warn(`${at}.${key}: ${UNKNOWN_KEY}`);
    }
    const rawMove = typeof item.move === "string" ? item.move.trim() : null;
    const rawSize = typeof item.size === "string" ? item.size.trim() : null;
    const move = rawMove === null ? null : canonicalIn(rawMove, vocab.moves);
    const size = rawSize === null ? null : canonicalIn(rawSize, vocab.sizes);
    if (move === null) {
      warn(`${at}: unknown move "${rawMove ?? (present(item, "move") ? describe(item.move) : "(missing)")}" — not in the ToneMove vocabulary`);
      return;
    }
    if (size === null) {
      warn(`${at}: unknown size "${rawSize ?? (present(item, "size") ? describe(item.size) : "(missing)")}" — expected one of ${vocab.sizes.join("/")}`);
      return;
    }
    if (kept.length >= vocab.max_moves) {
      warn(`${at}: dropped — moves is capped at MAX_MOVES=${vocab.max_moves}`);
      return;
    }
    kept.push({ move, size });
  });
  return kept;
}

/**
 * `targets.params`: the shape rules the importer enforces (one block per family, an array of at most two for
 * preamp, a values-map NAME or a whole number per value, no booleans, routing-shaped keys flagged). Which
 * families, params, names and ranges exist stays the app's own authority — it validates each on import.
 */
function params(value, vocab, warn) {
  const path = "targets.params";
  if (!isObject(value)) {
    warn(`${path}: expected an object of family blocks, got ${describe(value)}`);
    return null;
  }
  const routing = (key) => vocab.routing_words.includes(key.trim().toLowerCase().replace(/[\s_-]+/g, ""));
  const families = {};
  for (const [familyKey, familyValue] of Object.entries(value)) {
    if (familyValue === null) continue;
    const familyPath = `${path}.${familyKey}`;
    if (routing(familyKey)) {
      warn(`${familyPath}: a routing-shaped key — the app flags it as a ROUTING INVENTION and drops it; routing is code-owned`);
      continue;
    }
    let blocks;
    if (isObject(familyValue)) blocks = [familyValue];
    else if (Array.isArray(familyValue) && familyKey.toLowerCase() === "preamp" && familyValue.every(isObject)) {
      if (familyValue.length > 2) warn(`${familyPath}: a preamp array carries ${familyValue.length} blocks — at most 2 (dual-amp)`);
      blocks = familyValue.slice(0, 2);
    } else {
      warn(`${familyPath}: expected an object of params` +
        `${familyKey.toLowerCase() === "preamp" ? " (or an array of at most 2 for dual-amp)" : ""}, got ${describe(familyValue)}`);
      continue;
    }
    const keptBlocks = blocks.map((block, index) => {
      const values = {};
      for (const [paramKey, paramValue] of Object.entries(block)) {
        if (paramValue === null) continue;
        const at = `${familyPath}${blocks.length > 1 ? `[${index + 1}]` : ""}.${paramKey}`;
        if (routing(paramKey)) {
          warn(`${at}: a routing-shaped key — the app flags it as a ROUTING INVENTION and drops it; routing is code-owned`);
        } else if (typeof paramValue === "boolean") {
          warn(`${at}: a boolean value is a switch — switches are code-owned territory, not a parameter value`);
        } else if (typeof paramValue === "number") {
          if (Number.isInteger(paramValue)) values[paramKey] = paramValue;
          else warn(`${at}: expected a whole number or a values-map NAME, got ${describe(paramValue)}`);
        } else if (typeof paramValue === "string") {
          values[paramKey] = paramValue;
        } else {
          warn(`${at}: expected a values-map NAME or a range int, got ${describe(paramValue)}`);
        }
      }
      return values;
    }).filter((block) => Object.keys(block).length > 0);
    if (keptBlocks.length) families[familyKey] = keptBlocks.length === 1 ? keptBlocks[0] : keptBlocks;
  }
  return Object.keys(families).length ? families : null;
}

function countOut(value) {
  return Array.isArray(value) ? value.filter((item) => item !== null).length : 0;
}
const countLines = (list) => `${countOut(list)} ${countOut(list) === 1 ? "line" : "lines"}`;
const countCitations = (list) => `${countOut(list)} ${countOut(list) === 1 ? "citation" : "citations"}`;

/**
 * Turn a Tone Brief (a parsed JSON object, untrusted) into the Send to RigTailor link.
 *
 * @returns {{ok: true, url: string, warnings: string[], keptOut: string[], older: string[], linkCharacters: number}
 *           | {ok: false, error: string}}
 */
export function makeToneLink(input, vocab) {
  if (!isObject(input)) return { ok: false, error: `a Tone Brief must be a JSON object, got ${describe(input)}` };
  const sentinel = input[SENTINEL_KEY];
  if (!present(input, SENTINEL_KEY)) {
    return { ok: false, error: `no "${SENTINEL_KEY}" sentinel — this is not a Tone Brief` };
  }
  if (typeof sentinel !== "string") {
    return { ok: false, error: `the "${SENTINEL_KEY}" sentinel must be the string "1", got ${describe(sentinel)}` };
  }
  if (sentinel !== vocab.sentinel.value) {
    return { ok: false, error: `unsupported Tone Brief major version '${sentinel}' — the app reads version ${vocab.sentinel.value}` };
  }

  const warnings = [];
  const keptOut = [];
  // The version echoes the app would flag (`older` is also inside `warnings`).
  const older = [];
  // `warn(path, reason)` records "path: reason"; `warn(message)` records a message already in that form.
  const warn = (path, reason) => warnings.push(reason === undefined ? path : `${path}: ${reason}`);
  const kept = { [SENTINEL_KEY]: vocab.sentinel.value };

  for (const key of ["prompt_version", "catalog_version"]) {
    const text = stringField(input[key], key, warn);
    if (text !== null) kept[key] = text;
    // The app's own staleness law (BriefImporter.kt: `stale = catalogVersion != currentCatalogVersion`,
    // `promptStale = promptVersion != PROMPT_VERSION`): "a stale brief still imports cleanly, flagged" — the import
    // sheet then says the chat ran an older persona prompt or an older catalog. An echo that differs from the
    // package's, and a missing one, are both reported here, so the brief is repaired before a player opens it. The
    // tool never invents or rewrites them: the link echoes exactly what was sent. (A present echo of the wrong TYPE
    // is already reported by stringField.)
    const current = vocab[key];
    if (text === current || (text === null && present(input, key))) continue;
    const writtenAgainst = key === "prompt_version" ? "an older prompt" : "an older catalog";
    const note = text === null
      ? `${key}: absent — the app will show this brief as written against ${writtenAgainst}; write "${current}", as your instructions name it`
      : `${key}: "${text}" is not "${current}", the version your instructions name — the app will show this brief as written against ${writtenAgainst}; write "${current}"`;
    warnings.push(note);
    older.push(note);
  }

  if (present(input, "intent")) {
    if (!isObject(input.intent)) warn(`intent: expected an object, got ${describe(input.intent)}`);
    else {
      const intent = {};
      for (const key of INTENT_KEYS) {
        const text = stringField(input.intent[key], `intent.${key}`, warn);
        if (text !== null) intent[key] = text;
      }
      for (const key of Object.keys(input.intent)) {
        if (!INTENT_KEYS.includes(key) && input.intent[key] !== null) warn(`intent.${key}: ${UNKNOWN_KEY}`);
      }
      if (Object.keys(intent).length) kept.intent = intent;
    }
  }

  if (present(input, "knowledge")) {
    if (!isObject(input.knowledge)) warn(`knowledge: expected an object, got ${describe(input.knowledge)}`);
    else {
      const lore = Array.isArray(input.knowledge.gear_lore) ? input.knowledge.gear_lore : [];
      if (lore.length) keptOut.push(`knowledge.gear_lore (${countLines(lore)}) — lore is context for the chat and never rides the link`);
      if (!Array.isArray(input.knowledge.gear_lore) && present(input.knowledge, "gear_lore")) {
        warn("knowledge.gear_lore: expected an array of strings, kept out of the link");
      }
      for (const key of Object.keys(input.knowledge)) {
        if (key !== "gear_lore" && input.knowledge[key] !== null) warn(`knowledge.${key}: ${UNKNOWN_KEY}`);
      }
    }
  }

  if (present(input, "targets")) {
    if (!isObject(input.targets)) warn(`targets: expected an object, got ${describe(input.targets)}`);
    else {
      const t = input.targets;
      const targets = {};
      if (present(t, "tone_core")) {
        const core = toneCore(t.tone_core, vocab, warn);
        if (core) targets.tone_core = core;
      }
      if (present(t, "two_section")) {
        if (typeof t.two_section === "boolean") targets.two_section = t.two_section;
        else warn("targets.two_section: expected a boolean, got " + describe(t.two_section) +
          " — a section count would be a number, and numbers are code-owned");
      }
      if (present(t, "seed_hints")) {
        const hints = seedHints(t.seed_hints, vocab, warn);
        if (hints && hints.length) targets.seed_hints = hints;
      }
      if (present(t, "moves")) {
        const list = moves(t.moves, vocab, warn);
        if (list && list.length) targets.moves = list;
      }
      if (present(t, "fx_intent")) {
        const words = stringList(t.fx_intent, "targets.fx_intent", warn);
        if (words && words.length) targets.fx_intent = words;
      }
      if (present(t, "params")) {
        const families = params(t.params, vocab, warn);
        if (families) targets.params = families;
      }
      for (const key of Object.keys(t)) {
        if (!TARGET_KEYS.includes(key) && t[key] !== null) warn(`targets.${key}: ${UNKNOWN_KEY}`);
      }
      if (Object.keys(targets).length) kept.targets = targets;
      else warn("targets: nothing usable is left — the app falls back to its own retrieval for the intent");
    }
  } else {
    warn("targets: absent — the app falls back to its own retrieval for the intent");
  }

  if (present(input, "characterization_source")) {
    const raw = input.characterization_source;
    const source = typeof raw === "string" ? canonicalIn(raw, vocab.characterization_sources) : null;
    if (source) kept.characterization_source = source;
    else warn(`characterization_source: ${typeof raw === "string"
      ? `unknown characterization_source "${raw}" — expected one of ${vocab.characterization_sources.join("/")}`
      : `expected a string, got ${describe(raw)} — numbers are code-owned`}`);
  }

  // TRIAL (build 3, "toolside"): the catalog rule, enforced by the tool instead of trusted to a skill's text. Read
  // 2026-12-17 in Developer Mode: Gemini repaired a brief after this tool's version warnings, and acted on nothing in
  // the server's instructions. So a brief that names one of the catalog's songs without that song's recipe is told
  // which recipe it is — in the tool's reply, where the versions are already corrected. Only when the vocabulary
  // carries the song table (`song_recipes`); the reviewed server's vocabulary does not, and behaves as before.
  const catalog = [];
  if (Array.isArray(vocab.song_recipes)) {
    const named = isObject(kept.intent) ? catalogSong(vocab.song_recipes, kept.intent.song) : undefined;
    if (named) {
      const hints = isObject(kept.targets) && Array.isArray(kept.targets.seed_hints) ? kept.targets.seed_hints : [];
      const isCatalog = kept.characterization_source === "catalog";
      if (!isCatalog || !hints.includes(named.id)) {
        const fix = isCatalog
          ? `add its recipe "${named.id}" to seed_hints`
          : `set characterization_source to "catalog" and seed_hints to ["${named.id}"]`;
        const note = `targets.seed_hints: "${kept.intent.song}" is in RigTailor's catalog — its recipe is "${named.id}" (${named.name}); ${fix}, and call again`;
        warnings.push(note);
        catalog.push(note);
      }
    }
  }

  if (present(input, "evidence")) {
    if (!Array.isArray(input.evidence)) warn(`evidence: expected an array of {source_url, quote} objects, got ${describe(input.evidence)}`);
    else if (countOut(input.evidence)) {
      keptOut.push(`evidence (${countCitations(input.evidence)}) — citations are context for the chat and never ride the link`);
    }
  }

  for (const key of Object.keys(input)) {
    if (!BRIEF_KEYS.includes(key) && input[key] !== null) {
      // TRIAL (build 5): a targets key misplaced at the top level is named with the path it belongs to.
      warn(`${key}: ${TARGET_KEYS.includes(key) ? MISPLACED_TARGET_KEY(key) : UNKNOWN_KEY}`);
    }
  }

  let spec;
  try {
    spec = encodeURIComponent(JSON.stringify(kept));
  } catch {
    return { ok: false, error: "the brief holds a character that cannot ride a link — remove it and call again" };
  }
  const url = vocab.link.web + spec;
  if (url.length > MAX_LINK_CHARACTERS) {
    return { ok: false, error: `the link would be ${url.length} characters, over the ${MAX_LINK_CHARACTERS} this tool returns — ` +
      "shorten the brief (intent.one_liner, fx_intent, params) and call again" };
  }
  return { ok: true, url, warnings, keptOut, older, catalog, linkCharacters: url.length };
}

/**
 * TRIAL: the catalog recipe for a song a brief names — by the song's title, whatever case or quotes it was written in.
 * A brief names its song in `intent.song`; the part of the song asked for does not matter (the skill: "a catalog hit,
 * whatever part of the song is asked for").
 * @param {{id: string, name: string, title: string}[]} songs
 * @param {unknown} song
 * @returns {{id: string, name: string, title: string} | undefined}
 */
export function catalogSong(songs, song) {
  if (typeof song !== "string") return undefined;
  const wanted = song.trim().replace(/^["“”']+|["“”']+$/g, "").toLowerCase();
  if (!wanted) return undefined;
  return songs.find((s) => s.title.toLowerCase() === wanted);
}

/** The tool's text for the model: the link first, then what to do about the rest. */
export function toolText(result) {
  if (!result.ok) return `No link was made. ${result.error}`;
  const lines = ["Send to RigTailor link (ready — reply with it as one Markdown link whose visible text is \"Send to RigTailor\"):", result.url];
  if (result.keptOut.length) lines.push("", "Kept out of the link, as the brief's rules ask:", ...result.keptOut.map((note) => `- ${note}`));
  if (result.warnings.length) {
    const dropped = result.warnings.filter((note) => !result.older.includes(note));
    if (dropped.length) lines.push("", "The app will not use these parts. Repair the brief and call again if they matter:", ...dropped.map((note) => `- ${note}`));
    if (result.older.length) lines.push("", "The app would show this link's brief as written by older instructions. Repair the versions and call again:", ...result.older.map((note) => `- ${note}`));
  }
  // TRIAL: the catalog's own note, apart from the rest — RigTailor has a recipe for this very song.
  if (result.catalog && result.catalog.length) {
    lines.push("", "RigTailor's catalog has a recipe for this song, and the brief does not use it. Repair the brief and call again:", ...result.catalog.map((note) => `- ${note}`));
  }
  return lines.join("\n");
}
