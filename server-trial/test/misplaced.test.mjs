// TRIAL (build 5): a targets key found at the top level of a brief is told where it belongs — and the same key inside
// targets passes. A control keeps the reviewed server's note for an unknown key that is not a targets key.
import assert from "node:assert/strict";
import test from "node:test";

import { makeToneLink, toolText } from "../src/brief.mjs";
import vocab from "../src/vocab.js";

const base = {
  rigtailor_brief: "1",
  prompt_version: vocab.prompt_version,
  catalog_version: vocab.catalog_version,
  intent: { song: "Master of Puppets", artist: "Metallica", part: "opening riff", one_liner: "A tight thrash rhythm tone" },
  targets: { tone_core: { type: "gt_model", model: "RECTI STACK" }, two_section: false, seed_hints: ["mop-riff"] },
  characterization_source: "catalog",
};
/** The moves of Gemini's first call on 2026-12-17 at 14:07 IST, with build 4 — real names, filed at the top level. */
const MOVES = [{ move: "TIGHTER", size: "large" }, { size: "normal", move: "MORE_MIDS" }, { size: "normal", move: "MORE_GATE" }];
const NOTE = (key) => `${key}: unknown key at the top level of the brief — "${key}" belongs inside targets, as "targets.${key}"; move it there and call again`;

test("a targets key at the top level of the brief is named with the path it belongs to, and left out of the link", () => {
  const result = makeToneLink({ ...base, moves: MOVES }, vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, [NOTE("moves")]);
  const decoded = JSON.parse(new URL(result.url).searchParams.get("spec"));
  assert.equal(decoded.moves, undefined);
  assert.equal(decoded.targets.moves, undefined);
  assert.match(toolText(result), /The app will not use these parts\. Repair the brief and call again if they matter:\n- moves: unknown key at the top level of the brief/);
});

test("the same moves inside targets pass with no warning and ride the link", () => {
  const result = makeToneLink({ ...base, targets: { ...base.targets, moves: MOVES } }, vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(JSON.parse(new URL(result.url).searchParams.get("spec")).targets.moves, MOVES);
});

test("every targets key misplaced at the top level is told its path", () => {
  for (const key of ["tone_core", "two_section", "seed_hints", "moves", "fx_intent", "params"]) {
    const result = makeToneLink({ ...base, [key]: [] }, vocab);
    assert.ok(result.warnings.includes(NOTE(key)), `${key}: ${JSON.stringify(result.warnings)}`);
  }
});

test("CONTROL: an unknown top-level key that is not a targets key keeps the reviewed server's note", () => {
  const result = makeToneLink({ ...base, gain: 7 }, vocab);
  assert.ok(result.warnings.includes("gain: unknown key — the brief schema is closed; nothing outside it is read"), JSON.stringify(result.warnings));
  assert.ok(!result.warnings.some((w) => w.includes("belongs inside targets")));
});
