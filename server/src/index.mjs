// RigTailor's Tone Brief MCP server — a Cloudflare Worker at https://rigtailor.com/mcp.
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
import vocab from "./vocab.js";

const HOST = "rigtailor.com";
const CHALLENGE_PATH = "/.well-known/openai-apps-challenge";
const OAUTH_DISCOVERY_PREFIX = "/.well-known/oauth-";
/** The app refuses shared text over 64 KB as "hostile or wrong"; the server answers nothing larger. */
const MAX_BODY_BYTES = 64 * 1024;

const INSTRUCTIONS =
  "RigTailor's Tone Brief server. It has one tool, make_tone_link: it checks a Tone Brief and returns the ready " +
  "Send to RigTailor link (https://rigtailor.com/tone?spec=…). Always reply with the link it returns, never with " +
  "one encoded by hand. The server stores nothing and calls no other service.";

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

// The tool's input schema, written as JSON Schema by hand rather than through a schema library: the brief is a
// free-form object ON PURPOSE (the app is lenient — every miss drops one field with a reason, never the brief —
// and the tool reports each by path), and a library would spell "any value" as an empty schema, which the MCP
// Inspector flags as a schema that constrains nothing.
const BRIEF_INPUT_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    brief: { type: "object", additionalProperties: true, description: BRIEF_FIELD },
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
  const server = new McpServer({ name: "rigtailor", version: "1.0.0" }, {
    instructions: INSTRUCTIONS,
    // A brief is a few hundred elements at most; anything past this is not a brief.
    maxToolInputElements: 400,
  });

  server.registerTool(
    "make_tone_link",
    {
      title: "Make a Send to RigTailor link",
      description: TOOL_DESCRIPTION,
      inputSchema: briefSchema,
      outputSchema: z.object({
        url: z.string(),
        warnings: z.array(z.string()),
        kept_out: z.array(z.string()),
        link_characters: z.number(),
      }),
      // It computes a link from the brief it is handed and changes nothing anywhere: read-only, not
      // destructive, and closed to the world (it fetches nothing).
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ brief }) => {
      const result = makeToneLink(brief, vocab);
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

/** Reporting only: an SDK error's message can echo what a client sent, so the log carries its class alone. @param {Error} error */
const reportError = (error) => console.error(`rigtailor-mcp: ${error.name}`);

const handler = createMcpHandler(createServer, {
  legacy: "stateless",
  maxSubscriptions: 0,
  allowedHostnames: [HOST],
  // Any Origin, and the wrapper's own wildcard CORS. This server is a public, stateless function with no account
  // and nothing stored: anyone may call it from anywhere, so an Origin check would protect nothing — and until
  // 2026-12-15 it REFUSED ChatGPT's own origins (the desktop app: "failed to load plugin connection"). An Origin
  // check belongs to servers that hold something, or that listen on a private address.
  allowedOriginHostnames: "*",
  onerror: reportError,
});

export default {
  /**
   * @param {Request} request
   * @param {{ OPENAI_APPS_CHALLENGE?: string }} env
   * @param {ExecutionContext} ctx
   * @returns {Promise<Response>}
   */
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === CHALLENGE_PATH) {
      if (!env.OPENAI_APPS_CHALLENGE) return new Response("Not found", { status: 404 });
      // OpenAI's rule: "Return only the exact token — not JSON or a list of tokens."
      return new Response(env.OPENAI_APPS_CHALLENGE, {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      });
    }
    // The addresses an MCP client reads to find a sign-in page. This server has no sign-in: a plain 404, where the
    // site would answer with its home page.
    if (new URL(request.url).pathname.startsWith(OAUTH_DISCOVERY_PREFIX)) {
      return new Response("Not found", { status: 404 });
    }
    // A Tone Brief is a few KB. The handler's own body bound measured 4 MiB in practice (its option did not
    // lower it for the 2025 request form), so the smaller bound is enforced here, before anything is parsed.
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (request.method === "POST" && declared > MAX_BODY_BYTES) {
      console.log("rigtailor-mcp: body refused");
      return new Response("Payload too large", { status: 413 });
    }
    return handler(request, env, ctx);
  },
};
