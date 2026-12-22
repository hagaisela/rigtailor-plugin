import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.mjs";
import vocab from "../src/vocab.js";

// The Worker answered in process, the way a host hands it a request. (A host always sets the Host header;
// Node's Request does not, so every request here carries it — without it the handler answers "Missing Host
// header", which is its own reading, not a fault of the server.)

const URL_ = "https://rigtailor.com/mcp";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const JSON_HEADERS = { host: "rigtailor.com", "content-type": "application/json", accept: "application/json, text/event-stream" };

const rpc = (message, headers = {}, body) => worker.fetch(new Request(URL_, {
  method: "POST",
  headers: { ...JSON_HEADERS, ...headers },
  body: body ?? JSON.stringify(message),
}), {}, ctx);

/** The 2025 request form is answered as one server-sent event; read the JSON it carries. */
async function answer(response) {
  const text = await response.text();
  const line = text.split("\n").find((l) => l.startsWith("data: "));
  return line ? JSON.parse(line.slice(6)) : null;
}

const brief = {
  rigtailor_brief: "1",
  prompt_version: vocab.prompt_version,
  catalog_version: vocab.catalog_version,
  intent: { song: "Enter Sandman", artist: "Metallica", part: "main riff", one_liner: "Dark, tight, mid-scooped metal" },
  targets: { tone_core: { type: "gt_model", model: "RECTI STACK" }, seed_hints: ["enter-sandman"], moves: [{ move: "TIGHTER", size: "normal" }] },
  characterization_source: "catalog",
};
const call = (args, id = 9) => rpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "make_tone_link", arguments: args } });

test("a client of the 2025 generation is served statelessly: initialize, a notification, tools/list", async () => {
  const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
  assert.equal(init.status, 200);
  const hello = (await answer(init)).result;
  assert.equal(hello.protocolVersion, "2025-06-18");
  assert.deepEqual(hello.serverInfo, { name: "rigtailor", version: "1.0.0" });
  assert.ok(hello.instructions.startsWith("RigTailor's Tone Brief server."));
  assert.ok(Object.keys(hello.capabilities).join() === "tools");

  const noted = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(noted.status, 202);

  const listed = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(listed.status, 200);
  assert.match(listed.headers.get("content-type"), /text\/event-stream/);
  const { tools } = (await answer(listed)).result;
  assert.equal(tools.length, 1);
  const [tool] = tools;
  assert.equal(tool.name, "make_tone_link");
  assert.equal(tool.title, "Make a Send to RigTailor link");
  assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ["brief"]);
  assert.deepEqual(tool.inputSchema.required, ["brief"]);
  assert.deepEqual(Object.keys(tool.outputSchema.properties), ["url", "warnings", "kept_out", "link_characters"]);
  assert.ok(tool.description.length <= 1024, `description ${tool.description.length} characters`);
  for (const text of [tool.description, tool.inputSchema.properties.brief.description]) {
    assert.ok(!/\bfree\b|\bprice|\bsubscription|\bdiscount|\btrial\b/i.test(text), "no price words in what the directory shows");
  }
});

test("a tool call with a brief answers a link that decodes to the brief's essentials", async () => {
  const response = await call({ brief });
  assert.equal(response.status, 200);
  const { result } = await answer(response);
  assert.notEqual(result.isError, true);
  assert.equal(result.structuredContent.warnings.length, 0);
  assert.equal(result.structuredContent.link_characters, result.structuredContent.url.length);
  const decoded = JSON.parse(new URL(result.structuredContent.url).searchParams.get("spec"));
  assert.deepEqual(decoded, brief);
  assert.ok(result.content[0].text.includes(result.structuredContent.url));
});

test("a brief carrying another version's echoes still gets its link, and the answer carries the warnings the app's own flag would raise", async () => {
  const response = await call({ brief: { ...brief, prompt_version: "1", catalog_version: "1" } });
  assert.equal(response.status, 200);
  const { result } = await answer(response);
  assert.notEqual(result.isError, true);
  assert.deepEqual(Object.keys(result.structuredContent), ["url", "warnings", "kept_out", "link_characters"]);
  assert.equal(result.structuredContent.warnings.length, 2);
  assert.match(result.structuredContent.warnings[0], new RegExp(`^prompt_version: "1" is not "${vocab.prompt_version}"`));
  assert.match(result.structuredContent.warnings[1], /^catalog_version: "1" is not "2026-12-14"/);
  assert.match(result.content[0].text, /written by older instructions\. Repair the versions and call again:/);
  assert.ok(!result.content[0].text.includes("The app will not use these parts"));
  const decoded = JSON.parse(new URL(result.structuredContent.url).searchParams.get("spec"));
  assert.equal(decoded.prompt_version, "1");
  assert.equal(decoded.catalog_version, "1");
});

test("a tool call that is not a Tone Brief is an error result, never a link and never a crash", async () => {
  // An object that is not a Tone Brief reaches the tool; a value that is not an object is stopped by the schema.
  for (const [args, opening] of [
    [{ brief: { song: "no sentinel" } }, "No link was made."],
    [{ brief: { rigtailor_brief: "2" } }, "No link was made."],
    [{ brief: "text" }, "Input validation error:"],
    [{ brief: [] }, "Input validation error:"],
  ]) {
    const { result } = await answer(await call(args));
    assert.equal(result.isError, true, JSON.stringify(args));
    assert.ok(result.content[0].text.startsWith(opening), `${JSON.stringify(args)} — ${result.content[0].text}`);
    assert.equal(result.structuredContent, undefined);
    assert.ok(!result.content[0].text.includes("rigtailor.com/tone?spec="));
  }
  const { result } = await answer(await call({}));
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Invalid arguments for tool make_tone_link/);
});

test("a tool that does not exist is a JSON-RPC error; a wrong route is not served", async () => {
  const missing = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "roll_dice", arguments: {} } });
  assert.equal(missing.status, 200);
  assert.ok((await answer(missing)).error);

  const elsewhere = await worker.fetch(new Request("https://rigtailor.com/other", { method: "POST", headers: JSON_HEADERS, body: "{}" }), {}, ctx);
  assert.ok(elsewhere.status >= 400);
});

test("the 2025 session operations are refused in stateless serving, and so is a browser", async () => {
  for (const method of ["GET", "DELETE"]) {
    const response = await worker.fetch(new Request(URL_, { method, headers: { host: "rigtailor.com", accept: "text/event-stream" } }), {}, ctx);
    assert.equal(response.status, 405, method);
  }
  const browser = await worker.fetch(new Request(URL_, { headers: { host: "rigtailor.com", accept: "text/html" } }), {}, ctx);
  assert.equal(browser.status, 405);
});

test("a body over 64 KB is refused before it is read; one under it is served", async () => {
  // A host always states the length of a body it hands over (Node's Request does not), as a browser or a
  // server-to-server client always does.
  const withLength = (message) => {
    const body = JSON.stringify(message);
    return rpc(null, { "content-length": String(Buffer.byteLength(body)) }, body);
  };
  // The padding sits inside the tool's arguments, where a large value is a valid (if useless) brief.
  const padded = (id, size) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "make_tone_link", arguments: { brief: { rigtailor_brief: "1", pad: "x".repeat(size) } } } });
  const refused = await withLength(padded(4, 70 * 1024));
  assert.equal(refused.status, 413);
  assert.equal((await refused.text()).trim(), "Payload too large");

  const served = await withLength(padded(5, 60 * 1024));
  assert.equal(served.status, 200);
  assert.match((await answer(served)).result.content[0].text, /^Send to RigTailor link/);
});

// Until 2026-12-15 this test asserted the opposite — that another site's Origin is refused — and the desktop app
// answered "failed to load plugin connection": ChatGPT's own origins ARE another site's. A public, stateless tool
// with nothing stored has nothing an Origin check could protect.
test("every Origin is served — ChatGPT's, a desktop app's, an opaque one — and a preflight is answered", async () => {
  const list = { jsonrpc: "2.0", id: 6, method: "tools/list" };
  for (const origin of [
    "https://chatgpt.com", "https://chatgpt.com/", "https://codex.app", "app://codex", "electron://app", "null",
    "https://rigtailor.com", "http://localhost:5173", "tauri://localhost", "https://anything.example",
  ]) {
    const response = await rpc(list, { origin });
    assert.equal(response.status, 200, `Origin: ${origin}`);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", `the CORS header for Origin: ${origin}`);
  }
  assert.equal((await rpc(list)).status, 200, "a client that sends no Origin is served");

  const preflight = await worker.fetch(new Request(URL_, {
    method: "OPTIONS",
    headers: { host: "rigtailor.com", origin: "https://chatgpt.com", "access-control-request-method": "POST",
      "access-control-request-headers": "content-type,mcp-protocol-version" },
  }), {}, ctx);
  assert.ok(preflight.status < 300, `preflight ${preflight.status}`);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /mcp-protocol-version/i);
});

test("the challenge address answers only when a token is set, and then exactly that token", async () => {
  const challenge = (env) => worker.fetch(new Request("https://rigtailor.com/.well-known/openai-apps-challenge", { headers: { host: "rigtailor.com" } }), env, ctx);
  const none = await challenge({});
  assert.equal(none.status, 404);
  const set = await challenge({ OPENAI_APPS_CHALLENGE: "the-exact-token" });
  assert.equal(set.status, 200);
  assert.match(set.headers.get("content-type"), /^text\/plain/);
  assert.equal(await set.text(), "the-exact-token");
});

test("the addresses an MCP client reads to find a sign-in page answer a plain 404: this server has no sign-in", async () => {
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-authorization-server"]) {
    const response = await worker.fetch(new Request(`https://rigtailor.com${path}`, { headers: { host: "rigtailor.com" } }), {}, ctx);
    assert.equal(response.status, 404, path);
    assert.equal((await response.text()).trim(), "Not found");
  }
});

test("the log carries a fixed word per outcome and never a value from the brief", async () => {
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    await answer(await call({ brief }));
    await answer(await call({ brief: { song: "SECRET-SONG-NAME" } }));
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(70 * 1024) } });
    await worker.fetch(new Request(URL_, { method: "POST", headers: { ...JSON_HEADERS, "content-length": String(Buffer.byteLength(body)) }, body }), {}, ctx);
  } finally {
    console.log = log;
  }
  assert.deepEqual(lines.filter((l) => l.includes("make_tone_link") || l.includes("body refused")), [
    "make_tone_link: link",
    "make_tone_link: not_a_brief",
    "rigtailor-mcp: body refused",
  ]);
});
