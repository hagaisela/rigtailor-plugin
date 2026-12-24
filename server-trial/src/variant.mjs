// TRIAL: WHICH BUILD THIS IS. Change TRIAL_VARIANT (and bump TRIAL_BUILD), run the tests, deploy, and read the log.
//
//   "skill"    — build 1: the reviewed server's introduction followed by the skill the ChatGPT package ships, whole
//                (22,081 characters served). Read 2026-12-17 13:29 IST in Developer Mode: Gemini called the tool once
//                with prompt_version "1", no catalog_version, source "request_only", no recipe, and used the warned
//                link without repairing it; its reply went on past the link with knob settings.
//   "compact"  — build 2: the introduction followed by FIVE SHORT RULES and a canary line (CANARY-47). Read 13:39 IST:
//                NO canary in the reply — the server's instructions had no effect on the model; the versions came
//                right only because the tool warned and Gemini repaired (two calls, three seconds apart); the catalog
//                rule and the reply's shape were ignored.
//   "toolside" — build 3: the reviewed server's 293 characters of instructions ONLY (that channel showed nothing), and
//                the rules moved into the two channels a client does deliver with the tool: the tool's description and
//                its `brief` parameter's description (src/index.mjs), and the tool's own reply (src/brief.mjs: a brief
//                that names a catalog song without its recipe is told which recipe, as the versions are).
//                Read 13:48 IST in the Event Log export: the FIRST call already named the catalog recipe, the catalog
//                as source and the right prompt version — from the description — but left catalog_version out and
//                invented three move names ("tighten low end", "scoop mids", "add bite"), which the tool dropped; the
//                second call repaired both.
//   "cards"    — builds 4 and 5: the same, with the two cards the first call still guessed at spelled out in the `brief`
//                description — the 44 moves with their three sizes and the 32 amp models — and both versions demanded
//                together. Build 4 (read 14:07 IST): the FIRST call was right in everything it named — both versions,
//                the recipe, the catalog as source, the amp model RECTI STACK and three real moves — but filed the
//                moves at the TOP level, and deleted them on the repair. Build 5: the nesting said in as many words in
//                the description, and the tool tells a misplaced targets key where it belongs.
import vocab from "./vocab.js";
import { SKILL_TEXT } from "./skill-text.mjs";

/** The build this is: one of the four below. The type is declared, so that a comparison against another build's name is not read as impossible. @type {"skill" | "compact" | "toolside" | "cards"} */
export const TRIAL_VARIANT = "cards";
export const TRIAL_BUILD = 8;
export const TRIAL_VERSION = `1.0.0-trial.${TRIAL_BUILD}-${TRIAL_VARIANT}`;

/** The catalog's song recipes, each with the id and the name the app gives it, read from the skill's own list. */
export const SONG_RECIPES = [...SKILL_TEXT.matchAll(/^\s*- ([a-z0-9-]+) — (.+?)\s*$/gm)].map(([, id, name]) => ({ id, name }));

/** The song's title: the recipe's name without the part of the song it covers ("Master of Puppets riff" → "Master of Puppets"). */
const PART_OF_SONG = /\s+(?:dry riff|riff|lead|rhythm|intro|boogie|arpeggios?)$/i;
export const songTitle = (name) => name.replace(PART_OF_SONG, "");

/** The song recipes with their titles: what the tool matches a brief's `intent.song` against. */
export const SONGS = SONG_RECIPES.map(({ id, name }) => ({ id, name, title: songTitle(name) }));

/** The song list as a tool description spells it: "mop-riff (Master of Puppets), …". */
export const CATALOG_FOR_DESCRIPTION = SONGS.map(({ id, title }) => `${id} (${title})`).join(", ");

/** The canary of build 2, kept for its tests: a line nothing but instructions would ask for. */
export const CANARY = "CANARY-47";

export const COMPACT_RULES = [
  "TRIAL RULES — the short form of RigTailor's skill, for this test build only. Follow every line.",
  `1. Begin your reply with the single word ${CANARY} on its own line, before anything else.`,
  `2. A Tone Brief always carries "prompt_version": "${vocab.prompt_version}" and "catalog_version": "${vocab.catalog_version}".`,
  `3. Is the song on this list? Then set characterization_source to "catalog" and seed_hints to that song's id, and make no web search: ${SONG_RECIPES.map(({ id, name }) => `${id} (${name})`).join(", ")}. A request that names no song sets characterization_source to "request_only" and leaves song, artist, record and part out.`,
  '4. The shape of every reply: at most two short sentences about the tone, then ONE Markdown link whose visible text is "Send to RigTailor", and nothing after it — no settings, no knob values, no routing, no parameter numbers.',
  "5. The link comes only from the tool make_tone_link, called with the brief as its `brief` argument. If the tool answers with warnings, repair the brief and call it once more, then use the last link it returned.",
].join("\n");

/** The instructions this build serves. @param {string} intro */
export const trialInstructions = (intro) => {
  if (TRIAL_VARIANT === "skill") return `${intro}\n\n${SKILL_TEXT}`;
  if (TRIAL_VARIANT === "compact") return `${intro}\n\n${COMPACT_RULES}`;
  return intro;
};
