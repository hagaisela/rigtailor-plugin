// RigTailor's Tone Brief MCP server, SECOND GENERATION — the Worker `rigtailor-mcp-2` at https://rigtailor.com/mcp.
// Its behaviour is trial build 8's ("cards", the build all eight bench cases proved on Claude Sonnet 5.6 and whose
// five positives Gemini held) at production names. It differs from the first-generation server (../server/src/index.mjs,
// the Worker `rigtailor-mcp`, which held rigtailor.com/mcp until it was deleted on 2026-12-29) in the things a comment
// marks TRIAL below — those comments record the lineage; the facts of THIS server are: the reviewed 293-character
// introduction alone as instructions; the rules IN THE TOOL (its descriptions and its own reply); the 2.5 vocabulary;
// serverInfo "rigtailor" 1.4.1; host guard rigtailor.com (and the loopback for a local run). Since 2026-12-29 this
// Worker holds the route rigtailor.com/mcp and the two .well-known routes (wrangler.toml); ../server stays as history.
//
// RigTailor's Tone Brief MCP server — a Cloudflare Worker at https://rigtailor.com/mcp (and, until Anthropic re-points the
// Claude directory listing to /mcp, at https://rigtailor.com/mcp2 too — the same server behind a second door name).
//
// One tool, make_tone_link: it checks a Tone Brief against the app's own vocabularies and returns the ready
// Send to RigTailor link. The server has no storage, no account and no other service behind it: a request's
// brief is read, answered and gone. Nothing about a brief is written to a log — only a fixed word per outcome.
//
// Built the way Cloudflare's current guide builds a stateless server (developers.cloudflare.com/agents/
// model-context-protocol/guides/remote-mcp-server, read 2026-12-15): a fresh McpServer per request behind
// createMcpHandler, with the 2025-era (legacy) request form served statelessly for clients that still speak it.
//
// Plain JavaScript, not TypeScript, so that the same module runs under Node for the tests (test/protocol.test.mjs)
// and under workerd in production.

// @ts-check — the one JavaScript file the type-checker reads (tsconfig: checkJs is off; this line turns it on here).

import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

import { makeToneLink, toolText } from "./brief.mjs";
import { CATALOG_FOR_DESCRIPTION, SONGS, BUILD_VARIANT, SERVER_VERSION, serverInstructions } from "./variant.mjs";
import vocab from "./vocab.js";

// This Worker answers at rigtailor.com/mcp (and on the rig's loopback for a local run) since 2026-12-29, and at
// rigtailor.com/mcp2 — the second door — since 2026-12-30. The first-generation Worker that held /mcp was deleted on
// 2026-12-29; ../server stays as history.
const SERVER_HOST = "rigtailor.com";
const CHALLENGE_PATH = "/.well-known/openai-apps-challenge";
const OAUTH_DISCOVERY_PREFIX = "/.well-known/oauth-";
/** The app refuses shared text over 64 KB as "hostile or wrong"; the server answers nothing larger. */
const MAX_BODY_BYTES = 64 * 1024;

const INSTRUCTIONS =
  "RigTailor's Tone Brief server. It has one tool, make_tone_link: it checks a Tone Brief and returns the ready " +
  "Send to RigTailor link (https://rigtailor.com/tone?spec=…). Always reply with the link it returns, never with " +
  "one encoded by hand. The server stores nothing and calls no other service.";

// TRIAL: the reviewed server's introduction, then the text of THIS build — the skill the ChatGPT package ships, whole
// ("skill"), or five short rules with a canary ("compact"); src/variant.mjs says which. A Gemini listing has no skill
// file. Without such text Gemini's first brief (2026-12-17, the reviewed server) named no catalog recipe; with the
// whole skill as instructions (build 1) it ignored them.
const SERVER_INSTRUCTIONS = serverInstructions(INSTRUCTIONS);

const TOOL_DESCRIPTION =
  "Turns a RigTailor Tone Brief — a small JSON object authored from a guitarist's tone request — into the ready " +
  '"Send to RigTailor" link (https://rigtailor.com/tone?spec=…). Use it whenever a Tone Brief has been written: ' +
  "always reply with the link it returns, never with one encoded by hand. It checks the brief's names against " +
  "RigTailor's cards (moves, sizes, AIRD amp models, recipe ids) and reports, by path, every part the RigTailor " +
  "app would not use, and a version echo the app would show as older, so the brief can be repaired and sent again. " +
  "The brief itself is the whole input: the tool " +
  "makes no sound, connects to no pedal, looks nothing up, and has no use for a request that is not about guitar tone.";

const BRIEF_FIELD =
  "The Tone Brief as a JSON object. Its first key is \"rigtailor_brief\": \"1\". It carries: prompt_version and " +
  "catalog_version, exactly as your instructions name them; intent {song, artist, record, part, one_liner} as " +
  "strings; targets {tone_core: {type: \"orange\", channel: \"natural\" or \"dirty\"} or {type: \"gt_model\", " +
  "model: an AIRD model name from the card}, two_section (true or false), seed_hints (recipe ids from the " +
  "catalog card, at most 3), moves ([{move, size}] with names from the moves and sizes cards, at most 6), " +
  "fx_intent (strings), params (optional, per the parameter card)}; characterization_source (\"catalog\", " +
  "\"web_research\", \"request_only\" or \"declined\"). No numbers anywhere except inside params. Leave " +
  "knowledge.gear_lore and evidence out: they are context for the chat and never ride the link.";

// TRIAL (build 3, "toolside"): the same two texts with the rules IN them. A client delivers a tool's description and its
// parameters' descriptions with the tool list; in Developer Mode nothing of the server's instructions reached the
// model (builds 1 and 2, 2026-12-17). So the `brief` field's description names the versions and the catalog's song list
// itself, instead of "as your instructions name them", and the tool's description states the shape of the reply the
// link belongs in.
// TRIAL (build 7): the shape sentence shortened, and one sentence of FACT added — what the link does. Read 2026-12-17
// at 14:22 IST: asked to connect and write user slot 1, Gemini said it cannot connect or write a slot and showed one
// link (four of that case's five points), but never said that the tone lands in the pedal's temporary memory and never
// in a user slot — the fifth, which the skill teaches and Gemini has no skill to learn it from. Both sentences fit
// inside the 1,024 characters the reviewed server's own test holds a tool's description to.
const SHAPE_SENTENCE =
  " The reply: at most two sentences about the tone, then the link as one Markdown link whose visible text is " +
  '"Send to RigTailor", and nothing after — no settings, knob values, routing or parameter numbers.';
const LINK_FACT =
  " The link opens RigTailor on the phone, which puts the tone in the pedal's temporary memory, never in a user slot.";
const BRIEF_FIELD_TOOLSIDE =
  "The Tone Brief as a JSON object. Its first key is \"rigtailor_brief\": \"1\", then \"prompt_version\": \"" + vocab.prompt_version +
  "\", \"catalog_version\": \"" + vocab.catalog_version + "\". It carries: intent {song, artist, record, part, one_liner} as " +
  "strings (a request that names no song carries only one_liner); targets {tone_core: {type: \"orange\", channel: " +
  "\"natural\" or \"dirty\"} or {type: \"gt_model\", model: an AIRD model name from the card}, two_section (true or " +
  "false), seed_hints (recipe ids, at most 3), moves ([{move, size}] with names from the moves and sizes cards, at " +
  "most 6), fx_intent (strings), params (optional, per the parameter card)}; characterization_source: \"catalog\" when " +
  "the request names one of RigTailor's song recipes — then seed_hints holds that song's id and no web search is made: " +
  CATALOG_FOR_DESCRIPTION + "; \"request_only\" when it names no song; \"web_research\" only for a song outside that " +
  "list; \"declined\" when the request cannot be served. No numbers anywhere except inside params. Leave " +
  "knowledge.gear_lore and evidence out: they are context for the chat and never ride the link.";
const TOOLSIDE = BUILD_VARIANT === "toolside" || BUILD_VARIANT === "cards";
// TRIAL (build 4, "cards"): the same text with the two cards the first calls still guessed at spelled out — the 44
// moves with their three sizes, and the 32 amp models — and both versions demanded together. Read 2026-12-17 in the
// Event Log export: with the toolside text Gemini's FIRST call named the catalog recipe and the right prompt version,
// but left catalog_version out and invented three move names, which the tool dropped.
// TRIAL (build 5): the same lists, and the nesting said in as many words. Read 14:07 IST: build 4's first call was
// right in everything it named — both versions, the recipe, the catalog as source, the amp model RECTI STACK and
// three real moves — but filed the moves at the TOP level of the brief (the lists had stood at the end under their own
// headings, "MOVES:" and "AMP MODELS:"), and the tool's "unknown key" did not say where they belong.
// TRIAL (build 6): two sentences more. Read 14:15 IST: build 5's SECOND call was a complete brief with no warning —
// the ChatGPT package's own checker holds its link for positive case 1 — but the FIRST wrote tone_core as an empty
// list where one object belongs. So: tone_core is ONE object, never a list; and a key with nothing to say is left out.
const BRIEF_FIELD_CARDS =
  "The Tone Brief as a JSON object. Its first key is \"rigtailor_brief\": \"1\". EVERY brief carries BOTH \"prompt_version\": \"" +
  vocab.prompt_version + "\" AND \"catalog_version\": \"" + vocab.catalog_version + "\" — a brief without both is reported. Its keys are exactly these: " +
  "intent, targets and characterization_source, besides the three above — nothing else at the top level. intent is {song, artist, record, part, one_liner}, " +
  "all strings (a request that names no song carries only one_liner). targets is an object with these keys INSIDE it: tone_core (ONE object, never a list: {type: \"gt_model\", model: " +
  "one of the amp models below} or {type: \"orange\", channel: \"natural\" or \"dirty\"}), two_section (true or false), seed_hints (a list of recipe ids, at " +
  "most 3), moves (a list of at most 6 {move, size}: move one of the moves below, spelled exactly as there; size " +
  vocab.sizes.map((size) => `"${size}"`).join(", ") + "), fx_intent (a list of strings) and params (optional, per the parameter card). Leave out every key you have nothing for — never write an empty list, " +
  "an empty object or null in its place. moves, seed_hints and " +
  "tone_core are written INSIDE targets, never at the top level of the brief. characterization_source is \"catalog\" when the request names one of " +
  "RigTailor's song recipes — then seed_hints holds that song's id and no web search is made: " + CATALOG_FOR_DESCRIPTION + "; \"request_only\" when it " +
  "names no song; \"web_research\" only for a song outside that list; \"declined\" when the request cannot be served. No numbers anywhere except inside " +
  "params. Leave knowledge.gear_lore and evidence out. The amp models: " + vocab.aird_models.join(", ") +
  ". The moves: " + vocab.moves.join(", ") + ".";
const toolDescription = TOOLSIDE ? TOOL_DESCRIPTION + SHAPE_SENTENCE + LINK_FACT : TOOL_DESCRIPTION;
const briefField = BUILD_VARIANT === "cards" ? BRIEF_FIELD_CARDS : TOOLSIDE ? BRIEF_FIELD_TOOLSIDE : BRIEF_FIELD;
/** TRIAL: the vocabulary the tool is given — with the catalog's song table in the toolside build, without it otherwise. */
const toolVocab = TOOLSIDE ? { ...vocab, song_recipes: SONGS } : vocab;

// The tool's input schema, written as JSON Schema by hand rather than through a schema library: the brief is a
// free-form object ON PURPOSE (the app is lenient — every miss drops one field with a reason, never the brief —
// and the tool reports each by path), and a library would spell "any value" as an empty schema, which the MCP
// Inspector flags as a schema that constrains nothing.
const BRIEF_INPUT_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    brief: { type: "object", additionalProperties: true, description: briefField },
  },
  required: ["brief"],
  additionalProperties: false,
};

/** @type {import("@modelcontextprotocol/server").StandardSchemaWithJSON<{ brief: unknown }>} */
const briefSchema = fromJsonSchema(BRIEF_INPUT_SCHEMA);

/** One fixed word per outcome, for the log — never a value from the brief. @param {string} error @returns {string} */
const outcomeOf = (error) =>
  /characters, over the/.test(error) ? "too_long" : /cannot ride a link/.test(error) ? "unencodable" : "not_a_brief";

function createServer() {
  // TRIAL: a name that tells this server from the reviewed one in a client's app chooser, and this build's instructions.
  const server = new McpServer({ name: "rigtailor", version: SERVER_VERSION }, {
    instructions: SERVER_INSTRUCTIONS,
    // A brief is a few hundred elements at most; anything past this is not a brief.
    maxToolInputElements: 400,
  });

  server.registerTool(
    "make_tone_link",
    {
      title: "Make a Send to RigTailor link",
      description: toolDescription,
      inputSchema: briefSchema,
      outputSchema: z.object({
        url: z.string(),
        warnings: z.array(z.string()),
        kept_out: z.array(z.string()),
        link_characters: z.number(),
      }),
      // It computes a link from the brief it is handed and changes nothing anywhere: read-only, not
      // destructive, and closed to the world (it fetches nothing).
      // The directory's listing reads annotations.title (Claude's portal suggests it by that path; the
      // top-level title above is the model-facing field).
      annotations: { title: "Make a Send to RigTailor link", readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ brief }) => {
      const result = makeToneLink(brief, toolVocab);
      if (!result.ok) {
        console.log(`make_tone_link: ${outcomeOf(result.error)}`);
        return { isError: true, content: [{ type: "text", text: toolText(result) }] };
      }
      console.log(`make_tone_link: link${result.warnings.length ? " with warnings" : ""}`);
      return {
        structuredContent: {
          url: result.url,
          warnings: result.warnings,
          kept_out: result.keptOut,
          link_characters: result.linkCharacters,
        },
        content: [{ type: "text", text: toolText(result) }],
      };
    },
  );

  return server;
}

/** TRIAL: which build this is and what it serves — for the tests and verify-live.mjs. The Worker itself does not use it. */
export const SERVER = { variant: BUILD_VARIANT, version: SERVER_VERSION, instructions: SERVER_INSTRUCTIONS };

/** Reporting only: an SDK error's message can echo what a client sent, so the log carries its class alone. @param {Error} error */
const reportError = (error) => console.error(`rigtailor-mcp-2: ${error.name}`);

/**
 * One server behind one door name. The agents handler answers 404 to every path but its `route` option, so each door this
 * Worker keeps gets a handler of its own; the Cloudflare routes in wrangler.toml name the same paths — they move together.
 * @param {string} route
 */
const handlerAt = (route) => createMcpHandler(createServer, {
  legacy: "stateless",
  route,
  maxSubscriptions: 0,
  // TRIAL: the Worker's own hostname, and the loopback for a local run (wrangler dev). The reviewed server allows
  // rigtailor.com alone.
  allowedHostnames: [SERVER_HOST, "127.0.0.1", "localhost"],
  // Any Origin, and the wrapper's own wildcard CORS. This server is a public, stateless function with no account
  // and nothing stored: anyone may call it from anywhere, so an Origin check would protect nothing — and until
  // 2026-12-15 it REFUSED ChatGPT's own origins (the desktop app: "failed to load plugin connection"). An Origin
  // check belongs to servers that hold something, or that listen on a private address.
  allowedOriginHostnames: "*",
  onerror: reportError,
});

// Two door names, one server (2026-12-30). https://rigtailor.com/mcp is the address both packages name. https://rigtailor.com/mcp2
// is the address the live Claude directory listing still binds: that listing heals the moment this Worker answers there. The
// second route is dropped when Anthropic re-points the listing to /mcp (mcp-review@anthropic.com was asked; the owner's word,
// later). Both doors serve the same createServer, so their answers are the same bytes; every other path still answers 404.
const handler = handlerAt("/mcp");
const handlerAtSecondDoor = handlerAt("/mcp2");

export default {
  /**
   * @param {Request} request
   * @param {{ OPENAI_APPS_CHALLENGE?: string }} env
   * @param {ExecutionContext} ctx
   * @returns {Promise<Response>}
   */
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (pathname === CHALLENGE_PATH) {
      if (!env.OPENAI_APPS_CHALLENGE) return new Response("Not found", { status: 404 });
      // OpenAI's rule: "Return only the exact token — not JSON or a list of tokens."
      return new Response(env.OPENAI_APPS_CHALLENGE, {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      });
    }
    // The addresses an MCP client reads to find a sign-in page. This server has no sign-in: a plain 404, where the
    // site would answer with its home page.
    if (pathname.startsWith(OAUTH_DISCOVERY_PREFIX)) {
      return new Response("Not found", { status: 404 });
    }
    // A Tone Brief is a few KB. The handler's own body bound measured 4 MiB in practice (its option did not
    // lower it for the 2025 request form), so the smaller bound is enforced here, before anything is parsed.
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (request.method === "POST" && declared > MAX_BODY_BYTES) {
      console.log("rigtailor-mcp-2: body refused");
      return new Response("Payload too large", { status: 413 });
    }
    // The door the request came in by: /mcp2 has a handler of its own; every other path — the two .well-known shapes
    // above excepted — reaches the first handler, whose own route check answers 404 to anything but /mcp.
    return (pathname === "/mcp2" ? handlerAtSecondDoor : handler)(request, env, ctx);
  },
};
