// The TRIAL's "compact" build: its rules say what the skill says, in short — and every recipe id they name is one the
// tool itself accepts.
import assert from "node:assert/strict";
import test from "node:test";

import { makeToneLink } from "../src/brief.mjs";
import { SKILL_TEXT } from "../src/skill-text.mjs";
import { CANARY, COMPACT_RULES, SONG_RECIPES, TRIAL_VARIANT } from "../src/variant.mjs";
import vocab from "../src/vocab.js";

const briefWith = (seedHints) => ({
  rigtailor_brief: "1",
  prompt_version: vocab.prompt_version,
  catalog_version: vocab.catalog_version,
  intent: { one_liner: "A tight rhythm tone" },
  targets: { seed_hints: seedHints, moves: [{ move: "TIGHTER", size: "normal" }] },
  characterization_source: "catalog",
});

test("the compact rules list the skill's fifteen song recipes, each with the name the app gives it", () => {
  assert.equal(SONG_RECIPES.length, 15);
  for (const { id, name } of SONG_RECIPES) {
    assert.ok(SKILL_TEXT.includes(`- ${id} — ${name}`), `${id} — ${name} is a line of the skill`);
    assert.ok(COMPACT_RULES.includes(`${id} (${name})`), `the compact rules name ${id} (${name})`);
  }
});

test("every recipe id the compact rules name is one the tool passes without a warning", () => {
  for (const { id } of SONG_RECIPES) {
    assert.ok(vocab.recipes.includes(id), `${id} is in the package's vocabulary`);
    const result = makeToneLink(briefWith([id]), vocab);
    assert.equal(result.ok, true, id);
    assert.deepEqual(result.warnings, [], id);
    assert.deepEqual(JSON.parse(new URL(result.url).searchParams.get("spec")).targets.seed_hints, [id]);
  }
});

test("CONTROL: an id that is not on the card is reported, not passed — so the row above can fail", () => {
  const result = makeToneLink(briefWith(["not-a-recipe"]), vocab);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((w) => /seed_hints/.test(w)), JSON.stringify(result.warnings));
  assert.equal(JSON.parse(new URL(result.url).searchParams.get("spec")).targets.seed_hints, undefined);
});

test("the compact rules name the versions the package's vocabulary names, and the canary", () => {
  assert.ok(COMPACT_RULES.includes(`"prompt_version": "${vocab.prompt_version}"`));
  assert.ok(COMPACT_RULES.includes(`"catalog_version": "${vocab.catalog_version}"`));
  assert.ok(COMPACT_RULES.includes(CANARY));
});

test("the compact rules are short — under a twelfth of the skill", () => {
  assert.ok(COMPACT_RULES.length < SKILL_TEXT.length / 12, `${COMPACT_RULES.length} characters against the skill's ${SKILL_TEXT.length}`);
});

test("the variant this build names is one the trial knows", () => {
  assert.ok(["skill", "compact", "toolside", "cards"].includes(TRIAL_VARIANT));
});
