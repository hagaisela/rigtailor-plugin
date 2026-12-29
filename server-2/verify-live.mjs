// Reads the LIVE server-2 — the Worker rigtailor-mcp-2 at https://rigtailor.com/mcp since 2026-12-29, and at its second door
// https://rigtailor.com/mcp2 since 2026-12-30 — against what it must serve at both doors; and the site. initialize and
// tools/list only — never tools/call. Writes nothing.
//
//   node verify-live.mjs                       (from this folder: the live server at /mcp, its second door /mcp2 and the site)
//   node verify-live.mjs <server-2> <second door> <site home>   (other addresses)
//
// Read 2026-12-17 after the trial's first deploy (build 1, "skill"): 12 hold, 0 fail. It reads whichever build
// src/variant.mjs names — run it from the folder whose build was deployed. Read a deploy again after a pause of about
// thirty seconds: the first reading can straddle two versions.
// From 2026-12-29 to 2026-12-30 the second address was the RETIRED one, and this reader checked that it answered no MCP
// server; it is a door of this Worker again, and the reader checks that it answers exactly what /mcp answers.
const [, , TRIAL = "https://rigtailor.com/mcp", SECOND = "https://rigtailor.com/mcp2", HOME = "https://rigtailor.com/"] = process.argv;
// The Worker module itself, answered in process as the tests answer it: this build's variant, version and instructions.
const { BUILD } = await import(new URL("./src/index.mjs", import.meta.url).href).then((m) => ({ BUILD: m.SERVER }));
const { COMPACT_RULES } = await import(new URL("./src/variant.mjs", import.meta.url).href);
const { SKILL_TEXT } = await import(new URL("./src/skill-text.mjs", import.meta.url).href);
const VARIANT_TEXT = BUILD.variant === "skill" ? SKILL_TEXT : BUILD.variant === "compact" ? COMPACT_RULES : "";
// The builds whose rules travel in the tool's descriptions and reply, not in the server's instructions.
const TOOLSIDE_LIKE = ["toolside", "cards"].includes(BUILD.variant);
const UA = "rigtailor-owner-probe/1.0 (read-only; initialize and tools/list only)";
const INTRO_LENGTH = 293; // the reviewed server's instructions, read 2026-12-16
// What the build must serve beyond the introduction: its variant's text, or nothing for toolside.
const EXPECTED_LENGTH = VARIANT_TEXT ? INTRO_LENGTH + 2 + VARIANT_TEXT.length : INTRO_LENGTH;

async function rpc(url, message, origin) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": UA };
  if (origin) headers.Origin = origin;
  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(message) });
  const text = await response.text();
  let msg = null;
  for (const line of text.split("\n")) {
    const s = line.trim();
    const payload = s.startsWith("data:") ? s.slice(5).trim() : s.startsWith("{") ? s : "";
    if (!payload) continue;
    try { msg = JSON.parse(payload); break; } catch { /* not this line */ }
  }
  return { status: response.status, type: response.headers.get("content-type"), cors: response.headers.get("access-control-allow-origin"), result: msg?.result };
}
const initialize = (origin) => ({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "rigtailor-owner-probe", version: "1.0" } } });

let holds = 0, fails = 0;
const check = (label, ok, detail = "") => { ok ? holds++ : fails++; console.log(`${ok ? "HOLDS" : "FAILS"}  ${label}${detail && !ok ? ` — ${detail}` : ""}`); };

// ---- server-2 ----
const get = await fetch(TRIAL, { method: "GET", headers: { Accept: "text/event-stream", "User-Agent": UA } }).catch((e) => ({ status: `error ${e.message}` }));
check("server-2: GET answers 405", get.status === 405, `GET answered ${get.status}`);

const t = await rpc(TRIAL, initialize());
check("server-2: initialize answers 200 as an event stream", t.status === 200 && /event-stream/.test(t.type ?? ""), `status ${t.status}, ${t.type}`);
check("server-2: asked for 2025-11-25, answers 2025-11-25", t.result?.protocolVersion === "2025-11-25", `answered ${t.result?.protocolVersion}`);
check(`server-2: names itself rigtailor, the version this folder builds (${BUILD.version})`, t.result?.serverInfo?.name === "rigtailor" && t.result?.serverInfo?.version === BUILD.version, JSON.stringify(t.result?.serverInfo));
const served = t.result?.instructions ?? "";
console.log(`       (this folder's build: "${BUILD.variant}", ${BUILD.instructions.length} characters of instructions; the variant's own text: ${VARIANT_TEXT.length})`);
check("server-2: its instructions BEGIN with the reviewed server's introduction", served.startsWith("RigTailor's Tone Brief server."), served.slice(0, 60));
check(`server-2: its instructions are exactly this folder's build, served whole`, served === BUILD.instructions && served.endsWith(VARIANT_TEXT), `served ${served.length} characters; this folder's build ${BUILD.instructions.length}; the last 40 served: ${JSON.stringify(served.slice(-40))}`);
check("server-2: their length is the introduction + the build's text, nothing else", served.length === EXPECTED_LENGTH, `${served.length} characters served; expected ${EXPECTED_LENGTH}`);
if (!TOOLSIDE_LIKE) {
  check("server-2: the instructions name the Master of Puppets recipe", served.includes(BUILD.variant === "skill" ? "mop-riff — Master of Puppets riff" : "mop-riff (Master of Puppets riff)"));
} else {
  // toolside: the instructions are the reviewed introduction alone, so the recipe must be named by what the tool list delivers.
  check("server-2 (toolside): the instructions are the reviewed introduction ALONE — 293 characters, no rule text", served.length === INTRO_LENGTH, `${served.length} characters`);
}

const g = await rpc(TRIAL, initialize("https://gemini.google.com"));
check("server-2: a request from Gemini's origin is served 200 with the wildcard CORS header", g.status === 200 && g.cors === "*", `status ${g.status}, CORS ${g.cors}`);

const listed = await rpc(TRIAL, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
const [tool, ...rest] = listed.result?.tools ?? [];
check("server-2: one tool, make_tone_link, read-only", listed.status === 200 && rest.length === 0 && tool?.name === "make_tone_link" && tool?.annotations?.readOnlyHint === true && tool?.annotations?.destructiveHint === false, JSON.stringify(listed.result?.tools?.map((x) => x.name)));
console.log(`       (the tool's description: ${tool?.description?.length} characters; the brief field's: ${tool?.inputSchema?.properties?.brief?.description?.length})`);
if (TOOLSIDE_LIKE) {
  const field = tool?.inputSchema?.properties?.brief?.description ?? "";
  check("server-2 (toolside): the tool's description states the reply's shape", (tool?.description ?? "").includes("at most two sentences about the tone") && (tool?.description ?? "").includes("no settings, knob values, routing or parameter numbers"));
  check("server-2: the tool's description states what the link does — the pedal's temporary memory, never a user slot — within 1,024 characters", (tool?.description ?? "").endsWith("which puts the tone in the pedal's temporary memory, never in a user slot.") && (tool?.description ?? "").length <= 1024, `${tool?.description?.length} characters`);
  check("server-2 (toolside): the brief's description names both versions and the Master of Puppets recipe, and no longer points at instructions",
    field.includes(`"prompt_version": "${(await import(new URL("./src/vocab.js", import.meta.url).href)).default.prompt_version}"`) && field.includes(`"catalog_version": "2026-12-14"`) && field.includes("mop-riff (Master of Puppets)") && !field.includes("as your instructions name them"), field.slice(0, 160));
  if (BUILD.variant === "cards") {
    const { default: vocab } = await import(new URL("./src/vocab.js", import.meta.url).href);
    const missingMoves = vocab.moves.filter((move) => !field.includes(move));
    const missingModels = vocab.aird_models.filter((model) => !field.includes(model));
    check("server-2 (cards): the brief's description spells out every move, every amp model and the sizes, and demands both versions",
      missingMoves.length === 0 && missingModels.length === 0 && vocab.sizes.every((size) => field.includes(`"${size}"`)) && field.includes("EVERY brief carries BOTH"),
      `${missingMoves.length} of ${vocab.moves.length} moves and ${missingModels.length} of ${vocab.aird_models.length} amp models missing`);
  }
}

// ---- the second door and the site ----
// /mcp2 is a second route to THIS Worker since 2026-12-30 (the live Claude directory listing binds it until Anthropic re-points
// the listing to /mcp): it must answer exactly what /mcp answers — the same server, the same instructions, the same one tool.
const s = await rpc(SECOND, initialize());
check("the second door answers the same server — rigtailor, this folder's version, the same instructions", s.status === 200 && s.result?.serverInfo?.name === "rigtailor" && s.result?.serverInfo?.version === BUILD.version && s.result?.instructions === served, `status ${s.status}, ${JSON.stringify(s.result?.serverInfo)}`);
const listed2 = await rpc(SECOND, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
check("the second door lists the same one tool, read-only", JSON.stringify(listed2.result?.tools) === JSON.stringify(listed.result?.tools), JSON.stringify(listed2.result?.tools?.map((x) => x.name)));
console.log(`       (the second door answered ${s.status} as ${s.type})`);
const home = await fetch(HOME, { headers: { "User-Agent": UA } }).catch((e) => ({ status: `error ${e.message}`, text: async () => "" }));
const homeText = home.status === 200 ? await home.text() : "";
check("site: the home page answers 200 with its own title", home.status === 200 && /<title[^>]*>RigTailor — tone in plain words<\/title>/i.test(homeText), `status ${home.status}`);

console.log(`\n${holds} hold, ${fails} fail`);
process.exit(fails ? 1 : 0);
