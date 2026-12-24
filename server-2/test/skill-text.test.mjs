// The TRIAL's one promise: its server instructions carry the skill the ChatGPT package ships, byte for byte.
// These rows pin the generated src/skill-text.mjs to the file build.py writes into the package — so a rebuilt package
// whose skill changed fails here until build-skill-text.mjs is run again.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { SKILL_SHA256, SKILL_TEXT } from "../src/skill-text.mjs";

const source = new URL("../../dist-1.4.0/rigtailor/skills/tone-brief/SKILL.md", import.meta.url);

test("the trial's skill text is the package's SKILL.md with its front matter removed, byte for byte", () => {
  const raw = readFileSync(source, "utf8");
  const frontMatter = /^---\r?\n[\s\S]*?\r?\n---\r?\n(\r?\n)?/.exec(raw);
  assert.ok(frontMatter, "the skill has a front matter to remove");
  assert.equal(SKILL_TEXT, raw.slice(frontMatter[0].length));
});

test("the skill text begins with its title, and lists the fifteen song recipes with their ids", () => {
  assert.ok(SKILL_TEXT.startsWith("# RigTailor Tone Brief\n"));
  // The recipes sit in an indented list: "   - mop-riff — Master of Puppets riff".
  const ids = [...SKILL_TEXT.matchAll(/^\s*- ([a-z0-9-]+) — /gm)].map((m) => m[1]);
  assert.equal(ids.length, 15);
  for (const id of ["mop-riff", "come-as-you-are", "comfortably-numb-lead", "pride-and-joy"]) {
    assert.ok(ids.includes(id), `the list names ${id}`);
  }
});

test("the recorded sha256 is the sha256 of the text", () => {
  assert.equal(SKILL_SHA256, createHash("sha256").update(SKILL_TEXT).digest("hex"));
});
