// The TRIAL's "cards" build: the brief's description spells out the cards Gemini was guessing at — and every name it
// lists is one the tool itself accepts. The description is read from the Worker, the way a client receives it.
import assert from "node:assert/strict";
import test from "node:test";

import worker, { TRIAL } from "../src/index.mjs";
import { makeToneLink } from "../src/brief.mjs";
import vocab from "../src/vocab.js";

const skip = TRIAL.variant !== "cards" && "this row is for the cards build";

/** The `brief` parameter's description as the Worker serves it in its tool list. */
async function servedBriefDescription() {
  const response = await worker.fetch(new Request("https://rigtailor-mcp-trial.hagai-sela.workers.dev/mcp", {
    method: "POST",
    headers: { host: "rigtailor-mcp-trial.hagai-sela.workers.dev", "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  }), {}, { waitUntil() {}, passThroughOnException() {} });
  const text = await response.text();
  const line = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(line.slice(6)).result.tools[0].inputSchema.properties.brief.description;
}

test("cards: the description spells out every move, every size and every amp model the tool accepts, and demands both versions", { skip }, async () => {
  const field = await servedBriefDescription();
  const missingMoves = vocab.moves.filter((move) => !field.includes(move));
  const missingModels = vocab.aird_models.filter((model) => !field.includes(model));
  assert.deepEqual(missingMoves, [], "moves missing from the description");
  assert.deepEqual(missingModels, [], "amp models missing from the description");
  for (const size of vocab.sizes) assert.ok(field.includes(`"${size}"`), `size ${size}`);
  assert.ok(field.includes(`"prompt_version": "${vocab.prompt_version}"`) && field.includes(`"catalog_version": "${vocab.catalog_version}"`));
  assert.ok(field.includes("EVERY brief carries BOTH"));
  // Build 6: the amp section is one object, never a list; a key with nothing to say is left out.
  assert.ok(field.includes("tone_core (ONE object, never a list:"), "the amp section is said to be one object, never a list");
  assert.ok(field.includes("Leave out every key you have nothing for"), "a key with nothing to say is said to be left out");
  assert.ok(!/\bfree\b|\bprice|\bsubscription|\bdiscount|\btrial\b/i.test(field), "no price words in what the directory shows");
});

test("cards: every move and every amp model the description lists passes the tool without a warning", { skip }, () => {
  const base = {
    rigtailor_brief: "1", prompt_version: vocab.prompt_version, catalog_version: vocab.catalog_version,
    intent: { one_liner: "A tight rhythm tone" }, targets: {}, characterization_source: "request_only",
  };
  for (const move of vocab.moves) {
    const result = makeToneLink({ ...base, targets: { moves: [{ move, size: "normal" }] } }, vocab);
    assert.deepEqual(result.warnings, [], move);
  }
  for (const model of vocab.aird_models) {
    const result = makeToneLink({ ...base, targets: { tone_core: { type: "gt_model", model } } }, vocab);
    assert.deepEqual(result.warnings, [], model);
  }
});

test("CONTROL: the names Gemini invented are not in the description, and the tool still reports them", { skip }, async () => {
  const field = await servedBriefDescription();
  const base = {
    rigtailor_brief: "1", prompt_version: vocab.prompt_version, catalog_version: vocab.catalog_version,
    intent: { one_liner: "A tight rhythm tone" }, characterization_source: "catalog",
  };
  for (const move of ["tighten low end", "scoop mids", "add bite"]) {
    assert.ok(!field.includes(move), `"${move}" is not offered as a move`);
    const result = makeToneLink({ ...base, targets: { moves: [{ move, size: "large" }] } }, vocab);
    assert.ok(result.warnings.some((w) => w.includes(`unknown move "${move}"`)), move);
  }
  const model = "Rectified High Gain";
  assert.ok(!field.includes(model));
  const result = makeToneLink({ ...base, targets: { tone_core: { type: "gt_model", model } } }, vocab);
  assert.ok(result.warnings.some((w) => w.includes(`unknown AIRD model "${model}"`)));
});
