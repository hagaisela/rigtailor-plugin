#!/usr/bin/env python3
"""Build RigTailor's plugin for Claude — the folder Anthropic's directory reads from a GitHub repository — and check
it against the rules Claude's pages state (read 2026-12-16 at claude.com/docs and code.claude.com/docs:
directory/publish, plugins/submit, plugins/pre-submission-checklist, plugins/build, plugins/manifest-reference).

Usage:  python3 -I build-claude.py [--repo DIR] [--commit REF] [--site DIR] [--out DIR] [--live] [--no-validate]
        python3 -I build-claude.py --selftest

Reads, never writes:  the app's repository (through build.py, by `git show`), the site's icon, and beside this file
                       listing.json, claude-listing.json, claude-README.md, claude-drafts/LICENSE-*;
                       and — to hold the one skill to the one the ChatGPT package carries — the SKILL.md under the
                       --chatgpt-dist directory (default dist/rigtailor/…/SKILL.md).
Writes:                <out>/rigtailor/ — the plugin folder: what the GitHub repository will hold;
                       <out>/rigtailor-plugin-<version>-claude.zip — the same folder zipped, for claude.ai's Upload plugin;
                       <out>/SHA256SUMS.txt.

The skill is NOT written here. build.py (the ChatGPT package's builder) renders it from the app's own sources; this
script runs build.py into a scratch folder and takes its SKILL.md byte for byte, so one text serves both packages.

Prints one line per check. A BREACH stops the build. A BLOCKS line is a finding Claude's pages say stops a
SUBMISSION but not a build (today: the license, until the owner decides): the package is written, and the closing
READY line says whether it can be submitted. The exit code is not the reading: read the lines.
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
import tempfile
import unicodedata
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

import yaml

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # importing build.py must leave no __pycache__ beside the record
sys.path.insert(0, str(HERE))
import build as chatgpt  # noqa: E402  — the ChatGPT package's builder: its checks and its live readers

Breach = chatgpt.Breach
check = chatgpt.check
OWNED = ("rigtailor-plugin-", "rigtailor", "SHA256SUMS.txt")
ALLOWED_MANIFEST_KEYS = {"name", "displayName", "version", "description", "author", "homepage", "repository", "license",
                         "keywords", "icon", "documentationUrl", "supportUrl", "privacyPolicyUrl", "termsOfServiceUrl"}
RESERVED_NAMES = {"claude", "anthropic", "official", "plugin", "mcp", "test"}
DEVICE_NAMES = {"con", "prn", "aux", "nul", *(f"com{n}" for n in range(1, 10)), *(f"lpt{n}" for n in range(1, 10))}
SYSTEM_FILES = {".DS_Store", "Thumbs.db", "desktop.ini"} | {"__MACOSX"}
IMAGE_SIGNATURES = ((b"\x89PNG\r\n\x1a\n", "png"), (b"\xff\xd8\xff", "jpeg"), (b"GIF8", "gif"))
PNG_END = b"IEND\xaeB`\x82"
SECRET_PATTERNS = (r"sk-[A-Za-z0-9_-]{16,}", r"gh[pousr]_[A-Za-z0-9]{20,}", r"AKIA[0-9A-Z]{16}",
                   r"-----BEGIN [A-Z ]*PRIVATE KEY-----", r"xox[baprs]-[A-Za-z0-9-]{10,}",
                   r"Bearer [A-Za-z0-9._-]{20,}")
ENDORSEMENT = re.compile(r"\b(official|partner(?:ed|s|ship)?|endorsed|verified|anthropic)\b", re.I)
BEHAVIOUR = re.compile(r"\b(always|never|must|do not|don't)\b", re.I)
BLOCKING = []  # findings that stop a SUBMISSION, filled by examine()


def blocks(ok, label, detail="", when_not=""):
    """A rule that stops a SUBMISSION, not a build: recorded, the build goes on."""
    if ok:
        print("HOLDS    " + label + (f" — {detail}" if detail else ""), flush=True)
    else:
        BLOCKING.append(label)
        print("BLOCKS   " + label + (f" — {when_not}" if when_not else ""), flush=True)


def weigh(text, label):
    """Not a rule with a limit: behaviour instructions inside a TOOL description or the server's instructions, which
    Claude's reviewers are told to look at. Printed, never counted as a breach."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if BEHAVIOUR.search(s)]
    for sentence in sentences:
        print(f"TO WEIGH  {label}: \"{sentence}\"")
    if not sentences:
        print(f"HOLDS    {label}: no sentence that tells Claude how to behave")


def load_json(name, data):
    try:
        return json.loads(data.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise Breach(f"{name}: valid JSON — {error}") from None


def text_of(data):
    """The file's text if it is a text file (UTF-8, no NUL), else None."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    return None if "\x00" in text else text


def image_kind(data):
    for signature, kind in IMAGE_SIGNATURES:
        if data.startswith(signature):
            if kind == "png" and not data.endswith(PNG_END):
                return None  # not a complete PNG
            return kind
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def clean_relative_path(entry):
    parts = entry.split("/")
    for part in parts:
        if part in ("", ".", "..") or part != part.strip() or part.endswith(".") or part.endswith(" "):
            return False
        if any(ord(ch) < 32 or ch in ':\\<> "|?*' for ch in part):
            return False
        if part.split(".")[0].lower() in DEVICE_NAMES:
            return False
    return True


def words_outside_code(text):
    without_fences = re.sub(r"```.*?```", "", text, flags=re.S)
    without_inline = re.sub(r"`[^`\n]*`", "", without_fences)
    return re.findall(r"[A-Za-z0-9’'\-]+", without_inline)


def one_writing_system(value):
    """True when every LETTER in the value is written in one script — the first word of the letter's Unicode name
    (LATIN, HEBREW, CYRILLIC, ...). Non-letters (spaces, hyphens, digits, punctuation) do not count. So a name wholly in
    Hebrew passes, as a Latin one does; a Latin word with one Cyrillic look-alike letter does not (two scripts), nor does a
    name that mixes Hebrew and Latin. Until 2026-12-29 this function passed Latin letters ALONE and refused every other
    script — the check's label said one writing system, its code said Latin only, and the Hebrew name OpenAI verified
    stopped the Claude build at it (quick task 261229-x1b)."""
    scripts = set()
    for ch in value:
        if not ch.isalpha():
            continue
        try:
            scripts.add(unicodedata.name(ch).split()[0])
        except ValueError:
            scripts.add("?")  # a letter with no Unicode name belongs to no script; kept apart, so it cannot pass with another
    return len(scripts) <= 1


def render_readme(template, values):
    rendered = template
    for marker, value in values.items():
        rendered = rendered.replace(f"<<{marker}>>", value)
    return rendered


def compose(ctx):
    """The plugin folder's files: path inside the folder -> bytes."""
    listing, claude, settings = ctx["listing"], ctx["claude"], ctx["claude"]["plugin"]
    manifest = {
        "name": listing["name"],
        "displayName": settings["displayName"],
        "version": listing["version"],
        "description": listing["description"],
        "author": listing["author"],
        "homepage": listing["homepage"],
        "repository": settings["repository"],
        "keywords": listing["keywords"],
        "icon": settings["icon"],
        "documentationUrl": settings["documentationUrl"],
        "supportUrl": settings["supportUrl"],
        "privacyPolicyUrl": settings["privacyPolicyUrl"],
        "termsOfServiceUrl": settings["termsOfServiceUrl"],
    }
    if settings.get("license"):
        manifest["license"] = settings["license"]
    # The Claude package's server address: claude-listing.json plugin.mcpUrl when set (a server of its own),
    # else the address both packages share (listing.json mcp.url).
    server = {"type": "http", "url": settings.get("mcpUrl") or listing["mcp"]["url"]}
    values = {
        "DISPLAY_NAME": settings["displayName"],
        "SERVER_NAME": ctx["server_name"],
        "TOOL": ctx["tool"],
        "SERVER_HOST": ctx["server_host"],
        "PRIVACY_URL": settings["privacyPolicyUrl"],
        "DOCS_URL": settings["documentationUrl"],
        "SUPPORT_MAIL": settings["supportEmail"],
    }
    for n, example in enumerate(ctx["examples"], 1):
        values[f"EXAMPLE_{n}"] = example
    readme = render_readme(ctx["readme_template"], values)
    files = {
        ".claude-plugin/plugin.json": (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8"),
        ".mcp.json": (json.dumps({"mcpServers": {ctx["server_name"]: server}}, indent=2) + "\n").encode("utf-8"),
        "README.md": readme.encode("utf-8"),
        f"skills/{ctx['skill_folder']}/SKILL.md": ctx["skill"],
        settings["icon"][2:]: ctx["icon"],
    }
    if settings.get("licenseFile"):
        files["LICENSE"] = (HERE / settings["licenseFile"]).read_bytes()
    return files


def examine(files, ctx):
    """Every static check, in order. Raises Breach at the first; collects submission blockers in BLOCKING."""
    BLOCKING.clear()
    listing, claude, settings = ctx["listing"], ctx["claude"], ctx["claude"]["plugin"]
    skill_path = f"skills/{ctx['skill_folder']}/SKILL.md"
    icon_path = settings["icon"][2:]

    print("== The folder")
    check(all(not name.startswith("/") and "\\" not in name and clean_relative_path(name) for name in files),
          "every path: a clean relative path, valid on Windows and macOS")
    lowered = [name.lower() for name in files]
    check(len(set(lowered)) == len(lowered), "no two paths that differ only by capitalization")
    check(not any(part in SYSTEM_FILES or part.startswith("__MACOSX")
                  for name in files for part in name.split("/")), "no macOS or Windows system file")
    check(len(files) <= 512, "the plugin: 512 files or fewer", str(len(files)))
    kinds = {}
    for name, data in files.items():
        kind = image_kind(data) if Path(name).suffix.lower() in (".png", ".jpg", ".jpeg", ".gif", ".webp") else None
        text = None if kind else text_of(data)
        if kind:
            kinds[name] = "image"
        elif text is not None and Path(name).suffix.lower() in ("", ".md", ".json", ".txt", ".svg"):
            kinds[name] = "text"
            check(len(data) < 256 * 1024, f"{name}: a text file under 256 KiB", f"{len(data)} bytes")
        else:
            raise Breach(f"{name}: only text, SVG, PNG, JPEG, GIF, WebP and font files are accepted by the directory")
        check(len(data) < 5 * 1024 * 1024, f"{name}: under 5 MiB", f"{len(data)} bytes")

    # The manifest is parsed here (before the exact-file-set check below) so that the license blocker — the
    # directory's own requirement — is the check that names a missing license, not the set comparison.
    manifest = load_json(".claude-plugin/plugin.json", files[".claude-plugin/plugin.json"])
    check(isinstance(manifest, dict), "the manifest: a JSON object")
    blocks(bool(manifest.get("license")) or "LICENSE" in files,
           "a license: the field in the manifest or a LICENSE file in the folder",
           "the manifest's field" if manifest.get("license") else "LICENSE file",
           when_not="the directory blocks a submission without one (validation: License missing); it is the owner's "
                    "decision, in claude-listing.json: plugin.license or plugin.licenseFile")

    dot_files = [name for name in files if name.startswith(".claude-plugin/")]
    check(sorted(dot_files) == [".claude-plugin/icon.png", ".claude-plugin/plugin.json"],
          "only the manifest and the listing icon sit inside .claude-plugin/",
          ", ".join(sorted(dot_files)))
    # The LICENSE file's presence is the license blocker's judgment (above); the set comparison ignores it,
    # so a missing license is named by the check written for it, never by this one.
    expected = {".claude-plugin/plugin.json", ".mcp.json", "README.md", skill_path, icon_path}
    check(set(files) - {"LICENSE"} == expected,
          "the plugin holds exactly: the manifest, the server file, the README, one skill, the icon"
          + (", the license" if settings.get("licenseFile") else "") + " — no script, hook, command or agent",
          ", ".join(sorted((set(files) - {"LICENSE"}) ^ expected)))

    print("== The manifest")
    check(set(manifest) <= ALLOWED_MANIFEST_KEYS, "the manifest: only fields Claude's reference names",
          ", ".join(sorted(set(manifest) - ALLOWED_MANIFEST_KEYS)))
    name = manifest.get("name")
    check(isinstance(name, str) and re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", name) is not None
          and len(name) <= 64, "name: lowercase letters, digits and hyphens, a letter or digit first and last, at most 64",
          str(name))
    # Claude's pages: a reserved word as the whole name is blocked; a name that passes as one of Anthropic's own
    # plugins is refused by the loader. Every case of that second rule holds claude/anthropic as a part or starts
    # with cc-plugin-, so three checks cover both — each with its own mutation in the selftest.
    check(name not in RESERVED_NAMES,
          "name: not a reserved word on its own (claude, anthropic, official, plugin, mcp, test)", name)
    check(not name.startswith("cc-plugin-"), "name: not one of Claude Code's own plugin prefixes (cc-plugin-)", name)
    check(not set(name.split("-")) & RESERVED_NAMES,
          "name: no reserved word as a part, so it cannot pass as one of Anthropic's own plugins", name)
    check(name == listing["name"], "name: the one both packages share", name)
    display, author = manifest.get("displayName"), manifest.get("author")
    check(isinstance(display, str) and display.strip() != "" and one_writing_system(display),
          "displayName: set, in one writing system", str(display))
    check(isinstance(author, dict) and isinstance(author.get("name"), str) and author["name"].strip() != ""
          and one_writing_system(author["name"]), "author: an object with a name, in one writing system")
    check(isinstance(manifest.get("version"), str) and re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"]) is not None
          and manifest["version"] == listing["version"], "version: a semantic version, the one both packages share",
          str(manifest.get("version")))
    description = manifest.get("description")
    check(isinstance(description, str) and description.strip() != "" and "\n" not in description,
          "description: set, on one line", f"{len(description)} characters" if isinstance(description, str) else "")
    keywords = manifest.get("keywords")
    check(isinstance(keywords, list) and all(isinstance(k, str) and k.strip() for k in keywords),
          "keywords: discovery tags, each a non-empty string", str(len(keywords)) if isinstance(keywords, list) else "")
    for key in ("homepage", "repository", "documentationUrl", "supportUrl", "privacyPolicyUrl", "termsOfServiceUrl"):
        chatgpt.https_url(f"{key}", manifest.get(key, ""))
    check(urlsplit(manifest["repository"]).hostname == "github.com", "repository: a github.com address — the directory reads repositories on github.com",
          manifest["repository"])
    check(manifest["homepage"] == listing["homepage"], "homepage: the one both packages share")
    icon = manifest.get("icon", "")
    check(icon.startswith("./") and ".." not in icon.split("/") and icon[2:] in files,
          "icon: a ./-prefixed path to an image inside the plugin", icon)
    width, height = chatgpt.png_size(files[icon_path], "icon")
    check(width == height, "icon: square", f"{width} x {height}")

    print("== The server file")
    mcp = load_json(".mcp.json", files[".mcp.json"])
    servers = mcp.get("mcpServers") if isinstance(mcp, dict) else None
    check(isinstance(servers, dict) and list(servers) == [ctx["server_name"]], ".mcp.json: one server, under its name",
          ", ".join(servers) if isinstance(servers, dict) else "")
    entry = servers[ctx["server_name"]]
    check(isinstance(entry, dict) and set(entry) == {"type", "url"}, "the server entry: a type and a URL, nothing else",
          ", ".join(sorted(entry)))
    check(entry.get("type") == "http", "the server's type: http — Streamable HTTP, the transport this server speaks",
          str(entry.get("type")))
    chatgpt.https_url("the server's address", entry.get("url", ""))
    check(entry.get("url") == (settings.get("mcpUrl") or listing["mcp"]["url"]),
          "the server's address: the Claude override when set, else the address both packages share", entry.get("url", ""))

    print("== The skill")
    skill = files[skill_path].decode("utf-8")
    lines = skill.split("\n")
    check(skill.startswith("---\n") and sum(1 for line in lines if line == "---") == 2,
          "the skill: exactly the front matter's two --- lines")
    front = yaml.safe_load(skill.split("---\n", 2)[1])
    check(isinstance(front, dict) and set(front) == {"name", "description"}, "the skill's front matter: name and description only",
          ", ".join(sorted(front)) if isinstance(front, dict) else "")
    skill_name = front.get("name")
    check(isinstance(skill_name, str) and skill_name == ctx["skill_folder"]
          and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", skill_name) is not None and 1 <= len(skill_name) <= 64,
          "the skill's name: lowercase letters, digits and single hyphens, equal to its folder's", str(skill_name))
    front_description = front.get("description")
    check(isinstance(front_description, str) and front_description.strip() != "" and len(front_description) <= 1024,
          "the skill's description: a single text value Claude reads to decide when to load the skill",
          f"{len(front_description)} characters" if isinstance(front_description, str) else type(front_description).__name__)
    check(f"`{ctx['tool']}`" in skill, "the skill names the server's tool")
    chatgpt_package = Path(ctx["chatgpt_dist"]) / "rigtailor" / "skills" / ctx["skill_folder"] / "SKILL.md"
    if chatgpt_package.exists():
        check(chatgpt_package.read_bytes() == files[skill_path],
              "the skill is the ChatGPT package's, byte for byte — one text in both stores",
              hashlib.sha256(files[skill_path]).hexdigest()[:12])
    else:
        print("NOT READ no ChatGPT package under the --chatgpt-dist directory — the skill was not held against another package's")

    print("== The README (the listing's description)")
    readme = files["README.md"].decode("utf-8")
    words = words_outside_code(readme)
    check(len(words) >= 40, "README: at least 40 words outside code blocks", str(len(words)))
    check("<<" not in readme and ">>" not in readme, "README: every marker replaced")
    for heading in ("## Use it", "## Data", "## Troubleshooting"):
        check(any(line == heading for line in readme.split("\n")), f"README: a section {heading!s}")
    for n, example in enumerate(ctx["examples"], 1):
        check(f'{n}. "{example}"' in readme, f"README: example {n} is one of the three the listing shows")
    check(len(ctx["examples"]) >= 3, "README: at least three working examples (the directory's policy asks for three)")
    check(ctx["server_host"] in readme, "README: names the host the brief is sent to", ctx["server_host"])
    check(f"`{ctx['tool']}`" in readme and f"`{ctx['server_name']}`" in readme, "README: names the tool and the connector")
    check(settings["supportEmail"] in readme, "README: a support contact")
    check(ENDORSEMENT.search(readme) is None and ENDORSEMENT.search(description) is None,
          "README and description: no word that suggests Anthropic's partnership or endorsement")
    check("produce sound" in readme and "does not connect to a pedal" in readme,
          "README: says in plain words that the plugin makes no sound and reaches no pedal")
    check("keeps nothing" in readme and "needs no account" in readme, "README: says what the server keeps")

    print("== Nothing hidden")
    for name_, data in files.items():
        text = text_of(data)
        if text is None:
            continue
        for pattern in SECRET_PATTERNS:
            check(re.search(pattern, text) is None, f"{name_}: no credential", pattern)
        if name_ != skill_path:
            check("openai-apps-challenge" not in text and "com.openai" not in text,
                  f"{name_}: nothing of another store's portal")


def zipped(folder, files):
    """The folder as the archive's single top-level entry, with its directories; the same inputs give the same bytes."""
    buffer = io.BytesIO()
    directories = {str(parent) + "/" for name in files for parent in Path(name).parents
                   if str(parent) != "."} | {""}
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for directory in sorted(directories, key=lambda d: (d.count("/"), d)):
            info = zipfile.ZipInfo(f"{folder}/{directory}", date_time=(1980, 1, 1, 0, 0, 0))
            info.external_attr = (0o40755 << 16) | 0x10
            archive.writestr(info, b"")
        for name in sorted(files):
            info = zipfile.ZipInfo(f"{folder}/{name}", date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, files[name])
    return buffer.getvalue()


def selftest(ctx):
    """Break a copy of the built package one way at a time; every check must see ITS OWN break (a break caught by
    another check leaves the check it was meant for unproven, and reads WRONG CHECK). Exit 1 if one is not seen."""
    import contextlib

    good = compose(ctx)
    skill_path = f"skills/{ctx['skill_folder']}/SKILL.md"
    icon_path = ctx["claude"]["plugin"]["icon"][2:]
    examples = list(ctx["examples"])

    def with_manifest(files, **changes):
        files[".claude-plugin/plugin.json"] = json.dumps(
            {**json.loads(files[".claude-plugin/plugin.json"]), **changes}).encode("utf-8")
        return files

    def with_text(name, text):
        def mutate(files):
            files[name] = (text(files[name].decode("utf-8")) if callable(text) else text).encode("utf-8")
            return files
        return mutate

    def only_two_examples(files):
        ctx["examples"] = examples[:2]
        return files

    mutations = [  # (what is broken, how, a part of the label of the check that must see it)
        ("README under 40 words", with_text("README.md", "# RigTailor\n\nShort.\n"), "at least 40 words"),
        ("no license anywhere", lambda f: {k: v for k, v in f.items() if k != "LICENSE"}, "BLOCKS:a license"),
        ("a second file in .claude-plugin/", lambda f: dict(f, **{".claude-plugin/notes.txt": b"x"}), "only the manifest and the listing icon sit"),
        ("a Windows device name", lambda f: {("aux.md" if k == "README.md" else k): v for k, v in f.items()}, "valid on Windows and macOS"),
        ("a text file over 256 KiB", with_text("README.md", lambda t: t + "\n" + "word " * 60000), "under 256 KiB"),
        ("a truncated PNG", lambda f: dict(f, **{icon_path: f[icon_path][:-12]}), "only text, SVG, PNG"),
        ("a stray hooks file", lambda f: dict(f, **{"hooks/hooks.json": b'{"hooks":{}}'}), "the plugin holds exactly"),
        ("a broken manifest", with_text(".claude-plugin/plugin.json", "{not json"), "valid JSON"),
        ("an unknown manifest field", lambda f: with_manifest(f, interface={}), "only fields Claude's reference names"),
        ("an upper-case name", lambda f: with_manifest(f, name="RigTailor"), "name: lowercase letters"),
        ("a name that differs from the ChatGPT package's", lambda f: with_manifest(f, name="rigtailor-2"), "the one both packages share"),
        ("a reserved word as the whole name", lambda f: with_manifest(f, name="test"), "not a reserved word on its own"),
        ("a Claude Code plugin prefix", lambda f: with_manifest(f, name="cc-plugin-rigtailor"), "own plugin prefixes"),
        ("a reserved word as a part of the name", lambda f: with_manifest(f, name="test-rigtailor"), "no reserved word as a part"),
        ("a name that passes as Anthropic's own", lambda f: with_manifest(f, name="mcp-for-claude"), "no reserved word as a part"),
        ("a look-alike letter in the author's name", lambda f: with_manifest(f, author={"name": "RigTailоr"}), "in one writing system"),
        ("a name in two writing systems", lambda f: with_manifest(f, author={"name": "חגי Sela"}), "in one writing system"),
        ("the icon path climbing out", lambda f: with_manifest(f, icon="./../icon.png"), "a ./-prefixed path"),
        ("the server on http", with_text(".mcp.json", json.dumps({"mcpServers": {"rigtailor": {"type": "http", "url": "http://rigtailor.com/mcp"}}})), "an HTTPS address"),
        ("the server on the SSE transport", with_text(".mcp.json", json.dumps({"mcpServers": {"rigtailor": {"type": "sse", "url": "https://rigtailor.com/mcp"}}})), "the transport this server speaks"),
        ("a header on the server entry", with_text(".mcp.json", json.dumps({"mcpServers": {"rigtailor": {"type": "http", "url": "https://rigtailor.com/mcp", "headers": {"Authorization": "Bearer x"}}}})), "a type and a URL, nothing else"),
        ("a second front matter block in the skill", with_text(skill_path, lambda t: t + "\n---\nname: other\n---\n"), "exactly the front matter's two --- lines"),
        ("the skill's description as a list", with_text(skill_path, "---\nname: tone-brief\ndescription:\n  - one\n---\n\nbody\n"), "a single text value"),
        ("the skill's text changed", with_text(skill_path, lambda t: t + "\nextra\n"), "byte for byte"),
        ("a marker left in the README", with_text("README.md", lambda t: t + "\n<<TOOL>>\n"), "every marker replaced"),
        ("the README naming another host", with_text("README.md", lambda t: t.replace(ctx["server_host"], "example.com")), "names the host the brief is sent to"),
        ("the README without its Data section", with_text("README.md", lambda t: t.replace("## Data", "## Notes")), "a section ## Data"),
        ("the README claiming to be official", with_text("README.md", lambda t: t + "\nThe official plugin.\n"), "partnership or endorsement"),
        ("a credential in the README", with_text("README.md", lambda t: t + "\nkey sk-abcdefghijklmnopqrst\n"), "no credential"),
        ("another store's portal named", with_text("README.md", lambda t: t + "\nopenai-apps-challenge\n"), "nothing of another store's portal"),
        ("only two examples", only_two_examples, "at least three working examples"),
    ]
    outcomes = []
    for label, mutate, expected in mutations:
        mutated = mutate(dict(good))
        wants_block, wants = expected.startswith("BLOCKS:"), expected.split(":", 1)[-1]
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                examine(mutated, ctx)
            result = "NOT SEEN (no check fired)"
            if wants_block:
                result = "SEEN" if any(wants in b for b in BLOCKING) else "NOT SEEN (not recorded as blocking)"
        except Breach as breach:
            text = str(breach)
            result = "SEEN" if wants in text else f"WRONG CHECK ({text[:110]})"
        finally:
            ctx["examples"] = examples
        outcomes.append((label, wants, result))
    for label, wants, result in outcomes:
        print(f"{result:34s} {label}   — the check that must see it names: {wants}")
    seen = sum(1 for _, _, result in outcomes if result == "SEEN")
    print(f"SELFTEST {seen} of {len(outcomes)} mutations seen, each by the check that was written for it")
    # The honest cases, so a check STRICTER than its label is seen too: names that must PASS — Latin, and Hebrew, and each
    # with a non-letter inside — read green here (2026-12-29: the author check refused the Hebrew name OpenAI verified).
    honest = ["RigTailor", "Hagai Sela", "O'Brien-Smith", "חגי סלע", "חגי-סלע", "Hagai Sela 3rd"]
    passed = 0
    for name in honest:
        ok = one_writing_system(name)
        passed += ok
        print(f"{'PASSES' if ok else 'REFUSED':34s} honest name {name!r}   — one writing system, as the label says")
    print(f"SELFTEST {passed} of {len(honest)} honest names pass the author's check")
    return 0 if seen == len(outcomes) and passed == len(honest) else 1


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default="/home/hagai/projects/rigtailor")
    parser.add_argument("--commit", default="HEAD")
    parser.add_argument("--site", default="/home/hagai/projects/rigtailor-site")
    parser.add_argument("--out", default=str(HERE / "dist-claude-1.4.0"))
    parser.add_argument("--chatgpt-dist", dest="chatgpt_dist", default=str(HERE / "dist-1.4.0"), help="the directory holding the ChatGPT package this package's skill is held against (its rigtailor/…/SKILL.md); default dist/")
    parser.add_argument("--live", action="store_true", help="also hold the package against the deployed site and server")
    parser.add_argument("--no-validate", action="store_true", help="do not run `claude plugin validate`")
    parser.add_argument("--selftest", action="store_true", help="break a copy of the package and see every check fire")
    args = parser.parse_args()

    print("== Source: the ChatGPT package's builder renders the skill from the app's own sources")
    scratch = Path(tempfile.mkdtemp(prefix="rigtailor-chatgpt-build-"))
    try:
        command = [sys.executable, "-I", str(HERE / "build.py"), "--repo", args.repo, "--commit", args.commit,
                   "--site", args.site, "--out", str(scratch)] + (["--live"] if args.live else [])
        run = subprocess.run(command, capture_output=True, text=True)
        output = run.stdout.strip().splitlines()
        check(run.returncode == 0, "build.py built the ChatGPT package",
              " | ".join(output[-2:])[:300] if run.returncode else f"{sum(line.startswith('HOLDS') for line in output)} checks HOLDS")
        source_line = next((line for line in output if line.startswith("app repository")), "")
        print(f"HOLDS    {source_line}")
        listing = json.loads((HERE / "listing.json").read_text(encoding="utf-8"))
        claude = json.loads((HERE / "claude-listing.json").read_text(encoding="utf-8"))
        skill_folder = listing["skill"]["name"]
        ctx = {
            "listing": listing,
            "claude": claude,
            "skill": (scratch / "rigtailor" / "skills" / skill_folder / "SKILL.md").read_bytes(),
            "skill_folder": skill_folder,
            "chatgpt_dist": args.chatgpt_dist,
            "tool": listing["skill"]["tool"],
            "server_name": listing["mcp"]["name"],
            "server_host": urlsplit(listing["mcp"]["url"]).hostname,
            "examples": list(listing["interface"]["defaultPrompt"]),
            "icon": Path(args.site, "assets/icon/icon-512.png").read_bytes(),
            "readme_template": (HERE / "claude-README.md").read_text(encoding="utf-8"),
        }
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    check(len(ctx["examples"]) == 3, "listing.json carries exactly three example prompts", str(len(ctx["examples"])))
    check(set(claude["plugin"]) >= {"displayName", "repository", "icon", "documentationUrl", "supportUrl",
                                    "privacyPolicyUrl", "termsOfServiceUrl", "supportEmail"},
          "claude-listing.json: every setting the manifest and the README need")
    license_file = claude["plugin"].get("licenseFile")
    check(claude["plugin"]["icon"] == "./.claude-plugin/icon.png" and (license_file is None or isinstance(license_file, str)),
          "claude-listing.json: the icon and the license file as this build reads them")

    if args.selftest:
        return selftest(ctx)

    files = compose(ctx)
    examine(files, ctx)

    if args.live:
        print("== Live")
        settings = claude["plugin"]
        # Each title exactly as the page's own <title> spells it in its HTML: live_page() returns that text unescaped,
        # so the setup page's ampersand reads "&amp;". (The first build stopped here on "Install & setup" — the
        # page was right and this literal was not.)
        pages = [("homepage", listing["homepage"], "RigTailor — tone in plain words"),
                 ("documentationUrl", settings["documentationUrl"], "Install &amp; setup — RigTailor"),
                 ("supportUrl", settings["supportUrl"], "RigTailor — tone in plain words"),
                 ("privacyPolicyUrl", settings["privacyPolicyUrl"], "Privacy policy — RigTailor"),
                 ("termsOfServiceUrl", settings["termsOfServiceUrl"], "Terms of use — RigTailor")]
        for key, url, title in pages:
            status, live_title = chatgpt.live_page(url)
            check(status == "200" and live_title == title, f"live: {key} is the page it names", f"{status} | {live_title}")
        answers = chatgpt.live_initialize(listing["mcp"]["url"])
        check(answers["initialize"]["serverInfo"]["name"] == listing["name"],
              "live: the deployed server names itself as the manifest does", answers["initialize"]["serverInfo"]["name"])
        tools = answers["tools/list"]["tools"]
        check([t["name"] for t in tools] == [ctx["tool"]], "live: the deployed server exposes the one tool the skill names")
        deployed = tools[0]
        check(isinstance(deployed.get("title"), str) and deployed["title"].strip() != "",
              "live: the tool carries a title — the portal flags a tool without one", str(deployed.get("title")))
        annotations = deployed.get("annotations", {})
        check(annotations.get("readOnlyHint") is True and annotations.get("destructiveHint") is False,
              "live: the tool's annotations — readOnlyHint true, destructiveHint false", json.dumps(annotations))
        check(len(deployed["name"]) <= 64, "live: the tool's name is 64 characters or fewer", deployed["name"])
        weigh(deployed.get("description", ""), "the deployed tool's description")
        weigh(answers["initialize"].get("instructions", ""), "the server's instructions")

    print("== Archive")
    blob = zipped(listing["name"], files)
    check(blob == zipped(listing["name"], files), "the same inputs give the same bytes")
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        check(archive.testzip() is None, "archive: every entry reads back")
        members = [n for n in archive.namelist() if not n.endswith("/")]
        check(sorted(members) == sorted(f"{listing['name']}/{name}" for name in files), "archive: holds exactly the built files")
        check({n.split("/")[0] for n in archive.namelist()} == {listing["name"]},
              "archive: the plugin folder is its single top-level entry")
    digest = hashlib.sha256(blob).hexdigest()

    out = Path(args.out)
    strangers = sorted(p.name for p in out.iterdir() if p.name not in OWNED and not p.name.startswith(OWNED)) if out.exists() else []
    check(not strangers, f"{out}: holds only this build's files", ", ".join(strangers))
    unpacked = out / listing["name"]
    for old in (out.iterdir() if out.exists() else []):
        if old.name in OWNED or old.name.startswith(OWNED):
            shutil.rmtree(old) if old.is_dir() else old.unlink()
    for name in sorted(files):
        (unpacked / name).parent.mkdir(parents=True, exist_ok=True)
        (unpacked / name).write_bytes(files[name])
    check(all((unpacked / name).read_bytes() == data for name, data in files.items()), "written and read back: the plugin folder")
    zip_path = out / f"rigtailor-plugin-{listing['version']}-claude.zip"
    zip_path.write_bytes(blob)
    check(zip_path.read_bytes() == blob, f"written and read back: {zip_path}")
    sums = [f"{digest}  {zip_path.name}"] + [
        f"{hashlib.sha256(data).hexdigest()}  {listing['name']}/{name}" for name, data in sorted(files.items())]
    (out / "SHA256SUMS.txt").write_text("\n".join(sums) + "\n", encoding="utf-8")

    if not args.no_validate:
        if shutil.which("claude") is None:
            print("NOT RUN  claude plugin validate: no claude command on this machine")
        else:
            run = subprocess.run(["claude", "plugin", "validate", "--strict", str(unpacked)], capture_output=True, text=True)
            verdict = (run.stdout + run.stderr).strip().splitlines()
            passed = any("Validation passed" in line and "warnings" not in line for line in verdict)
            check(passed, "claude plugin validate --strict: the loader's own check of the folder",
                  " | ".join(verdict[-3:])[:400])

    print()
    print(f"FOLDER   {unpacked}")
    print(f"ZIP      {zip_path}  {len(blob)} bytes  sha256 {digest}")
    for name in sorted(files):
        print(f"  {len(files[name]):>7}  {name}")
    print(f"READY    {'the folder can go into its GitHub repository and be submitted' if not BLOCKING else 'NOT ready to submit: ' + '; '.join(BLOCKING)}")
    return 0 if not BLOCKING else 2


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Breach as breach:
        print(f"STOPPED at: {breach}")
        sys.exit(1)
