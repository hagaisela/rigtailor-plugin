// The TRIAL's "toolside" build: the catalog rule enforced by the tool's own reply, and matched by song title.
import assert from "node:assert/strict";
import test from "node:test";

import { catalogSong, makeToneLink, toolText } from "../src/brief.mjs";
import { SONGS } from "../src/variant.mjs";
import vocab from "../src/vocab.js";

/** The vocabulary the toolside build is given: the package's, plus the catalog's song table. */
const withSongs = { ...vocab, song_recipes: SONGS };
const brief = (song, extra = {}) => ({
  rigtailor_brief: "1",
  prompt_version: vocab.prompt_version,
  catalog_version: vocab.catalog_version,
  intent: { song, artist: "Metallica", part: "opening riff", one_liner: "A tight rhythm tone" },
  targets: { fx_intent: ["tight high-gain rhythm distortion"] },
  characterization_source: "web_research",
  ...extra,
});
const catalogNotes = (result) => (result.warnings || []).filter((w) => w.includes("is in RigTailor's catalog"));

test("the fifteen song recipes yield fifteen titles — their names without the part of the song, in the skill's order", () => {
  assert.deepEqual(SONGS.map((s) => s.title), [
    "Back in Black", "Come as You Are", "Comfortably Numb", "Killing in the Name", "Enter Sandman", "Every Breath You Take",
    "La Grange", "Master of Puppets", "Nothing Else Matters", "Pride and Joy", "Seven Nation Army", "Smoke on the Water",
    "Where the Streets Have No Name", "Sweet Child O' Mine", "The Trooper",
  ]);
  for (const { name, title } of SONGS) {
    assert.notEqual(name, title);
    assert.ok(name.startsWith(title), `${name} begins with its title`);
  }
});

test("a brief that names a catalog song without its recipe is told which recipe, and to call again", () => {
  const result = makeToneLink(brief("Master of Puppets"), withSongs);
  assert.equal(result.ok, true);
  assert.deepEqual(catalogNotes(result), [
    'targets.seed_hints: "Master of Puppets" is in RigTailor\'s catalog — its recipe is "mop-riff" (Master of Puppets riff); set characterization_source to "catalog" and seed_hints to ["mop-riff"], and call again',
  ]);
  assert.deepEqual(result.catalog, catalogNotes(result));
});

test("the same song WITH its recipe and the catalog as the source passes with no warning at all", () => {
  const result = makeToneLink(brief("Master of Puppets", { targets: { seed_hints: ["mop-riff"] }, characterization_source: "catalog" }), withSongs);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
});

test("the catalog as the source but the recipe missing is reported as the missing recipe alone", () => {
  const result = makeToneLink(brief("Master of Puppets", { characterization_source: "catalog" }), withSongs);
  assert.equal(catalogNotes(result).length, 1);
  assert.match(catalogNotes(result)[0], /add its recipe "mop-riff" to seed_hints, and call again$/);
});

test("CONTROL: a song outside the catalog, named with web research, raises no catalog note — so the rows above can fail", () => {
  const result = makeToneLink(brief("Bohemian Rhapsody"), withSongs);
  assert.equal(result.ok, true);
  assert.deepEqual(catalogNotes(result), []);
});

test("a brief that names no song raises no catalog note, whatever its one-liner says", () => {
  const noSong = brief("", { intent: { one_liner: "A tight riff in the spirit of Master of Puppets" }, characterization_source: "request_only" });
  const result = makeToneLink(noSong, withSongs);
  assert.deepEqual(catalogNotes(result), []);
});

test("a song is matched by its TITLE, whatever its case or quotes; the part asked for does not matter; a near-miss is not a match", () => {
  assert.equal(catalogSong(SONGS, '  "master of puppets" ').id, "mop-riff");
  assert.equal(catalogSong(SONGS, "Come As You Are").id, "come-as-you-are");
  assert.equal(catalogSong(SONGS, "Comfortably Numb").id, "comfortably-numb-lead");
  assert.equal(catalogSong(SONGS, "Sweet Child O' Mine").id, "sweet-child-intro");
  assert.equal(catalogSong(SONGS, "Master of Puppet"), undefined);
  assert.equal(catalogSong(SONGS, "back in black rhythm"), undefined, "a recipe's name is not a song's title");
  assert.equal(catalogSong(SONGS, 7), undefined);
  assert.equal(catalogSong(SONGS, "   "), undefined);
});

test("without the song table — the reviewed server's vocabulary — the same brief raises no note: the reviewed behaviour is unchanged", () => {
  const result = makeToneLink(brief("Master of Puppets"), vocab);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.catalog, []);
});

test("the tool's text gives the catalog's note a heading of its own, after the link", () => {
  const text = toolText(makeToneLink(brief("Master of Puppets"), withSongs));
  assert.match(text, /^Send to RigTailor link/);
  assert.match(text, /RigTailor's catalog has a recipe for this song, and the brief does not use it\. Repair the brief and call again:\n- targets\.seed_hints: "Master of Puppets" is in RigTailor's catalog/);
});

test("the link still carries what was sent — the tool reports, it never rewrites the brief", () => {
  const result = makeToneLink(brief("Master of Puppets"), withSongs);
  const decoded = JSON.parse(new URL(result.url).searchParams.get("spec"));
  assert.equal(decoded.characterization_source, "web_research");
  assert.equal(decoded.targets.seed_hints, undefined);
});
