// A real MCP client of the 2025 generation (the TypeScript SDK v1, the one OpenAI's own examples import),
// run against a server address:   node clients/v1-client.mjs http://127.0.0.1:8797/mcp
// Prints what it reads and exits 1 on any outcome it did not expect.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:8797/mcp");
const transport = new StreamableHTTPClientTransport(url);
const client = new Client({ name: "rigtailor-check-v1", version: "1.0.0" });
await client.connect(transport);

const info = client.getServerVersion();
console.log(`connected with the SDK v1 client: server ${info?.name} ${info?.version}`);
console.log(`instructions: ${client.getInstructions()}`);

const { tools } = await client.listTools();
console.log(`tools: ${tools.map((tool) => `${tool.name} [${JSON.stringify(tool.annotations)}]`).join(", ")}`);
assert.equal(tools.length, 1);
assert.equal(tools[0].name, "make_tone_link");
assert.deepEqual(tools[0].annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false });

const brief = {
  rigtailor_brief: "1",
  prompt_version: "2.4",
  catalog_version: "2026-12-14",
  intent: { song: "Come as You Are", artist: "Nirvana", part: "intro", one_liner: "Wet, dark chorus over a clean, small amp" },
  knowledge: { gear_lore: ["A small amp with the chorus pedal always on"] },
  targets: {
    tone_core: { type: "gt_model", model: "X-CRUNCH" },
    two_section: false,
    seed_hints: ["come-as-you-are"],
    moves: [{ move: "MORE_CHORUS", size: "normal" }, { move: "MORE_MODULATION", size: "large" }],
    fx_intent: ["chorus: deep and wet"],
  },
  characterization_source: "catalog",
};
const good = await client.callTool({ name: "make_tone_link", arguments: { brief } });
assert.ok(!good.isError, JSON.stringify(good));
assert.ok(good.structuredContent.url.startsWith("https://rigtailor.com/tone?spec="));
assert.equal(good.structuredContent.warnings.length, 1);
assert.equal(good.structuredContent.kept_out.length, 1);
const decoded = JSON.parse(new URL(good.structuredContent.url).searchParams.get("spec"));
assert.equal(decoded.targets.seed_hints[0], "come-as-you-are");
assert.equal(decoded.targets.moves.length, 1);
console.log(`call with a brief: link of ${good.structuredContent.link_characters} characters`);
console.log(`  warnings: ${JSON.stringify(good.structuredContent.warnings)}`);
console.log(`  kept out: ${JSON.stringify(good.structuredContent.kept_out)}`);

const bad = await client.callTool({ name: "make_tone_link", arguments: { brief: { song: "no sentinel here" } } });
assert.equal(bad.isError, true);
console.log(`call without a brief: isError — ${bad.content[0].text}`);

const wrong = await client.callTool({ name: "make_tone_link", arguments: {} });
assert.equal(wrong.isError, true);
console.log(`call with wrong arguments: isError — ${wrong.content[0].text.slice(0, 90)}…`);

const unknown = await client.callTool({ name: "no_such_tool", arguments: {} }).catch((error) => error);
console.log(`call of a tool that does not exist: ${unknown instanceof Error ? `an error (${unknown.constructor.name})` : "a result"}`);

await client.close();
console.log("v1 client: every reading as expected");
