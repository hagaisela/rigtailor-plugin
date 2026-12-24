// A real MCP client of the current generation (the TypeScript SDK v2), run against a server address:
//   node clients/v2-client.mjs http://127.0.0.1:8797/mcp
// Prints what it reads and exits 1 on any outcome it did not expect.
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const url = process.argv[2] ?? "http://127.0.0.1:8797/mcp";
const client = new Client({ name: "rigtailor-check-v2", version: "1.0.0" });
const transport = new StreamableHTTPClientTransport(new URL(url));
await client.connect(transport);

const { tools } = await client.listTools();
console.log(`connected with the SDK v2 client; tools: ${tools.map((tool) => `${tool.name} [${JSON.stringify(tool.annotations)}]`).join(", ")}`);
assert.equal(tools.length, 1);
assert.equal(tools[0].name, "make_tone_link");
assert.deepEqual(tools[0].annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false });

const brief = {
  rigtailor_brief: "1",
  prompt_version: "2.4",
  catalog_version: "2026-12-14",
  intent: { song: "Pride and Joy", artist: "Stevie Ray Vaughan", part: "riff", one_liner: "Texas blues: clean-ish amp, Tube Screamer bite" },
  targets: { seed_hints: ["pride-and-joy"], moves: [{ move: "MORE_BOOST", size: "normal" }] },
  characterization_source: "catalog",
};
const good = await client.callTool({ name: "make_tone_link", arguments: { brief } });
assert.ok(!good.isError, JSON.stringify(good));
assert.ok(good.structuredContent.url.startsWith("https://rigtailor.com/tone?spec="));
assert.deepEqual(good.structuredContent.warnings, []);
console.log(`call with a brief: link of ${good.structuredContent.link_characters} characters, no warnings`);

const bad = await client.callTool({ name: "make_tone_link", arguments: { brief: { song: "no sentinel here" } } });
assert.equal(bad.isError, true);
console.log(`call without a brief: isError — ${bad.content[0].text}`);

await client.close();
console.log("v2 client: every reading as expected");
