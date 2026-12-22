#!/usr/bin/env python3
"""Write the server's vocabulary from the app's own Tone Brief text, and check it against the app's sources.

Usage:  python3 -I vocab.py [--repo DIR] [--commit REF] [--out FILE]

Reads, never writes, the app's repository at one commit (by `git show`):
  - the generator prompt, whose cards the server must agree with (they are what the skill shows the model);
  - the sources those cards are rendered from: the recipe files, the AIRD name table, the ToneMove enum.
The card parsed from the prompt must equal the source it is rendered from, or this script stops and writes nothing.
Writes  server/src/vocab.js  — an ES module the Worker and its tests import.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROMPT_PATH = "app/src/main/assets/brief/generator-prompt.txt"
RECIPE_DIR = "data/recipes"
AIRD_TABLE = "specs/gt1000core/tables/PatchPreamp.json"
TONE_MOVE = "core/src/commonMain/kotlin/tonesmith/core/nl/ToneMove.kt"
IMPORTER = "core/src/commonMain/kotlin/tonesmith/core/brief/BriefImporter.kt"
EXTRACTOR = "core/src/commonMain/kotlin/tonesmith/core/brief/BriefTextExtractor.kt"
ESCAPES = {"NOT_A_TONE_CHANGE", "CANNOT_EXPRESS"}


class Breach(Exception):
    pass


def check(ok, label, detail=""):
    print(("HOLDS    " if ok else "BREACH   ") + label + (f" — {detail}" if detail else ""), flush=True)
    if not ok:
        raise Breach(label)


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True).stdout


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default="/home/hagai/projects/tonesmith")
    parser.add_argument("--commit", default="HEAD")
    parser.add_argument("--out", default=str(HERE / "server/src/vocab.js"))
    args = parser.parse_args()
    repo = Path(args.repo)

    commit = git(repo, "rev-parse", "--verify", args.commit + "^{commit}").decode().strip()
    raw = git(repo, "show", f"{commit}:{PROMPT_PATH}")
    prompt = raw.decode("utf-8")
    lines = prompt.split("\n")
    head = re.fullmatch(r"RigTailor Tone Architect v(\S+) — catalog (\S+)", lines[0])
    check(head is not None, "the app's text names its version and catalog on its first line", lines[0])
    print(f"app repository {repo}, commit {commit[:8]}; prompt {head.group(0)}")

    # --- the cards, as the skill shows them ---------------------------------------------------
    def line_starting(prefix):
        found = [i for i, l in enumerate(lines) if l.startswith(prefix)]
        check(len(found) == 1, f"one line starts with {prefix!r}", str(found))
        return found[0]

    i = line_starting("MOVES CARD")
    moves, j = [], i + 1
    while j < len(lines) and re.fullmatch(r"[A-Z0-9_]+(?: · [A-Z0-9_]+)*", lines[j]):
        moves += lines[j].split(" · ")
        j += 1
    sizes = re.search(r"ToneSchema: (.+)$", lines[line_starting("SIZES —")]).group(1).split(" · ")

    i = line_starting("AIRD CARD")
    aird_count = int(re.search(r"\((\d+) names\)", lines[i]).group(1))
    aird, j = [], i + 1
    while j < len(lines) and not lines[j].startswith("(names only"):
        aird += [n.strip() for n in lines[j].split(" · ")]
        j += 1

    i = line_starting("RECIPE CATALOG")
    recipe_count = int(re.search(r"\((\d+)\)", lines[i]).group(1))
    recipes, j = [], i + 1
    while j < len(lines) and re.match(r"[a-z0-9]+(?:-[a-z0-9]+)*\(", lines[j]):
        recipes.append(lines[j].split("(", 1)[0])
        j += 1

    check(len(moves) == len(set(moves)) and all(moves), "moves: no empty name, no repeat", str(len(moves)))
    check(len(aird) == aird_count == len(set(aird)) and all(aird), "AIRD card: the count its heading names, no repeat",
          f"{len(aird)} parsed, {aird_count} named")
    check(len(recipes) == recipe_count == len(set(recipes)) and all(recipes),
          "recipe catalog: the count its heading names, no repeat", f"{len(recipes)} parsed, {recipe_count} named")
    check("https://rigtailor.com/tone?spec=" in prompt, "the app's text names the web tone link")

    # --- the sources the cards are rendered from ----------------------------------------------
    tree = git(repo, "ls-tree", "--name-only", commit, RECIPE_DIR + "/").decode().split("\n")
    source_recipes = sorted(Path(p).stem for p in tree if p.startswith(RECIPE_DIR + "/") and p.count("/") == 2
                            and p.endswith(".json"))
    check(sorted(recipes) == source_recipes, "recipe ids: the card equals the recipe files", f"{len(source_recipes)} files")

    table = json.loads(git(repo, "show", f"{commit}:{AIRD_TABLE}"))
    source_aird = list(table["TYPE"]["values"].keys())
    check(sorted(aird) == sorted(source_aird), "AIRD names: the card equals the spec table's TYPE values",
          f"{len(source_aird)} in the table")

    move_source = git(repo, "show", f"{commit}:{TONE_MOVE}").decode()
    enum_body = move_source.split("enum class ToneMove {", 1)[1].split("\n}", 1)[0]
    enum_body = re.sub(r"/\*.*?\*/", "", enum_body, flags=re.S)
    enum_body = re.sub(r"//[^\n]*", "", enum_body)
    source_moves = re.findall(r"^\s*([A-Z0-9_]+)\s*,?\s*$", enum_body, flags=re.M)
    # The enum's two ESCAPES are the local model's signals ("not a tone change", "cannot express"); the card
    # renders directions only (BriefPromptProvider: "escapes excluded by the CALLER").
    directions = [m for m in source_moves if m not in ESCAPES]
    check(sorted(set(source_moves) - set(directions)) == sorted(ESCAPES),
          "moves: the enum holds exactly the two escapes beside the directions", " · ".join(sorted(ESCAPES)))
    check(moves == directions, "moves: the card equals the ToneMove enum without its escapes, in its order",
          f"{len(directions)} directions")
    source_sizes = [s.strip().lower() for s in
                    re.search(r"enum class MoveSize\s*\{([^}]*)\}", move_source).group(1).split(",") if s.strip()]
    check(sizes == source_sizes, "sizes: the card equals the MoveSize enum", " · ".join(source_sizes))
    max_moves = int(re.search(r"const val MAX_MOVES: Int = (\d+)", move_source).group(1))
    importer = git(repo, "show", f"{commit}:{IMPORTER}").decode()
    max_seed_hints = int(re.search(r"const val MAX_SEED_HINTS: Int = (\d+)", importer).group(1))
    # The importer's own routing vocabulary (011's set): a params key shaped like one of these is dropped AND
    # flagged as a routing invention. Read from the source so the server's warning cannot drift from the app's flag.
    routing_block = importer.split("private val ROUTING_WORDS: Set<String> = setOf(", 1)[1].split(")", 1)[0]
    routing_words = re.findall(r'"([^"]+)"', routing_block)
    check(len(routing_words) >= 20 and all(routing_words), "routing words: read from the importer's own set",
          f"{len(routing_words)} words")
    check('"rigtailor_brief"' in git(repo, "show", f"{commit}:{EXTRACTOR}").decode(),
          "the app's extractor names the sentinel", "rigtailor_brief")

    vocab = {
        "source": {
            "repository": "rigtailor (the app)",
            "commit": commit,
            "prompt_path": PROMPT_PATH,
            "prompt_sha256": hashlib.sha256(raw).hexdigest(),
        },
        "prompt_version": head.group(1),
        "catalog_version": head.group(2),
        "sentinel": {"key": "rigtailor_brief", "value": "1"},
        "link": {"web": "https://rigtailor.com/tone?spec=", "parameter": "spec"},
        "max_moves": max_moves,
        "max_seed_hints": max_seed_hints,
        "moves": moves,
        "sizes": sizes,
        "aird_models": aird,
        "recipes": recipes,
        "characterization_sources": ["catalog", "web_research", "request_only", "declined"],
        "amp_channels": ["natural", "dirty"],
        "tone_core_types": ["orange", "gt_model"],
        "routing_words": routing_words,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("// Generated by vocab.py from the app's own Tone Brief text — do not edit by hand.\n"
                   "export default " + json.dumps(vocab, indent=2, ensure_ascii=False) + ";\n", encoding="utf-8")
    print(f"wrote {out}: {len(moves)} moves, {len(sizes)} sizes, {len(aird)} AIRD names, {len(recipes)} recipes, "
          f"at most {max_moves} moves and {max_seed_hints} seed hints")


if __name__ == "__main__":
    try:
        main()
    except Breach as breach:
        print(f"STOPPED at: {breach}")
        sys.exit(1)
