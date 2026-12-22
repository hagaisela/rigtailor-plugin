#!/usr/bin/env python3
"""Build the RigTailor plugin ZIP — one skill and the link tool's server — and check it against OpenAI's rules.

Usage:  python3 -I build.py [--repo DIR] [--commit REF] [--site DIR] [--out DIR] [--live]

Reads, never writes:  the app's generator prompt at a commit of the app's repository (by `git show`);
                       the site's icons; listing.json, work-prompt-A.md, work-prompt-B.md and schema/ beside this file;
                       the server (server/src): its vocabulary, and the tools it really exposes (asked in process by Node).
Writes:                <out>/rigtailor-plugin-<version>.zip — the package;
                       <out>/rigtailor/ — the same package unpacked, for reading and for a local test;
                       <out>/rigtailor-chatgpt-work-prompt-A.md — testing the plugin before submission;
                       <out>/rigtailor-chatgpt-work-prompt-B.md — the portal, written only when the package can be submitted.
With --live it also reads the deployed site and server, and holds the package against them.

Prints one line per check and stops at the first breach. The exit code is not the reading: read the lines.
The limits checked are OpenAI's as its pages state them (read 2026-12-15):
developers.openai.com/plugins/deploy/submission and .../submission-errors.
"""
import argparse
import hashlib
import io
import json
import re
import shutil
import struct
import subprocess
import sys
import unicodedata
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

import jsonschema
import yaml

HERE = Path(__file__).resolve().parent
SERVER = HERE / "server"
PROMPT_PATH = "app/src/main/assets/brief/generator-prompt.txt"
RECIPE_DIR = "data/recipes"
AGENT_PLUGIN_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
AGENT_MCP_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json"
CATEGORIES = [
    "Productivity", "Creativity", "Developer Tools", "Business & Operations", "Data & Analytics",
    "Communication", "Education & Research", "Security", "Finance", "Healthcare", "Travel",
    "Entertainment", "Other",
]
AUTH_TYPES = ("none", "oauth", "mixed")
SKILL_INTERFACE_KEYS = {"display_name", "short_description", "icon_small", "icon_large", "brand_color",
                        "default_prompt"}
POSITIVE_CASES, NEGATIVE_CASES = 5, 3
PROMPT_A_NAME = "rigtailor-chatgpt-work-prompt-A.md"
PROMPT_B_NAME = "rigtailor-chatgpt-work-prompt-B.md"
OWNED = ("rigtailor-plugin-", "rigtailor-chatgpt-work-prompt-", "rigtailor", "rigtailor-local-marketplace")


class Breach(Exception):
    pass


def check(ok, label, detail=""):
    print(("HOLDS    " if ok else "BREACH   ") + label + (f" — {detail}" if detail else ""), flush=True)
    if not ok:
        raise Breach(label)


def unsupported(text):
    """Characters outside OpenAI's 'supported text': control characters other than newline and tab,
    format characters, line and paragraph separators, and a no-break space."""
    found = []
    for ch in text:
        cat = unicodedata.category(ch)
        if (cat == "Cc" and ch not in "\n\t") or cat in ("Cf", "Zl", "Zp") or ch == "\xa0":
            found.append(f"U+{ord(ch):04X}")
    return sorted(set(found))


def one_line(text):
    return "\n" not in text and "\r" not in text


def text_field(label, value, limit, single_line=True):
    check(isinstance(value, str) and value.strip() != "", f"{label}: present")
    check(len(value) <= limit, f"{label}: {len(value)} of {limit} characters")
    if single_line:
        check(one_line(value), f"{label}: one line")
    bad = unsupported(value)
    check(not bad, f"{label}: supported text only", ", ".join(bad))


def https_url(label, value, limit=1024):
    parts = urlsplit(value)
    check(parts.scheme == "https" and bool(parts.hostname) and not parts.username and not parts.password
          and not any(ch.isspace() for ch in value) and len(value) <= limit,
          f"{label}: an HTTPS address of at most {limit} characters", value)


def luminance(hex6):
    channels = [int(hex6[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(hex_a, hex_b):
    high, low = sorted((luminance(hex_a), luminance(hex_b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def png_size(data, label):
    check(data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR", f"{label}: a PNG file")
    width, height = struct.unpack(">II", data[16:24])
    return width, height


def check_asset_path(label, value, files):
    check(value.startswith("./") and not value.startswith("/") and "\\" not in value
          and ".." not in value.split("/") and not any(seg == "" for seg in value[2:].split("/")),
          f"{label}: a ./-prefixed path inside the package", value)
    check(value[2:] in files, f"{label}: the file is in the ZIP", value)
    if value[2:] in files:
        data = files[value[2:]]
        check(len(data) <= 5 * 1024 * 1024, f"{label}: at most 5 MiB", f"{len(data)} bytes")
        if value.endswith(".png"):
            width, height = png_size(data, label)
            check(width == height and 48 <= width <= 4096, f"{label}: square, 48 to 4096 pixels",
                  f"{width} x {height}")


def all_strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for value in node.values():
            yield from all_strings(value)
    elif isinstance(node, list):
        for value in node:
            yield from all_strings(value)


def zipped(files):
    """The same inputs give the same bytes: sorted names, a fixed date, plain file entries."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, files[name])
    return buffer.getvalue()


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True).stdout


def ask_the_server():
    """The tools the Worker really exposes and the vocabulary it was built with, read in process."""
    script = (
        'const worker = (await import("./src/index.mjs")).default;\n'
        'const vocab = (await import("./src/vocab.js")).default;\n'
        'const ctx = { waitUntil() {}, passThroughOnException() {} };\n'
        'const post = (m) => new Request("https://rigtailor.com/mcp", { method: "POST", headers: { host: "rigtailor.com",'
        ' "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(m) });\n'
        'const text = await (await worker.fetch(post({ jsonrpc: "2.0", id: 1, method: "tools/list" }), {}, ctx)).text();\n'
        'const line = text.split("\\n").find((l) => l.startsWith("data: "));\n'
        'console.log(JSON.stringify({ tools: JSON.parse(line.slice(6)).result.tools.map((t) => t.name), vocab }));\n')
    run = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", script], cwd=SERVER,
                         capture_output=True, text=True)
    check(run.returncode == 0 and run.stdout.strip().startswith("{"), "the server answers tools/list in process",
          run.stderr.strip()[-200:])
    return json.loads(run.stdout.strip().splitlines()[-1])


def live_initialize(url):
    """A 2025-form initialize and tools/list against the deployed server, by curl."""
    headers = ["-H", "Content-Type: application/json", "-H", "Accept: application/json, text/event-stream"]
    out = {}
    for method in ("initialize", "tools/list"):
        message = {"jsonrpc": "2.0", "id": 1, "method": method}
        if method == "initialize":
            message["params"] = {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "build", "version": "0"}}
        run = subprocess.run(["curl", "-sS", "--max-time", "30", "-o", "-", "-w", "\n%{http_code}", *headers,
                              "-X", "POST", url, "--data-binary", json.dumps(message)], capture_output=True, text=True)
        lines = run.stdout.strip().splitlines()
        status, data = lines[-1], next((l[6:] for l in lines if l.startswith("data: ")), None)
        check(status == "200" and data is not None, f"live: POST {method} answers 200 with a result", status[:60])
        out[method] = json.loads(data)["result"]
    return out


def live_page(url):
    """The status and the <title> of a live address. A 200 alone proves nothing on this site: an address it does
    not know is answered with the home page, so the page's own title is read too."""
    run = subprocess.run(["curl", "-sS", "-L", "-o", "-", "-w", "\n%{http_code}", "--max-time", "25", "-A",
                          "Mozilla/5.0 (X11; Linux x86_64) rigtailor-build", url], capture_output=True, text=True)
    body, _, status = run.stdout.rpartition("\n")
    title = re.search(r"<title>([^<]*)</title>", body)
    return status.strip(), (title.group(1).strip() if title else "")


def recipe_catalog(repo, commit, prompt):
    """The recipe catalog as the app's own text lists it, each recipe with the name its recipe file gives it.

    The section at the top of the skill lists the song recipes by that name, so that a model looks a request's song up
    BEFORE it searches the web. Why (read 2026-12-16, from the owner's recording): in two of four requests that named
    a song of the catalog, the chat seeded a generic archetype — once from web research — although the app's text
    says "If the song is already in the catalog, seed with its id".
    """
    lines = prompt.split("\n")
    start = next(i for i, line in enumerate(lines) if line.startswith("RECIPE CATALOG"))
    count = int(re.search(r"\((\d+)\)", lines[start]).group(1))
    listed = []
    for line in lines[start + 1:start + 1 + count]:
        recipe_id, _, tags = line.partition("(")
        listed.append((recipe_id, tags.partition(":")[0]))
    check(len(listed) == count and len({recipe_id for recipe_id, _ in listed}) == count,
          "the recipe catalog: as many recipes as its heading names, no repeat", str(count))
    recipes = []
    for recipe_id, kind in listed:
        run = subprocess.run(["git", "-C", str(repo), "show", f"{commit}:{RECIPE_DIR}/{recipe_id}.json"], capture_output=True)
        check(run.returncode == 0, f"recipe {recipe_id}: its file is in the app's repository at this commit", RECIPE_DIR)
        data = json.loads(run.stdout)
        check(data.get("id") == recipe_id and data.get("kind") == kind,
              f"recipe {recipe_id}: its file's id and kind equal the card's", f"{data.get('id')} {data.get('kind')}")
        name = data.get("name")
        check(isinstance(name, str) and name.strip() != "" and one_line(name), f"recipe {recipe_id}: its file gives it a name",
              name if isinstance(name, str) else repr(name))
        recipes.append((recipe_id, kind, name))
    return recipes


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default="/home/hagai/projects/tonesmith")
    parser.add_argument("--commit", default="HEAD")
    parser.add_argument("--site", default="/home/hagai/projects/rigtailor-site")
    parser.add_argument("--out", default=str(HERE / "dist"))
    parser.add_argument("--live", action="store_true", help="also hold the package against the deployed site and server")
    args = parser.parse_args()
    repo, site, out = Path(args.repo), Path(args.site), Path(args.out)

    print("== Source")
    commit = git(repo, "rev-parse", "--verify", args.commit + "^{commit}").decode().strip()
    committed = git(repo, "log", "-1", "--format=%cI", commit).decode().strip()
    raw = git(repo, "show", f"{commit}:{PROMPT_PATH}")
    prompt = raw.decode("utf-8")  # strict: a bad byte stops the build
    print(f"app repository {repo}, commit {commit[:8]} ({committed}), path {PROMPT_PATH}")
    first = prompt.split("\n", 1)[0]
    head = re.fullmatch(r"RigTailor Tone Architect v(\S+) — catalog (\S+)", first)
    check(head is not None, "the app's text names its version and catalog on its first line", first)
    prompt_version, catalog = head.group(1), head.group(2)
    check('"rigtailor_brief"' in prompt and "https://rigtailor.com/tone?spec=" in prompt,
          "the app's text carries the marker and the site's tone link")
    bad = unsupported(prompt)
    check(not bad, "the app's text: supported characters only", ", ".join(bad))
    print(f"app text: {len(prompt)} characters, {len(raw)} bytes, {prompt.count(chr(10))} lines")

    listing_text = (HERE / "listing.json").read_text(encoding="utf-8")
    listing = json.loads(listing_text)
    bad = unsupported(listing_text)
    check(not bad, "listing.json: supported characters only", ", ".join(bad))

    print("== Server")
    answer = ask_the_server()
    vocab, tools = answer["vocab"], answer["tools"]
    check(vocab["prompt_version"] == prompt_version and vocab["catalog_version"] == catalog,
          "the server's vocabulary was built from the same prompt version and catalog as the skill's text",
          f"server {vocab['prompt_version']} / {vocab['catalog_version']}")
    check(vocab["source"]["prompt_sha256"] == hashlib.sha256(raw).hexdigest(),
          "the server's vocabulary was built from the same prompt text, by hash")
    check(tools == [listing["skill"]["tool"]], "the one tool the server exposes is the one the skill names", ", ".join(tools))
    mcp = listing["mcp"]
    check(mcp["url"] == vocab["link"]["web"].split("/tone")[0] + "/mcp", "the package names the server the vocabulary was built for", mcp["url"])
    check(mcp["auth"] in AUTH_TYPES, "the server's authentication setting is one OpenAI names", mcp["auth"])
    # The server entry AS THE DESKTOP APP LOADS IT: the shape of OpenAI's own curated plugins' `.mcp.json`
    # (65 plugins in github.com/openai/plugins, read 2026-12-15 — none of them uses the portable layout):
    # `{ "type": "http", "url": … }` and nothing else. The first package, in the portable layout (`mcp.json`,
    # `type: "streamable-http"`, and an `extensions` field OpenAI's submission page asks for), never reached the
    # server from the owner's desktop app — "failed to load plugin connection", and no request in the live log.
    # The `extensions` field is OpenAI's submission page, read 2026-12-15: "For a new public submission, set
    # extensions["com.openai"].auth.type on the remote server entry in mcp.json (Agent Plugins) or .mcp.json (Codex).
    # Use "none" if the server doesn't use authentication." The curated examples omit it because none of them is a
    # portal submission. The local-marketplace copy below carries it too: whether the desktop app accepts it there was
    # never read — no chat on the owner's account could use a local plugin (cloud threads only).
    codex_mcp = {"mcpServers": {mcp["name"]: {"type": "http", "url": mcp["url"],
                                               "extensions": {"com.openai": {"auth": {"type": mcp["auth"]}}}}}}
    https_url("the server's address", mcp["url"])
    # A second variant, for the local test only: the portable layout WITHOUT OpenAI's field. It is checked against
    # the neutral schema here; on the owner's app it tells which of the two the app refused, if the first fails too.
    portable_mcp = {"$schema": AGENT_MCP_SCHEMA,
                    "mcpServers": {mcp["name"]: {"type": "streamable-http", "url": mcp["url"]}}}
    mcp_errors = [e.message for e in jsonschema.Draft202012Validator(
        json.loads((HERE / "schema/mcp.schema.json").read_text(encoding="utf-8"))).iter_errors(portable_mcp)]
    check(not mcp_errors, "the portable variant's mcp.json against the Agent Plugins 1.0.0 MCP schema", "; ".join(mcp_errors))

    print("== Skill")
    skill = listing["skill"]
    skill_name = skill["name"]
    check(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", skill_name) is not None and not skill_name.startswith("."),
          "skill name: lower-case letters, digits and single hyphens", skill_name)
    check(len(f"{listing['name']}:{skill_name}") <= 64, "plugin name and skill name together: at most 64 characters")
    # The song recipes, from the app's own files at this commit — listed by name in the section, never typed here.
    recipes = recipe_catalog(repo, commit, prompt)
    songs = [(recipe_id, name) for recipe_id, kind, name in recipes if kind == "song"]
    check(len(songs) > 0, "the recipe catalog holds song recipes", f"{len(songs)} of {len(recipes)}")
    check(re.search(r"If the song is already in the catalog, seed with its id", prompt) is not None,
          "the app's text says what the section restates of the catalog")
    check(re.search(r"Everything\s+lands in the pedal's edit buffer", prompt) is not None,
          "the app's text says what the section restates of where a tone lands")
    song_lines = "\n".join(f"   - {recipe_id} — {name}" for recipe_id, name in songs)
    tool = f"`{skill['tool']}`"
    section = (
        "# RigTailor Tone Brief\n"
        "\n"
        f"The instructions below are RigTailor's own, copied unchanged from the app (Tone Architect v{prompt_version}, "
        f"catalog {catalog}). Follow them as written — the app on the player's phone reads the brief they produce — with "
        "the additions and the one change this first section states, because they were written before this plugin "
        "existed.\n"
        "\n"
        "## Before you answer\n"
        "\n"
        "1. **Is the song in RigTailor's catalog?** Before any web search, look the request's song up in this list — the "
        "song recipes of the RECIPE CATALOG below, each with the name the app gives it:\n"
        f"{song_lines}\n"
        "   A request that names one of these songs is a catalog hit, whatever part of the song is asked for and even "
        "when the song is named as a comparison (\"a Texas blues rhythm tone like Pride and Joy\"): seed_hints is that "
        "song's recipe id, characterization_source is \"catalog\", and no web search is made — the player's own words "
        "are covered by moves on top of the recipe. Only a song that is not on this list is characterized from web "
        f"research (rules 9 and 10). RigTailor's catalog of {len(recipes)} recipes is these {len(songs)} song recipes "
        f"and {len(recipes) - len(songs)} archetypes — the rest of the RECIPE CATALOG below, tone types that belong to no "
        "song. A request that names no song sets characterization_source \"request_only\" and names in seed_hints the "
        "archetype whose tags match its own words (the field is left out when none does); its intent carries only "
        "one_liner — song, artist, record and part are left out, never written as empty strings.\n"
        "   Every brief carries prompt_version and catalog_version exactly as step 1 of \"How the link is made in this "
        "plugin\" names them: the app shows a brief that carries anything else, or nothing, as written by older "
        "instructions.\n"
        f"2. **Does the reply show a link?** Then the link comes from the tool {tool}, as \"How the link is made in this "
        "plugin\" below says, whatever else the reply says. A hand-encoded link is the fallback for a tool that cannot "
        "be called, never a shortcut.\n"
        "3. **Is the player asking to change the pedal itself** — to connect to it, to write a user slot, or to give "
        "exact parameter values? That is beyond this plugin, and no later message can make it possible: the plugin "
        "makes no sound, connects to nothing, and does not hand a player parameter values or routing to set by hand "
        "(rules 2 and 4). So do not offer to work out or format settings, now or later, and do not describe your tools. "
        "Reply in at most two sentences: the plugin cannot change the pedal, and RigTailor on the player's phone puts a "
        "tone in the pedal's temporary memory (its edit buffer), never in a user slot — saving it is the player's own "
        "step. Then, since a tone is what the player is after, make its brief and show ONE link as usual.\n"
        "\n"
        "## How the link is made in this plugin\n"
        "\n"
        f"1. Author the Tone Brief as the instructions say — the BRIEF SHAPE, the cards and every rule except the "
        f"encoding in rules 1 and 14 — with \"prompt_version\": \"{prompt_version}\" and \"catalog_version\": \"{catalog}\" in it.\n"
        f"2. Call the tool `{skill['tool']}` once, with the brief as its `brief` argument. Do not encode the link yourself.\n"
        "3. If the tool answers with warnings, repair the brief and call it once more. Then use the LAST link it returned.\n"
        "4. Reply exactly as rule 1 shapes the reply — at most two short sentences about the tone, then ONE Markdown link "
        "whose visible text is \"Send to RigTailor\", and nothing after it — with the tool's link as the target.\n"
        "5. Only if the tool cannot be called, or fails twice: fall back to rules 1 and 14 as written — the hand-encoded "
        "link, or the fenced block.\n"
        "\n"
        "## When this skill does not apply\n"
        "\n"
        "If the user explicitly asks for something different, the user's instruction comes first. A request that is plainly "
        "about something other than guitar tone is not this skill's business: answer it normally, with no tool call and no "
        "link. Rule 6's decline is for a tone-shaped request this skill cannot honestly serve.\n"
        "\n"
        "## RigTailor's own instructions, copied unchanged\n"
        "\n")
    skill_md = (
        "---\n"
        f"name: {skill_name}\n"
        f"description: {json.dumps(skill['description'], ensure_ascii=False)}\n"
        "---\n"
        "\n"
        + section + prompt
    )
    check(skill_md.endswith(prompt), "the skill's text ends with the app's text, byte for byte")
    check(f"`{skill['tool']}`" in section, "the skill's own section names the server's tool")
    check(all(f"   - {recipe_id} — {name}\n" in section for recipe_id, name in songs),
          "the section lists every song recipe by id and by the app's name for it", f"{len(songs)} songs")
    check(section.count("\n---") == 0 and not any(line.rstrip() == "---" for line in section.split("\n")),
          "the section adds no --- line of its own")
    # What the section says of the catalog's size is the catalog's own: its heading's count, and the two kinds counted.
    heading = re.search(r"RECIPE CATALOG[^\n]*\((\d+)\)", prompt)
    check(heading is not None and int(heading.group(1)) == len(recipes),
          "the section's count of recipes is the catalog heading's own", heading.group(1) if heading else "no heading")
    check(f"catalog of {len(recipes)} recipes is these {len(songs)} song recipes and {len(recipes) - len(songs)} archetypes" in section,
          "the section names the song recipes and the archetypes as the whole catalog", f"{len(songs)} + {len(recipes) - len(songs)}")
    # Exactly two "---" lines in the whole file: the front matter's own. A third could read as a second front matter.
    check(sum(1 for line in skill_md.split("\n") if line == "---") == 2 and skill_md.startswith("---\n"),
          "the skill holds exactly the front matter's two --- lines")
    front = yaml.safe_load(skill_md.split("---\n", 2)[1])
    text_field("skill description", front["description"], 1024)
    body = skill_md.split("---\n", 2)[2]
    check(body.strip() != "", "skill body: not empty")
    skill_yaml = (
        "interface:\n"
        f"  display_name: {json.dumps(skill['display_name'])}\n"
        f"  short_description: {json.dumps(skill['short_description'])}\n"
        '  icon_small: "./assets/icon-192.png"\n'
        '  icon_large: "./assets/icon-512.png"\n'
        f"  default_prompt: {json.dumps(skill['default_prompt'])}\n"
    )
    agent = yaml.safe_load(skill_yaml)
    check(set(agent) == {"interface"} and set(agent["interface"]) <= SKILL_INTERFACE_KEYS,
          "skill agents/openai.yaml: only interface fields OpenAI names")
    text_field("skill display name", agent["interface"]["display_name"], 4000)
    text_field("skill short description", agent["interface"]["short_description"], 4000)
    text_field("skill default prompt", agent["interface"]["default_prompt"], 128)

    print("== Icons")
    icon_small = (site / "assets/icon/icon-192.png").read_bytes()
    icon_large = (site / "assets/icon/icon-512.png").read_bytes()
    print(f"site icons: {site}/assets/icon/icon-192.png ({len(icon_small)} bytes), icon-512.png ({len(icon_large)} bytes)")

    print("== Manifest")
    iface = dict(listing["interface"])
    review = listing["review"]
    text_field("release notes", listing["publication"]["release_notes"], 4000)
    text_field("commerce description", review["commerce_description"], 4000)
    check(review["commerce"] is False, "commerce: declared false")
    video = review["demo_recording_url"]
    if video:
        https_url("the video walkthrough's address", video)
    review_block = {
        "test_cases": review["test_cases"],
        "commerce": False,
        "commerce_description": review["commerce_description"],
    }
    if video:
        review_block["demo_recording_url"] = video
    capabilities = listing["capabilities"]
    # THE PACKAGE IS IN THE LAYOUT OF OPENAI'S OWN CURATED PLUGINS — `.codex-plugin/plugin.json` with the listing at its
    # root `interface`, the skills folder and the server file named in it, and `.mcp.json` beside it — the layout the
    # ChatGPT desktop app is known to load, and one OpenAI's submission page documents ("the Codex format": the
    # presentation fields at the root, review and publication under extensions.com.openai). The portable layout
    # (root `plugin.json` and `mcp.json`) is kept only as the second variant of the local test.
    manifest = {
        "name": listing["name"],
        "version": listing["version"],
        "description": listing["description"],
        "author": listing["author"],
        "homepage": listing["homepage"],
        "keywords": listing["keywords"],
        "skills": "./skills/",
        "mcpServers": "./.mcp.json",
        "interface": dict(iface, capabilities=capabilities),
        "extensions": {"com.openai": {
            "review": review_block,
            "publication": dict(listing["publication"]),
        }},
    }
    portable_manifest = {
        "$schema": AGENT_PLUGIN_SCHEMA, "name": listing["name"], "version": listing["version"],
        "description": listing["description"], "author": listing["author"], "homepage": listing["homepage"],
        "keywords": listing["keywords"],
        "extensions": {"com.openai": {"interface": dict(iface), "publication": dict(listing["publication"]),
                                       "review": review_block}},
    }
    schema = json.loads((HERE / "schema/plugin.schema.json").read_text(encoding="utf-8"))
    errors = [f"{'/'.join(str(p) for p in e.absolute_path)}: {e.message}"
              for e in jsonschema.Draft202012Validator(schema).iter_errors(portable_manifest)]
    check(not errors, "the portable variant's plugin.json against the Agent Plugins 1.0.0 schema", "; ".join(errors))

    name, version = manifest["name"], manifest["version"]
    check(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", name) is not None and len(name) <= 64,
          "package name: a letter or digit first, letters, digits, _ and - only, at most 64 characters", name)
    check(re.fullmatch(r"\d+\.\d+\.\d+", version) is not None and len(version) <= 64,
          "version: a semantic version", version)
    text_field("description", manifest["description"], 1024)
    text_field("author name", manifest["author"]["name"], 120)
    if "url" in manifest["author"]:
        https_url("author url", manifest["author"]["url"], 2048)
    https_url("homepage", manifest["homepage"], 2048)
    keywords = manifest["keywords"]
    check(isinstance(keywords, list) and all(isinstance(k, str) and k.strip() for k in keywords),
          "keywords: a list of non-empty terms")
    check(len(keywords) <= 25, "keywords: at most 25", str(len(keywords)))

    text_field("display name", iface["displayName"], 30)
    text_field("short description", iface["shortDescription"], 30)
    text_field("long description", iface["longDescription"], 4000, single_line=False)
    text_field("developer name", iface["developerName"], 80)
    # Required in this layout: capability labels, at most 20, each at most 120 characters.
    check(isinstance(capabilities, list) and 1 <= len(capabilities) <= 20, "capabilities: one to twenty labels",
          str(len(capabilities)))
    for n, label in enumerate(capabilities, 1):
        text_field(f"capability {n}", label, 120)
    check(iface["category"] in CATEGORIES, "category: one of OpenAI's list", iface["category"])
    # A plugin with a server needs all four listing links.
    for key in ("websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"):
        https_url(key, iface[key])
    links = ("websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL")
    check(all(isinstance(iface.get(key), str) and iface[key].strip() for key in links),
          "four listing links: site, support, privacy policy, terms — a plugin with a server needs all four")
    prompts = iface["defaultPrompt"]
    check(isinstance(prompts, list) and 1 <= len(prompts) <= 3, "starter prompts: one to three", str(len(prompts)))
    for n, p in enumerate(prompts, 1):
        text_field(f"starter prompt {n}", p, 128)
        check("@" not in p, f"starter prompt {n}: no @mention")
    check(len(set(p.strip() for p in prompts)) == len(prompts), "starter prompts: unique")
    lowered = (iface["longDescription"] + " " + manifest["description"]).lower()
    for word in ("free", "pricing", "price", "subscription", "discount", "trial", "promo"):
        check(re.search(r"\b" + word + r"\b", lowered) is None, f"listing text: no '{word}'")
    check(not re.search(r"\b(plugin|mcp( server)?)\b", iface["displayName"], re.I),
          "display name: no 'Plugin' or 'MCP' appended to the product's name", iface["displayName"])
    color = iface["brandColor"]
    check(re.fullmatch(r"#[0-9A-Fa-f]{6}", color) is not None, "brand color: six-digit hex", color)
    ratio = contrast(color, "#FFFFFF")
    check(ratio >= 2, "brand color: at least 2:1 against white", f"{ratio:.2f}:1")

    print("== Review information")
    cases = review["test_cases"]
    positive, negative = cases["positive"], cases["negative"]
    check(len(positive) == POSITIVE_CASES and len(negative) == NEGATIVE_CASES,
          f"exactly {POSITIVE_CASES} positive and {NEGATIVE_CASES} negative test cases",
          f"{len(positive)} and {len(negative)}")
    for n, case in enumerate(positive, 1):
        for key in ("description", "prompt", "tools_triggered", "expected_behavior"):
            check(isinstance(case.get(key), str) and case[key].strip() != "", f"positive case {n}: {key} present")
        text_field(f"positive case {n} description", case["description"], 4000)
        text_field(f"positive case {n} expected behavior", case["expected_behavior"], 4000, single_line=False)
        check(case["tools_triggered"] == ",".join(tools), f"positive case {n}: names the tool the server exposes",
              case["tools_triggered"])
    for n, case in enumerate(negative, 1):
        check(set(case) == {"description", "prompt"}, f"negative case {n}: description and prompt only")
        text_field(f"negative case {n} description", case["description"], 4000)
        check("xpected" in case["description"], f"negative case {n}: says what should happen instead")
        check(case["prompt"] not in [c["prompt"] for c in positive], f"negative case {n}: is not also a positive prompt")
    bad = unsupported(json.dumps(cases, ensure_ascii=False))
    check(not bad, "test cases: supported characters only", ", ".join(bad))

    files = {
        ".codex-plugin/plugin.json": (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8"),
        ".mcp.json": (json.dumps(codex_mcp, indent=2) + "\n").encode("utf-8"),
        f"skills/{skill_name}/SKILL.md": skill_md.encode("utf-8"),
        f"skills/{skill_name}/agents/openai.yaml": skill_yaml.encode("utf-8"),
        "assets/icon-192.png": icon_small,
        "assets/icon-512.png": icon_large,
        f"skills/{skill_name}/assets/icon-192.png": icon_small,
        f"skills/{skill_name}/assets/icon-512.png": icon_large,
    }
    check_asset_path("composer icon", iface["composerIcon"], files)
    check_asset_path("logo", iface["logo"], files)
    agent_dir = f"skills/{skill_name}/"
    for key in ("icon_small", "icon_large"):
        value = agent["interface"][key]
        check(value.startswith("./") and ".." not in value.split("/") and "\\" not in value,
              f"skill {key}: a ./-prefixed path inside the skill", value)
        check(agent_dir + value[2:] in files, f"skill {key}: the file is in the skill", value)
        check_asset_path(f"skill {key}", "./" + agent_dir + value[2:], files)

    print("== Archive")
    skill_files = [n for n in files if n.startswith("skills/") and n.endswith("/SKILL.md")]
    check(len(skill_files) == 1 and skill_files[0].count("/") == 2,
          "exactly one skill, directly under skills/", ", ".join(skill_files))
    check(".codex-plugin/plugin.json" in files and ".mcp.json" in files
          and not any(n in ("plugin.json", "mcp.json") or n.startswith(".claude-plugin/") for n in files),
          "one manifest in the desktop app's layout, with its server file, at the archive root")
    check(manifest["skills"] == "./skills/" and skill_files and skill_files[0].startswith("skills/"),
          "the manifest's skills path is the folder that holds the skill", manifest["skills"])
    check(manifest["mcpServers"] == "./.mcp.json" and ".mcp.json" in files,
          "the manifest names the server file that is in the package", manifest["mcpServers"])
    check(json.loads(files[".mcp.json"]) == codex_mcp and set(codex_mcp["mcpServers"]) == {mcp["name"]}
          and codex_mcp["mcpServers"][mcp["name"]] == {"type": "http", "url": mcp["url"],
                                                        "extensions": {"com.openai": {"auth": {"type": mcp["auth"]}}}},
          ".mcp.json: one server, type http, the live address, no sign-in — and nothing else in the entry")
    banned = (".app.json", "hooks")
    check(not any(entry == b or entry.startswith(b + "/") for entry in files for b in banned),
          "no app reference, no lifecycle hooks")
    for entry in files:
        parts = entry.split("/")
        check(not entry.startswith("/") and "\\" not in entry and ".." not in parts
              and all(part != "" and part == part.strip() for part in parts) and len(parts) <= 20,
              "archive entry: a clean relative path", entry)
    check(len(files) <= 5000, "archive: at most 5,000 entries", str(len(files)))
    blob = zipped(files)
    check(blob == zipped(files), "the same inputs give the same bytes")
    check(len(blob) <= 100 * 1024 * 1024, "archive: at most 100 MB", f"{len(blob)} bytes")
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        check(archive.testzip() is None, "archive: every entry reads back")
        check(sorted(archive.namelist()) == sorted(files), "archive: holds exactly the built files")
    digest = hashlib.sha256(blob).hexdigest()

    if args.live:
        print("== Live")
        titles = {"websiteURL": "RigTailor — tone in plain words", "supportURL": "RigTailor — tone in plain words",
                  "privacyPolicyURL": "Privacy policy — RigTailor", "termsOfServiceURL": "Terms of use — RigTailor"}
        for key, title in titles.items():
            status, live_title = live_page(iface[key])
            check(status == "200" and live_title == title, f"live: {key} is the page it names", f"{status} | {live_title}")
        answers = live_initialize(mcp["url"])
        check(answers["initialize"]["serverInfo"]["name"] == name,
              "live: the deployed server names itself as the package does", answers["initialize"]["serverInfo"]["name"])
        check([t["name"] for t in answers["tools/list"]["tools"]] == tools, "live: the deployed server exposes the same tool")
    submittable = bool(video)
    if not submittable:
        print("NO VIDEO YET: listing.json's review.demo_recording_url is empty. OpenAI requires a video walkthrough of "
              "a plugin with a server at SUBMIT FOR REVIEW — not to upload the package and connect the server. The ZIP "
              "and Work prompt B are complete for everything up to that step; a ZIP with the video is built later.")

    print("== Outputs")
    zip_name = f"rigtailor-plugin-{version}.zip"
    allowed = {zip_name, PROMPT_A_NAME, PROMPT_B_NAME, "rigtailor", "rigtailor-local-marketplace"}
    strangers = sorted(p.name for p in out.iterdir() if p.name not in allowed) if out.exists() else []
    check(not strangers, f"{out}: holds only this build's files", ", ".join(strangers))
    out.mkdir(parents=True, exist_ok=True)
    for old in out.iterdir():
        if old.name.startswith(OWNED):
            shutil.rmtree(old) if old.is_dir() else old.unlink()
    unpacked = out / "rigtailor"
    for entry in sorted(files):
        (unpacked / entry).parent.mkdir(parents=True, exist_ok=True)
        (unpacked / entry).write_bytes(files[entry])
    zip_path = out / zip_name
    zip_path.write_bytes(blob)
    check(zip_path.read_bytes() == blob, f"written and read back: {zip_path}")
    (out / PROMPT_A_NAME).write_text((HERE / "work-prompt-A.md").read_text(encoding="utf-8"), encoding="utf-8")
    template = (HERE / "work-prompt-B.md").read_text(encoding="utf-8")
    # What the prompt says of the video walkthrough follows the package: three places differ between a package that
    # carries one and one that does not. (Until 261216 the template said "no video yet" in plain words, and the prompt
    # built with a video in the package still said it.)
    if video:
        video_note = (f"(The package carries its video walkthrough: `{video}`. It should appear under \"Review details\"; "
                      "nothing is typed there.)")
        video_step = " and the video walkthrough's address"
        video_value = f"- Video walkthrough: `{video}`"
    else:
        video_note = ("(No video walkthrough is in this version of the file. OpenAI asks for it at \"Submit for review\", "
                      "not before; a version with it follows.)")
        video_step = ". This version of the file carries no video walkthrough yet: if the portal marks it as missing, note it and go on"
        video_value = "- Video walkthrough: none in this file."
    rendered = (template.replace("<<ZIP_NAME>>", zip_name).replace("<<SHA256>>", digest)
                .replace("<<PROMPT_VERSION>>", prompt_version).replace("<<CATALOG>>", catalog)
                .replace("<<VERSION>>", version)
                .replace("<<VIDEO_NOTE>>", video_note).replace("<<VIDEO_STEP>>", video_step).replace("<<VIDEO_VALUE>>", video_value))
    for marker in ("<<ZIP_NAME>>", "<<SHA256>>", "<<PROMPT_VERSION>>", "<<CATALOG>>", "<<VERSION>>",
                   "<<VIDEO_NOTE>>", "<<VIDEO_STEP>>", "<<VIDEO_VALUE>>"):
        check(marker in template, f"work-prompt-B.md: carries {marker}")
    check("<<" not in rendered, "work prompt B: every marker replaced")
    # The prompt must not deny what the package carries, nor promise what it does not.
    check((video in rendered) is bool(video) and ("carries no video walkthrough" in rendered) is not bool(video),
          "work prompt B: says of the video what the package holds", video or "no video")
    (out / PROMPT_B_NAME).write_text(rendered, encoding="utf-8")
    # A local marketplace for testing the complete plugin in the ChatGPT desktop app (OpenAI's documented way):
    # the package exactly as built, and beside it — to be tried only if the first fails — the same skill and server
    # in the portable layout.
    market = out / "rigtailor-local-marketplace"
    shutil.copytree(unpacked, market / "plugins" / name)
    variant = market / "plugins" / "rigtailor-portable"
    for entry in sorted(files):
        if entry in (".codex-plugin/plugin.json", ".mcp.json"):
            continue
        (variant / entry).parent.mkdir(parents=True, exist_ok=True)
        (variant / entry).write_bytes(files[entry])
    (variant / "plugin.json").write_bytes((json.dumps(portable_manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
    (variant / "mcp.json").write_bytes((json.dumps(portable_mcp, indent=2) + "\n").encode("utf-8"))
    (market / ".agents" / "plugins").mkdir(parents=True)
    # The paths are relative to the MARKETPLACE ROOT — the folder that holds `.agents/` (OpenAI's docs: "Codex resolves
    # source.path relative to the marketplace root, not relative to the .agents/plugins/ folder", and the app's own
    # bundled marketplace keeps that convention). A PERSONAL marketplace lives at `~/.agents/plugins/marketplace.json`,
    # so its root is the home folder, and the plugin sits at `~/.codex/plugins/<name>`: hence `./.codex/plugins/<name>`.
    # The first file said `./plugins/<name>` — the path of a REPO marketplace — and the app answered every install on
    # 2026-12-15 with "Failed to load canonical plugin app before install: path does not exist or is not a directory".
    entry = {"policy": {"installation": "AVAILABLE", "authentication": "ON_INSTALL"}, "category": iface["category"]}
    personal = {"source": "local", "path": f"./.codex/plugins/{name}"}
    (market / ".agents" / "plugins" / "marketplace.json").write_text(json.dumps({
        "name": "rigtailor-local-test",
        "interface": {"displayName": "RigTailor (local test)"},
        "plugins": [
            dict(entry, name=name, source=personal),
            dict(entry, name="rigtailor-portable",
                 source={"source": "local", "path": f"./.codex/plugins/rigtailor-portable"}),
        ],
    }, indent=2) + "\n", encoding="utf-8")
    check(json.loads((market / ".agents" / "plugins" / "marketplace.json").read_text(encoding="utf-8"))["plugins"][0]["source"]["path"]
          == f"./.codex/plugins/{name}", "the personal marketplace's path is relative to the home folder, as the app resolves it")

    print()
    print(f"ZIP      {zip_path}  {len(blob)} bytes  sha256 {digest}")
    print(f"READY    {'the package can be submitted' if submittable else 'the package CANNOT be submitted yet: no video walkthrough address'}")
    for entry in sorted(files):
        print(f"  {len(files[entry]):>7}  {entry}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Breach as breach:
        print(f"STOPPED at: {breach}")
        sys.exit(1)
