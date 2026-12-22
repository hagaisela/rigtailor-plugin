"""Check RigTailor's Gemini connected-app listing against Google's stated limits, with a control per limit.

usage:
  python3 -I check-gemini-listing.py            # the words and the icon, offline
  python3 -I check-gemini-listing.py --live     # the same, plus the pages, the server and the verification file

Reads gemini-listing.json beside this script and listing.json (the owner's ratified ChatGPT words).
Writes nothing. Sends `initialize` and `tools/list` only — never `tools/call`.

Each limit has a CONTROL: the same check run on a copy that breaks the limit in exactly one way. A control that is
not rejected fails the run. The exit code is 0 only when every check holds and every control was rejected — but read
the lines: the counts are printed, not implied.
"""
import copy
import json
import struct
import sys
import urllib.error
import urllib.request

HERE = __file__.rsplit("/", 1)[0] if "/" in __file__ else "."
MENTION = "@RigTailor"
APP = "RigTailor"
UA = "rigtailor-owner-probe/1.0 (read-only; initialize and tools/list only)"


# ---------- reading the ratified words ----------

def resolve(doc, path):
    """Walk 'interface.defaultPrompt[0]' through keys and [n] indexes."""
    node = doc
    for part in path.replace("]", "").split("."):
        for piece in part.split("["):
            node = node[int(piece)] if isinstance(node, list) else node[piece]
    return node


def get(g, path):
    node = g
    for part in path.replace("]", "").split("."):
        for piece in part.split("["):
            node = node[int(piece)] if isinstance(node, list) else node[piece]
    return node


# ---------- Google's limits, each a function of the WHOLE listing that returns a complaint or None ----------
# (Every check takes the whole listing, so the controls call the very function the real check calls.)

def words(text):
    return len(text.split())


def c_description(g):
    d = g["connectedApp"]["description"]
    if not isinstance(d, str) or not d.strip():
        return "the description is empty"
    inner = d.strip()[:-1] if d.strip().endswith((".", "!", "?")) else d.strip()
    if any(ch in inner for ch in ".!?"):
        return "the description is more than one sentence"
    if not d.strip().endswith("."):
        return "the description does not end as a sentence"
    if not words(d) < 30:
        return f"the description has {words(d)} words; Google asks for under 30"
    return None


def c_capabilities(g):
    caps = g["connectedApp"]["capabilities"]
    if not isinstance(caps, list) or len(caps) < 3:
        return f"{len(caps) if isinstance(caps, list) else 0} capabilities; Google asks for at least 3"
    for cap in caps:
        if not isinstance(cap, str) or not cap.strip():
            return "an empty capability"
        if cap.lstrip()[0].isdigit():
            return f"a capability begins with a number: {cap!r}"
        if ";" in cap:
            return f"a capability holds a semicolon — more than one capability in an entry: {cap!r}"
    return None


def c_prompts(g):
    prompts = g["connectedApp"]["examplePrompts"]
    if not isinstance(prompts, list) or len(prompts) < 3:
        return f"{len(prompts) if isinstance(prompts, list) else 0} example prompts; Google asks for at least 3"
    with_mention = [p for p in prompts if isinstance(p, str) and p.startswith(MENTION + " ")]
    if len(with_mention) < 2:
        return f"{len(with_mention)} prompts start with '{MENTION}'; Google asks for at least 2"
    natural = [
        p for p in prompts
        if isinstance(p, str) and APP in p and not p.startswith(MENTION) and not p.startswith(APP)
    ]
    if not natural:
        return "no prompt names the app naturally without starting with it; Google asks for at least 1"
    for p in prompts:
        if not isinstance(p, str) or not p.strip():
            return "an empty example prompt"
        head = p.lstrip()[:3]
        if head[0].isdigit() and head[1:2] in (".", ")", ":"):
            return f"a prompt has a numbered prefix: {p!r}"
        if len(p) > 1 and p[0] in "\"“'" and p[-1] in "\"”'":
            return f"a prompt is wrapped in quotation marks: {p!r}"
    return None


def c_urls(g):
    for key in ("termsOfServiceUrl", "policyUrl", "websiteUrl"):
        url = g["connectedApp"].get(key)
        if not isinstance(url, str) or not url.startswith("https://"):
            return f"{key} is not an https address: {url!r}"
    return None


def c_icon(path):
    try:
        blob = open(path, "rb").read()
    except OSError as e:
        return f"the icon cannot be read: {e}"
    if len(blob) > 1024 * 1024:
        return f"the icon is {len(blob)} bytes; Google asks for at most 1 MB"
    if blob[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", blob[16:24])
    elif blob[:2] == b"\xff\xd8":
        return "a JPEG's size is not read here — check it is 512 x 512 by hand"
    else:
        return "the icon is neither a PNG nor a JPEG"
    if (w, h) != (512, 512):
        return f"the icon is {w} x {h}; Google asks for 512 x 512"
    return None


# ---------- every public word against its derivation from the ratified listing ----------

def c_derivations(g, ratified):
    complaints = []
    for path, rule in g["derivations"].items():
        mine = get(g, path)
        if "verbatim" in rule:
            ok = mine == resolve(ratified, rule["verbatim"])
        elif "mention_then" in rule:
            base = resolve(ratified, rule["mention_then"])
            rebuilt = MENTION + " " + base[0].lower() + base[1:]
            ok = mine == rebuilt
        elif "prompt_with_suffix" in rule:
            base, suffix = resolve(ratified, rule["prompt_with_suffix"][0]), rule["prompt_with_suffix"][1]
            ok = mine == base.rstrip(".") + suffix + "."
        elif "new" in rule:
            ok = isinstance(rule["new"], str) and len(rule["new"]) > 20
        else:
            ok = False
        if not ok:
            complaints.append(f"{path} does not match its derivation ({', '.join(k for k in rule)})")
    public = []
    ca = g["connectedApp"]
    public += [("connectedApp." + k, ca[k]) for k in ("name", "description", "termsOfServiceUrl", "policyUrl", "websiteUrl")]
    public += [(f"connectedApp.capabilities[{i}]", v) for i, v in enumerate(ca["capabilities"])]
    public += [(f"connectedApp.examplePrompts[{i}]", v) for i, v in enumerate(ca["examplePrompts"])]
    public += [("mcp.endpointUrl", g["mcp"]["endpointUrl"])]
    for path, _ in public:
        if path not in g["derivations"]:
            complaints.append(f"{path} is a public word with no derivation")
    return "\n".join(complaints) if complaints else None


CHECKS = [
    ("the description is one sentence under 30 words", c_description),
    ("at least 3 capabilities, none numbered, one per entry", c_capabilities),
    ("at least 3 prompts: 2 start with the mention, 1 names the app naturally", c_prompts),
    ("three https addresses", c_urls),
]


# ---------- live readings (--live) ----------

def fetch(url, data=None, headers=None, method=None):
    h = {"User-Agent": UA, "Accept": "application/json, text/event-stream, text/html"}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method or ("POST" if data else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()
    except Exception as e:  # noqa: BLE001
        return None, {}, str(e).encode()


def title_of(blob):
    text = blob.decode("utf-8", "replace").lower()
    i = text.find("<title")
    if i < 0:
        return "(no title)"
    j = text.find(">", i)
    return " ".join(text[j + 1:text.find("<", j)].split())[:80]


def live(g):
    out = []
    for key, expect in (("termsOfServiceUrl", "terms of use"), ("policyUrl", "privacy policy"), ("websiteUrl", "tone in plain words")):
        url = g["connectedApp"][key]
        status, _, blob = fetch(url)
        t = title_of(blob)
        ok = status == 200 and expect in t
        out.append((f"live  {key} answers its own page ({expect})", ok,
                    "" if ok else f"status {status}, title {t!r} — this site answers an unknown address with the home page, so the title is the reading"))
    url = g["mcp"]["endpointUrl"]
    status, _, _ = fetch(url)
    out.append(("live  the endpoint answers GET with 405", status == 405, f"GET answered {status}"))
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-11-25", "capabilities": {},
        "clientInfo": {"name": "rigtailor-owner-probe", "version": "1.0"}}}).encode()
    status, headers, blob = fetch(url, body, {"Content-Type": "application/json"})
    answered = None
    text = blob.decode("utf-8", "replace")
    for line in text.replace("}\n{", "}\n{").splitlines():
        line = line.strip()
        payload = line[5:].strip() if line.startswith("data:") else (line if line.startswith("{") else "")
        try:
            answered = json.loads(payload).get("result", {}).get("protocolVersion")
            break
        except Exception:  # noqa: BLE001
            continue
    out.append(("live  initialize, asked for 2025-11-25, answers 2025-11-25 (Google's ceiling)",
                status == 200 and answered == "2025-11-25", f"status {status}, answered {answered!r}"))
    url = g["mcp"]["domainVerificationFile"]
    status, headers, blob = fetch(url)
    in_place = False
    if status == 200 and "json" in (headers.get("Content-Type") or ""):
        try:
            in_place = isinstance(json.loads(blob).get("verification_tokens"), list)
        except Exception:  # noqa: BLE001
            in_place = False
    out.append(("live  the verification file answers 200 as JSON with a verification_tokens list",
                status == 200 and in_place,
                f"it answers {status} {headers.get('Content-Type')}, title {title_of(blob)!r} — NOT in place. "
                "A status code alone would call it placed: this site answers an unknown address with the home page."))
    return out


# ---------- the run ----------

def main():
    live_mode = "--live" in sys.argv[1:]
    g = json.load(open(f"{HERE}/gemini-listing.json", encoding="utf-8"))
    ratified = json.load(open(f"{HERE}/listing.json", encoding="utf-8"))
    holds = rejects = 0
    failures = []

    print("== the words ==")
    ca = g["connectedApp"]
    print(f"     name: {ca['name']}")
    print(f"     description ({words(ca['description'])} words): {ca['description']}")
    for i, cap in enumerate(ca["capabilities"]):
        print(f"     capability {i + 1}: {cap}")
    for i, p in enumerate(ca["examplePrompts"]):
        print(f"     example prompt {i + 1}: {p}")

    print("\n== Google's limits ==")
    for label, check in CHECKS:
        complaint = check(g)
        holds += complaint is None
        if complaint:
            failures.append(complaint)
        print(f"{'HOLDS' if complaint is None else 'FAILS'}  {label}" + (f" — {complaint}" if complaint else ""))
    complaint = c_icon(f"{HERE}/{ca['icon']}")
    holds += complaint is None
    if complaint:
        failures.append(complaint)
    print(f"{'HOLDS' if complaint is None else 'FAILS'}  the icon is a PNG or JPEG up to 1 MB, 512 x 512" + (f" — {complaint}" if complaint else ""))
    complaint = c_derivations(g, ratified)
    holds += complaint is None
    if complaint:
        failures.append(complaint)
    print(f"{'HOLDS' if complaint is None else 'FAILS'}  every public word matches its derivation from the ratified ChatGPT listing"
          + (f" — {complaint}" if complaint else ""))

    print("\n== controls (each copy must be rejected) ==")
    def mutate(fn):
        m = copy.deepcopy(g)
        fn(m)
        return m
    thirty = "word " * 29 + "word."
    assert words(thirty) == 30

    def put(path, index, value):
        """A mutation that replaces ONE entry of a list in the copy."""
        def apply(m):
            get(m, path)[index] = value
        return apply

    controls = [
        ("a description of exactly 30 words", mutate(lambda m: m["connectedApp"].__setitem__("description", thirty)), c_description),
        ("a description of two sentences", mutate(lambda m: m["connectedApp"].__setitem__("description", "One sentence here. And another one follows it.")), c_description),
        ("only two capabilities", mutate(lambda m: m["connectedApp"]["capabilities"].pop()), c_capabilities),
        ("a capability beginning with a number", mutate(put("connectedApp.capabilities", 0, "3 tones from one request")), c_capabilities),
        ("only one prompt starting with the mention", mutate(put("connectedApp.examplePrompts", 1, "a warm jazz clean tone with a little reverb.")), c_prompts),
        ("no prompt naming the app naturally", mutate(put("connectedApp.examplePrompts", 2, "The chorus-heavy intro tone of Come as You Are.")), c_prompts),
        ("a prompt with a numbered prefix", mutate(put("connectedApp.examplePrompts", 2, "1. The chorus-heavy intro tone of Come as You Are on RigTailor.")), c_prompts),
        ("a prompt wrapped in quotation marks", mutate(put("connectedApp.examplePrompts", 2, '"The chorus-heavy intro tone of Come as You Are on RigTailor."')), c_prompts),
        ("an http address", mutate(lambda m: m["connectedApp"].__setitem__("policyUrl", "http://rigtailor.com/privacy/")), c_urls),
        ("a drifted word in a mirrored capability", mutate(put("connectedApp.capabilities", 0, "Write a Tone Brief from a tone request")), None),
        ("a public word with no derivation", mutate(lambda m: m["derivations"].pop("mcp.endpointUrl")), None),
    ]
    # Each prompt control keeps the OTHER two prompt limits intact, so the copy is rejected by the limit it names.
    for label, m, check in controls:
        complaint = check(m) if check else c_derivations(m, ratified)
        rejected = complaint is not None
        rejects += rejected
        if not rejected:
            failures.append(f"CONTROL NOT REJECTED: {label}")
        print(f"{'rejected' if rejected else 'ACCEPTED — a blind spot'}  {label}" + (f" — {complaint}" if complaint else ""))

    if live_mode:
        print("\n== live readings ==")
        for label, ok, detail in live(g):
            holds += ok
            if not ok:
                failures.append(f"{label} — {detail}")
            print(f"{'HOLDS' if ok else 'FAILS'}  {label}" + (f" — {detail}" if detail and not ok else ""))

    print(f"\n{holds} checks hold, {len(controls)} controls, {rejects} rejected, {len(failures)} failure(s)")
    for f in failures:
        print("  - " + f)
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
