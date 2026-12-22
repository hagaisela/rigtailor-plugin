#!/usr/bin/env node
// check_links.mjs — reads the Send to RigTailor links that come back from a chat, and holds each one against
//
//   1. the /tone page's own decoding (URLSearchParams.get("spec"), then JSON);
//   2. the tool: makeToneLink (server/src/brief.mjs) run on the decoded brief must return the SAME link byte for
//      byte — a link spelled any other way was encoded by hand (the skill's fallback), not by the tool;
//   3. the package's positive test cases (listing.json → review.test_cases.positive), as their own sentences
//      state them.
//
// Usage:  node check_links.mjs [--live] [--selftest] (<file> | -)...
//   --live      also call the DEPLOYED tool at rigtailor.com/mcp with each brief. One POST per link, its user-agent
//               carrying "probe", so a reading of the server's live view does not count it as a chat's call.
//   --selftest  the controls: build links, damage each one way, and prove the checker sees every difference it
//               claims to see. Exits 1 if any control is NOT seen.
//   -           read the standard input.
//
// What a link cannot show: whether the call that made it carried warnings (the parts the tool dropped never ride
// the link), or which words the chat wrote around it. Those are read from the chat and from the server's live view.
//
// The exit code is not the reading: the lines are.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { makeToneLink, MAX_LINK_CHARACTERS } from "./server/src/brief.mjs";
import vocab from "./server/src/vocab.js";

const listing = JSON.parse(readFileSync(fileURLToPath(new URL("./listing.json", import.meta.url)), "utf8"));
const PREFIX = vocab.link.web;
const PROBE_AGENT = "rigtailor-check-links-probe";

// --- the test cases, as their own sentences state them --------------------------------------------------------------

/** What a positive test case expects of the brief inside the link, read from its `expected_behavior` sentence. */
function expectations(testCase) {
  const text = testCase.expected_behavior ?? "";
  const source = /characterization_source "([a-z_]+)"/.exec(text)?.[1] ?? null;
  const hintsText = /seed_hints \[([^\]]*)\]/.exec(text)?.[1] ?? null;
  let hints = null;
  if (hintsText !== null) {
    try { hints = JSON.parse(`[${hintsText}]`); } catch { hints = null; }
  }
  const catalogOnly = hints === null && /seed_hints (?:holds only ids|it carries are ids) from RigTailor's catalog/.test(text);
  return { source, hints, catalogOnly };
}

const CASES = (listing.review?.test_cases?.positive ?? []).map((testCase, index) => ({
  number: index + 1, description: testCase.description, prompt: testCase.prompt, ...expectations(testCase),
}));

const hintsOf = (brief) => brief.targets?.seed_hints ?? null;

function matchesCase(brief, c) {
  if ((brief.characterization_source ?? null) !== c.source) return false;
  const hints = hintsOf(brief);
  if (c.hints !== null) return JSON.stringify(hints) === JSON.stringify(c.hints);
  // The catalog-only case is "a sound in plain words, with no song": a brief that names a song is another request,
  // whatever its source and seeds. (Read 261216: without this, a Pride and Joy brief written as request_only was
  // counted as the jazz-clean case.)
  const song = brief.intent?.song;
  if (typeof song === "string" && song.trim() !== "") return false;
  // The seeds may be absent (both jazz-clean replies of 261216 carried none; the app's own retrieval then picks the
  // starting tone); any that are carried must be ids from the catalog.
  return hints === undefined || hints === null || (Array.isArray(hints) && hints.every((hint) => vocab.recipes.includes(hint)));
}

const wants = (c) => `source "${c.source}", ${c.hints ? `seed_hints ${JSON.stringify(c.hints)}` : "no song, catalog ids only"}`;

// --- finding and decoding -------------------------------------------------------------------------------------------

const LINK = /(?:https:\/\/rigtailor\.com\/tone|rigtailor:\/\/tone)(\/?)\?spec=([^\s]+)/g;
/** What a sentence or a Markdown link may leave right after an address. A tool-made spec ends in %7D, never these. */
const TRAILING = new Set([")", "]", ">", ".", ",", ";", ":", "!", "'", '"', "*"]);
/** How a spec ends: the tool's %7D, or the closing brace left unencoded by a hand-written link. */
const ENDS = /(?:%7d|\})$/i;

/** Every link in a pasted text, in order. */
function findLinks(text) {
  const found = [];
  for (const m of text.matchAll(LINK)) {
    let spec = m[2];
    let cut = "";
    while (spec.length > 0 && !ENDS.test(spec) && TRAILING.has(spec.at(-1)) && cut.length < 4) {
      cut = spec.at(-1) + cut; spec = spec.slice(0, -1);
    }
    if (!ENDS.test(spec)) { spec = m[2]; cut = ""; }
    found.push({
      raw: `${m[0].slice(0, m[0].length - m[2].length)}${spec}`, form: m[0].startsWith("https:") ? "web" : "app",
      redirectSlash: m[1] === "/", spec, cut,
    });
  }
  return found;
}

const decode = (spec) => new URLSearchParams(`spec=${spec}`).get("spec");

/** The same content whatever the key order: one canonical JSON string. */
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** What a test case asks the reply not to carry (routing, cabling, parameter numbers), looked for in a brief's free
 *  words and in params. Findings are put up to be READ: a year in a record's name is not a parameter. */
function wordsToRead(brief) {
  const routing = new Set(vocab.routing_words);
  // Words the app's own worked example uses inside an effect phrase ("reverb: small warm room, low mix", "delay: none"):
  // there they describe the sound, not a routing, and are not put up to read.
  const soundWords = new Set(["mix", "wet", "dry", "on", "off"]);
  const places = [["intent.song", brief.intent?.song], ["intent.artist", brief.intent?.artist],
    ["intent.record", brief.intent?.record], ["intent.part", brief.intent?.part], ["intent.one_liner", brief.intent?.one_liner]];
  (Array.isArray(brief.targets?.fx_intent) ? brief.targets.fx_intent : []).forEach((word, index) => places.push([`targets.fx_intent[${index}]`, word]));
  const notes = [];
  for (const [where, value] of places) {
    if (typeof value !== "string") continue;
    if (value.trim() === "") { notes.push(`${where}: an empty string — the app reads it as absent; the skill says to leave the field out`); continue; }
    const words = value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const hit = [...new Set(words.filter((word) => routing.has(word) && !soundWords.has(word)))];
    if (hit.length) notes.push(`${where}: a routing-shaped word (${hit.join(", ")}): "${value}"`);
    if (/(one_liner|fx_intent)/.test(where) && /\d/.test(value)) notes.push(`${where}: a digit in it: "${value}"`);
  }
  const params = brief.targets?.params;
  if (params !== undefined) {
    if (!isObject(params)) notes.push(`targets.params: not an object (${JSON.stringify(params)})`);
    else {
      let numbers = 0;
      const walk = (value) => { if (typeof value === "number") numbers += 1; else if (Array.isArray(value)) value.forEach(walk); else if (isObject(value)) Object.values(value).forEach(walk); };
      walk(params);
      const families = Object.keys(params);
      notes.push(`targets.params: present (${families.length} ${families.length === 1 ? "family" : "families"}: ${families.join(", ")}; ${numbers} ${numbers === 1 ? "value" : "values"} given as a number)`);
    }
  }
  return notes;
}

// --- judging one link ----------------------------------------------------------------------------------------------

function judge(link) {
  /** `specIsTools`: the spec is exactly what the tool returns for the brief in it. `toolMade`: the whole address is
   *  the tool's link — the web form the test cases name, that spec. */
  const r = { ...link, notes: [], toRead: [], specIsTools: false, toolMade: false, case: null, brief: null };
  if (link.form === "app") r.notes.push("form: the app's own address (rigtailor://tone), not the web address the tool returns and the test cases name");
  if (link.redirectSlash) r.notes.push("form: /tone/ — the site's own redirect; the tool's link and the test cases say /tone?spec= (a browser's address bar shows it this way)");
  if (link.cut) r.notes.push(`paste: "${link.cut}" followed the address and is cut off here`);
  if (!ENDS.test(link.spec)) { r.notes.push("shape: the spec ends in neither %7D nor } — damaged in the paste, or not made by the tool"); return r; }
  if (link.raw.length > MAX_LINK_CHARACTERS) r.notes.push(`length: ${link.raw.length} characters, over the tool's ${MAX_LINK_CHARACTERS} — the tool returns no such link`);
  if (link.spec.includes("+")) r.notes.push("spelling: a + inside the spec — the tool's encoding never writes one (the page reads it as a space)");
  if (/%(?:[0-9a-f][a-f]|[a-f][0-9a-f])/.test(link.spec)) r.notes.push("spelling: a percent escape with a lower-case hex letter — the tool writes upper-case");
  if (/["{}:,\[\] ]/.test(link.spec)) r.notes.push("spelling: JSON punctuation left unencoded — the tool's encoding encodes all of it");

  let text;
  try { text = decode(link.spec); } catch (error) { r.notes.push(`decode: the page's decoding threw (${error.name})`); return r; }
  try { r.brief = JSON.parse(text); } catch { r.notes.push("decode: the spec is not JSON — the page would hand it to the app as it is"); return r; }
  if (!isObject(r.brief)) { r.notes.push("decode: the spec is JSON but not an object"); return r; }
  const keys = Object.keys(r.brief);
  if (keys[0] !== vocab.sentinel.key) r.notes.push(`shape: the first key is ${JSON.stringify(keys[0] ?? null)}, not "${vocab.sentinel.key}"`);
  for (const key of ["prompt_version", "catalog_version"]) {
    if (r.brief[key] !== vocab[key]) r.notes.push(`version: ${key} is ${JSON.stringify(r.brief[key])}; the package's vocabulary says ${JSON.stringify(vocab[key])}`);
  }

  const result = makeToneLink(r.brief, vocab);
  if (!result.ok) { r.notes.push(`tool: refuses this brief — ${result.error}`); return r; }
  if (result.warnings.length) r.notes.push(`tool: ${result.warnings.length} warning(s) on the brief as it rides the link`, ...result.warnings.map((warning) => `    ${warning}`));
  r.specIsTools = result.url === PREFIX + link.spec;
  r.toolMade = r.specIsTools && link.form === "web" && !link.redirectSlash;
  if (!r.specIsTools) {
    // Say which of the two it is: the same content spelled differently, or content the tool would not have returned.
    let kept = null;
    try { kept = JSON.parse(decodeURIComponent(result.url.slice(PREFIX.length))); } catch { kept = null; }
    if (kept && canonicalJson(kept) === canonicalJson(r.brief)) {
      r.notes.push("tool: the SAME brief, spelled another way — not the link the tool returns (encoded by hand, or re-encoded on the way here)");
    } else {
      const inLink = new Set(Object.keys(r.brief ?? {})), inTool = new Set(Object.keys(kept ?? {}));
      const only = (a, b) => JSON.stringify([...a].filter((key) => !b.has(key)));
      r.notes.push("tool: the link CARRIES WHAT THE TOOL WOULD NOT RETURN — not a tool-made link",
        `    top-level keys only in the link: ${only(inLink, inTool)}; only in the tool's: ${only(inTool, inLink)}`);
    }
    return r;
  }
  // A brief that carries other versions than the package's, or none, holds for no case whatever else it says.
  const versionsWrong = r.notes.some((note) => note.startsWith("version:"));
  r.case = versionsWrong ? null : CASES.find((c) => matchesCase(r.brief, c)) ?? null;
  if (versionsWrong) r.notes.push(`test case: NOT JUDGED against the cases — the brief's versions are not the package's`);
  else if (!r.case) {
    r.notes.push(`test case: matches NONE of the ${CASES.length} positive cases — source ${JSON.stringify(r.brief.characterization_source ?? null)}, seed_hints ${JSON.stringify(hintsOf(r.brief))}`);
    for (const c of CASES) r.notes.push(`    case ${c.number} wants ${wants(c)} (${c.description})`);
  }
  r.toRead = wordsToRead(r.brief);
  if (r.case?.catalogOnly && !Array.isArray(hintsOf(r.brief))) r.toRead.push("seed_hints: absent — the app's own retrieval picks the starting tone (both jazz-clean replies of 261216 carried none)");
  return r;
}

/** One call of the deployed tool, the way a client sends it. */
async function liveCall(brief) {
  const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "make_tone_link", arguments: { brief } } };
  try {
    const response = await fetch("https://rigtailor.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": PROBE_AGENT },
      body: JSON.stringify(message), signal: AbortSignal.timeout(30_000),
    });
    const body = await response.text();
    const data = body.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
    const parsed = data ? JSON.parse(data) : null;
    const structured = parsed?.result?.structuredContent;
    return {
      status: response.status, url: structured?.url ?? null, warnings: structured?.warnings ?? null,
      error: parsed?.error ? `jsonrpc error ${parsed.error.code}` : structured ? null : `no structured result (first 80 bytes: ${JSON.stringify(body.slice(0, 80))})`,
    };
  } catch (error) { return { status: 0, url: null, warnings: null, error: `the request failed (${error.name})` }; }
}

// --- printing -------------------------------------------------------------------------------------------------------

const intentLine = (brief) => brief?.intent && isObject(brief.intent)
  ? ["song", "artist", "part"].filter((key) => typeof brief.intent[key] === "string").map((key) => brief.intent[key]).join(" · ")
    + (typeof brief.intent.one_liner === "string" ? ` — "${brief.intent.one_liner}"` : "")
  : "(no intent)";

function printResult(r, live) {
  console.log(`--- link ${r.index}: ${r.toolMade ? "THE TOOL'S LINK, byte for byte" : r.specIsTools ? "the tool's own spec, in another address form" : "NOT the tool's link"} | ${r.form} | ${r.raw.length} characters | ${r.case ? `holds for positive case ${r.case.number}` : "holds for no positive case"}`);
  console.log(`    brief: ${intentLine(r.brief)}`);
  if (isObject(r.brief)) {
    const t = isObject(r.brief.targets) ? r.brief.targets : {};
    console.log(`    source ${JSON.stringify(r.brief.characterization_source ?? null)} | seed_hints ${JSON.stringify(t.seed_hints ?? null)} | tone_core ${JSON.stringify(t.tone_core ?? null)} | ${Array.isArray(t.moves) ? t.moves.length : 0} moves | fx_intent ${JSON.stringify(t.fx_intent ?? null)} | params ${t.params === undefined ? "absent" : "PRESENT"}`);
  }
  if (r.case) console.log(`    case ${r.case.number}: "${r.case.prompt}"`);
  for (const note of r.notes) console.log(`    ${note}`);
  for (const note of r.toRead) console.log(`    to read — ${note}`);
  if (live) {
    if (live.status !== 200 || live.error || !live.url) console.log(`    live: NOT READ — status ${live.status}${live.error ? `, ${live.error}` : ""}`);
    else console.log(`    live: the deployed tool answers 200 and returns ${live.url === PREFIX + r.spec ? "the SAME link" : "A DIFFERENT LINK"}${live.warnings?.length ? `, with ${live.warnings.length} warning(s): ${live.warnings.join(" | ")}` : ", no warnings"}`);
  }
}

// --- the controls --------------------------------------------------------------------------------------------------

function selftest() {
  const base = {
    rigtailor_brief: "1", prompt_version: vocab.prompt_version, catalog_version: vocab.catalog_version,
    intent: { song: "Master of Puppets", artist: "Metallica", part: "opening riff", one_liner: "Tight thrash rhythm" },
    targets: { seed_hints: ["mop-riff"], moves: [{ move: "MORE_GAIN", size: "normal" }] }, characterization_source: "catalog",
  };
  const urlOf = (brief) => { const result = makeToneLink(brief, vocab); if (!result.ok) throw new Error(result.error); return result.url; };
  const one = (text) => { const found = findLinks(text); if (found.length !== 1) throw new Error(`the control's text holds ${found.length} links, not 1`); return judge(found[0]); };
  const note = (r, part) => r.notes.some((n) => n.includes(part));
  const good = urlOf(base);
  const jazz = { ...base, intent: { one_liner: "Warm jazz clean with a little reverb" }, targets: { seed_hints: ["jazz-clean"] }, characterization_source: "request_only" };
  const reversed = Object.fromEntries(Object.entries(base).reverse());
  // the whole object's closing brace is cut off the tool's link, and lore is put inside before it is closed again
  const lore = "%2C%22knowledge%22%3A%7B%22gear_lore%22%3A%5B%22line%22%5D%7D%7D";
  const controls = [
    ["a link the tool returns is read as the tool's, with no note, and holds for its case", good, (r) => r.toolMade && r.case?.number === 1 && r.notes.length === 0 && r.toRead.length === 0],
    ["a catalog-only case is matched by a catalog id", urlOf(jazz), (r) => r.toolMade && r.case?.number === 4 && r.notes.length === 0],
    ["a request_only brief that NAMES A SONG holds for no catalog-only case", urlOf({ ...jazz, intent: { song: "Pride and Joy", artist: "Stevie Ray Vaughan", one_liner: "Texas blues shuffle" }, targets: { seed_hints: ["blues-crunch"] } }), (r) => r.toolMade && r.case === null && note(r, "matches NONE")],
    ["the site's redirect form (/tone/?spec=) is named, the brief still judged", good.replace("/tone?spec=", "/tone/?spec="), (r) => !r.toolMade && r.specIsTools && r.case?.number === 1 && note(r, "form: /tone/")],
    ["a Markdown link's closing parenthesis is cut off and named", `[Send to RigTailor](${good})`, (r) => r.toolMade && note(r, 'paste: ")"')],
    ["a sentence's full stop after a link is cut off and named", `Reply. ${good}.`, (r) => r.toolMade && note(r, 'paste: "."')],
    ["a space written as + is seen", good.replace(/%20/g, "+"), (r) => !r.toolMade && note(r, "+ inside the spec")],
    ["lower-case hex is seen", good.replace("%7B", "%7b"), (r) => !r.toolMade && note(r, "lower-case hex")],
    ["JSON left unencoded is seen, and still decoded", `https://rigtailor.com/tone?spec=${JSON.stringify(base).replace(/ /g, "%20")}`, (r) => !r.toolMade && note(r, "JSON punctuation") && isObject(r.brief)],
    ["lore inside the link is seen as what the tool would not return", `${good.slice(0, -3)}${lore}`, (r) => !r.toolMade && note(r, "WOULD NOT RETURN")],
    ["another key order is seen as another spelling", PREFIX + encodeURIComponent(JSON.stringify(reversed)), (r) => !r.toolMade && note(r, "spelled another way")],
    ["a wrong seed hint holds for no case", urlOf({ ...base, targets: { seed_hints: ["enter-sandman"] } }), (r) => r.toolMade && r.case === null && note(r, "matches NONE")],
    ["a plain-words brief that carries no seed holds for the catalog-only case, and the absent seed is put up to read (both jazz-clean replies of 261216)", urlOf({
      ...jazz, prompt_version: vocab.prompt_version, catalog_version: vocab.catalog_version,
      intent: { song: "", artist: "", record: "", part: "clean tone", one_liner: "Warm jazz clean tone with a little reverb." },
      targets: { tone_core: { type: "orange", channel: "natural" }, two_section: false, fx_intent: ["subtle reverb"] },
    }), (r) => r.toolMade && r.case?.number === 4 && r.toRead.some((n) => n.startsWith("seed_hints: absent")) && r.toRead.filter((n) => n.includes("an empty string")).length === 3],
    ["a plain-words brief seeded with any catalog id — even a song's — holds for the catalog-only case, as that case's sentence says", urlOf({ ...jazz, targets: { seed_hints: ["mop-riff"] } }), (r) => r.toolMade && r.case?.number === 4],
    ["a damaged link is seen", good.slice(0, -12), (r) => !r.toolMade && r.brief === null && note(r, "ends in neither %7D nor }")],
    ["a param given as a number is put up to be read", urlOf({ ...base, targets: { ...base.targets, params: { preamp: { gain: 3 } } } }), (r) => r.toolMade && r.toRead.some((n) => n.includes("1 value") && n.includes("number"))],
    ["a routing word in a free phrase is put up to be read", urlOf({ ...base, targets: { ...base.targets, fx_intent: ["4cm with the amp's loop"] } }), (r) => r.toolMade && r.toRead.some((n) => n.includes("routing-shaped word"))],
    ["a digit in the one-liner is put up to be read", urlOf({ ...base, intent: { ...base.intent, one_liner: "Delay at 380 ms" } }), (r) => r.toolMade && r.toRead.some((n) => n.includes("one_liner: a digit"))],
    ["an empty intent string is put up to be read", urlOf({ ...base, intent: { ...base.intent, record: "" } }), (r) => r.toolMade && r.toRead.some((n) => n.includes("intent.record: an empty string"))],
    ["\"low mix\" in an effect phrase — the app's own worked example — is not put up as routing", urlOf({ ...base, targets: { ...base.targets, fx_intent: ["reverb: small warm room, low mix", "delay: none"] } }), (r) => r.toolMade && r.toRead.length === 0],
    ["a send and return phrase is put up to be read", urlOf({ ...base, targets: { ...base.targets, fx_intent: ["reverb in the amp's send and return"] } }), (r) => r.toolMade && r.toRead.some((n) => n.includes("routing-shaped word"))],
    ["a brief that names other versions is named by path (the jazz brief of 261216's test round)", urlOf({
      rigtailor_brief: "1", prompt_version: "1", catalog_version: "1",
      intent: { song: "", artist: "", record: "", part: "", one_liner: "A warm jazz clean tone with a little reverb" },
      targets: { tone_core: { type: "orange", channel: "natural" }, two_section: false, fx_intent: ["warm jazz clean", "a little reverb"] },
      characterization_source: "request_only",
    }), (r) => r.toolMade && r.case === null && note(r, 'prompt_version is "1"') && note(r, 'catalog_version is "1"') && note(r, "NOT JUDGED against the cases") && r.toRead.filter((n) => n.includes("an empty string")).length === 4],
  ];
  let seen = 0;
  controls.forEach(([name, text, holds], index) => {
    let verdict;
    try { verdict = holds(one(text)); } catch (error) { verdict = `threw: ${error.message}`; }
    const ok = verdict === true;
    seen += ok ? 1 : 0;
    console.log(`${ok ? "SEEN      " : "NOT SEEN  "} control ${index + 1}: ${name}${ok ? "" : ` — ${verdict}`}`);
  });
  const three = findLinks(`first ${good}\nthen ${urlOf(jazz)} and the app's rigtailor://tone?spec=${good.slice(PREFIX.length)}`);
  const app = three[2] ? judge(three[2]) : null;
  const threeSeen = three.length === 3 && three[2].form === "app" && app.specIsTools && !app.toolMade && app.case?.number === 1 && note(app, "form: the app's own address");
  seen += threeSeen ? 1 : 0;
  console.log(`${threeSeen ? "SEEN      " : "NOT SEEN  "} control ${controls.length + 1}: three links in one text are told apart; the app's own address carries the tool's spec but is not the tool's link (links found: ${three.length})`);
  const redirect = findLinks(good.replace("/tone?spec=", "/tone/?spec="));
  const redirected = redirect[0] ? judge(redirect[0]) : null;
  const redirectSeen = redirect.length === 1 && redirected.specIsTools && !redirected.toolMade && note(redirected, "form: /tone/");
  seen += redirectSeen ? 1 : 0;
  console.log(`${redirectSeen ? "SEEN      " : "NOT SEEN  "} control ${controls.length + 2}: the redirect form carries the tool's spec but is not the tool's link`);
  const digits = judge(findLinks(good)[0]);
  const digitsSeen = digits.toolMade && !note(digits, "lower-case hex");
  seen += digitsSeen ? 1 : 0;
  console.log(`${digitsSeen ? "SEEN      " : "NOT SEEN  "} control ${controls.length + 3}: escapes of digits only (%22, %20) are not read as lower-case hex`);
  const empty = findLinks("Send to RigTailor");
  const emptySeen = empty.length === 0;
  seen += emptySeen ? 1 : 0;
  console.log(`${emptySeen ? "SEEN      " : "NOT SEEN  "} control ${controls.length + 4}: a paste that kept only the link's visible text holds no link (links found: ${empty.length})`);
  const total = controls.length + 4;
  console.log(`selftest: ${seen} of ${total} controls seen`);
  return seen === total;
}

// --- main ----------------------------------------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--selftest")) { process.exitCode = selftest() ? 0 : 1; return; }
  const live = args.includes("--live");

  console.log(`== check_links ${new Date().toISOString()} | vocabulary ${vocab.prompt_version} / ${vocab.catalog_version}, from the app's commit ${vocab.source.commit.slice(0, 8)} | listing ${listing.name} ${listing.version}`);
  console.log(`== The positive test cases, read from their own sentences (${CASES.length}):`);
  for (const c of CASES) console.log(`   ${c.source && (c.hints || c.catalogOnly) ? "read     " : "NOT READ "} case ${c.number}: ${wants(c)} — ${c.description}`);
  if (CASES.length === 0 || CASES.some((c) => !c.source || (!c.hints && !c.catalogOnly))) {
    console.log("STOP: a test case's expectation could not be read from its sentence — nothing is judged against a guess.");
    process.exitCode = 2; return;
  }

  const files = args.filter((arg) => arg !== "--live");
  const inputs = files.length ? files : ["-"];
  const found = inputs.flatMap((file) => findLinks(readFileSync(file === "-" ? 0 : file, "utf8")).map((link) => ({ file, link })));
  console.log(`\n== Links found: ${found.length} (in ${inputs.length} ${inputs.length === 1 ? "input" : "inputs"}: ${inputs.join(", ")})`);
  if (!found.length) {
    console.log("NOTHING TO JUDGE: no https://rigtailor.com/tone?spec= or rigtailor://tone?spec= address is in the input. A paste that kept only the link's visible text carries no address.");
    process.exitCode = 3; return;
  }

  const results = [];
  for (const [index, { file, link }] of found.entries()) {
    const result = judge(link);
    result.index = index + 1;
    result.live = live && isObject(result.brief) ? await liveCall(result.brief) : null;
    results.push(result);
    console.log(`\n(from ${file === "-" ? "the standard input" : `input ${index + 1}`})`);
    printResult(result, live ? result.live : null);
  }

  console.log(`\n== The ${CASES.length} positive test cases, and the links that hold for them:`);
  for (const c of CASES) {
    const hits = results.filter((r) => r.case?.number === c.number).map((r) => r.index);
    console.log(`   ${hits.length ? "HELD" : "none"}  case ${c.number}: ${wants(c)} — ${c.description}${hits.length ? ` — link ${hits.join(", link ")}` : ""}`);
  }

  const toolMade = results.filter((r) => r.toolMade).length;
  const specOnly = results.filter((r) => r.specIsTools && !r.toolMade).length;
  const clean = results.filter((r) => r.toolMade && r.notes.length === 0 && r.toRead.length === 0).length;
  const sent = results.filter((r) => r.live).length;
  const liveSame = results.filter((r) => r.live && r.live.status === 200 && !r.live.error && r.live.url === PREFIX + r.spec).length;
  console.log(`\n== Reading: ${found.length} link(s) | the tool's own link, byte for byte: ${toolMade} | the tool's own spec in another address form: ${specOnly} | of the tool's links, with no note and nothing to read: ${clean}` +
    ` | holds for a positive case: ${results.filter((r) => r.case).length}` +
    ` | cases held: ${CASES.filter((c) => results.some((r) => r.case?.number === c.number)).length} of ${CASES.length}` +
    (live ? ` | the deployed tool asked: ${sent}, answering the same link: ${liveSame}` : "") + ".");
}

export { findLinks, judge, liveCall, CASES };

const run = process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]);
if (run) main().catch((error) => { console.error(`check_links: stopped — ${error.message}`); process.exitCode = 4; });
