#!/usr/bin/env python3
"""Write two DRAFTS for the site from the privacy page's own template, and check them with the site's checker.

Usage:  python3 -I make_drafts.py [--site DIR] [--out DIR]

Writes, beside this file (never into the site):
  terms/index.html     a Terms of use page, in the privacy page's template and voice
  privacy/index.html   the privacy page as it stands, with one paragraph added about the plugin and a link to the terms
Then copies the public pages of the site into a scratch folder with the two drafts in place and runs the site's
own tools/check_page.py on both. Nothing here is live: the owner reads the words first (see README.md).
"""
import argparse
import datetime
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


class Breach(Exception):
    pass


def check(ok, label, detail=""):
    print(("HOLDS    " if ok else "BREACH   ") + label + (f" — {detail}" if detail else ""), flush=True)
    if not ok:
        raise Breach(label)


def must_replace(text, old, new, label):
    check(text.count(old) == 1, f"{label}: found once", old[:70])
    return text.replace(old, new)


TERMS = [
    ("what", "What RigTailor does", [
        "The app writes the tone it builds to your pedal’s temporary memory (the edit buffer). It overwrites a patch you saved only when you tell it to. A tone is a starting point: how it sounds depends on your guitar, your amplifier, your pedal and how they are connected.",
    ]),
    ("gear", "Your pedal and your hearing", [
        "You are responsible for your equipment and for how loud you play. Start with your amplifier turned down: a new tone can be louder than the one before it. Connect and use your pedal as its maker describes. The makers of the pedals RigTailor works with are not connected with RigTailor and have not endorsed it.",
    ]),
    ("website", "This website and the link maker", [
        "The website gives you pages to read and a small program that turns a Tone Brief into a “Send to RigTailor” link. You need no account for either. Do not use them to overload the server, to interfere with them, or to reach anything other than what they offer.",
    ]),
    ("others", "AI assistants and other companies", [
        "When you paste a Tone Brief into a web AI, or use the RigTailor plugin in ChatGPT, Codex or another assistant, that company’s own terms and privacy policy apply to your conversation. On Android, the AI that runs inside the app may be provided by Google, and its terms apply to that service. Product and company names on this site belong to their owners.",
    ]),
    ("yours", "What is yours and what is ours", [
        "The tone requests you write and the patches you save are yours. RigTailor itself — the app, its instructions, its tone catalog, this website and the plugin — belongs to us and is protected by copyright and other laws. You may use it. You may not sell it, republish it, or offer it as a service to others.",
    ]),
    ("warranty", "No warranty", [
        "We provide RigTailor as it is. To the extent the law allows, we give no warranty that it will be uninterrupted or error-free, that a tone will sound the way you expect, or that a third-party pedal, amplifier or AI service will work with it.",
    ]),
    ("responsibility", "Our responsibility", [
        "To the extent the law allows, we are not responsible for loss or damage that comes from using RigTailor: for example damage to equipment, lost patches or settings, or harm to hearing. Nothing in these terms excludes a responsibility that the law does not allow us to exclude, including for death or personal injury caused by negligence, or for fraud.",
    ]),
    ("changes", "Changes", [
        "We may change or stop any part of RigTailor, and these terms, at any time. The date at the top is the date of the latest change to these terms.",
    ]),
    ("age", "Age", [
        "RigTailor is for people aged 18 and over.",
    ]),
    ("law", "Which law applies", [
        "These terms are governed by the laws of the country where the developer lives, and any dispute about them goes to the courts of that country.",
    ]),
    ("contact", "Contact", [
        "Questions about these terms: write to <a href=\"mailto:support@rigtailor.com\">support@rigtailor.com</a>.",
    ]),
]

PRIVACY_PARAGRAPH = (
    "      <p><strong>The RigTailor plugin for an AI assistant.</strong> A plugin for ChatGPT or Codex lets the "
    "assistant write a Tone Brief for you. To turn the brief into the link, the assistant sends the brief to a "
    "small program on our website. That program checks the brief, makes the link and forgets the brief: it keeps "
    "nothing and writes nothing about it to a log. As with any request to this website, its host sees that a "
    "request was made, from which internet address and when. The assistant’s company receives the brief too, as "
    "part of your conversation, under its own privacy policy.</p>\n"
)


def terms_page(template, today_long, today_iso):
    head, rest = template.split("<body>", 1)
    head = must_replace(head, "<title>Privacy policy — RigTailor</title>", "<title>Terms of use — RigTailor</title>", "the title")
    head = must_replace(
        head,
        '<meta name="description" content="What RigTailor keeps on your phone, what leaves it, who receives it and how to have it deleted.">',
        '<meta name="description" content="The terms of use of RigTailor: the app, its website and its plugin for AI assistants.">',
        "the description")
    masthead, rest = rest.split('<main class="page">', 1)
    _, tail = rest.split("</main>", 1)
    nav = (
        "    <a href=\"../\">Home</a>\n"
        "    <a href=\"../setup/\">Setup</a>\n"
        "    <a href=\"../setup/#videos\">Videos</a>\n"
        "    <a href=\"../privacy/\">Privacy</a>\n"
        "    <a href=\"./\" aria-current=\"page\">Terms</a>\n")
    check(masthead.count("    <a href=\"./\" aria-current=\"page\">Privacy</a>\n") == 1,
          "the privacy page's masthead marks Privacy as the current page")
    masthead = masthead.replace("    <a href=\"./\" aria-current=\"page\">Privacy</a>\n", nav)
    check(masthead.count("Terms</a>") == 1 and "../privacy/" in masthead, "the terms page's masthead links the site and the privacy page")
    footer = tail[tail.index("<footer"):]
    footer = must_replace(footer, "  <p><a href=\"../setup/\">Install &amp; setup</a></p>\n",
                          "  <p><a href=\"../setup/\">Install &amp; setup</a></p>\n  <p><a href=\"../privacy/\">Privacy policy</a></p>\n",
                          "the footer's privacy link")
    contents = "\n".join(f"      <li><a href=\"#{anchor}\">{title}</a></li>" for anchor, title, _ in TERMS)
    sections = "\n".join(
        f"\n    <section id=\"{anchor}\" class=\"prose\">\n      <h2>{title}</h2>\n" +
        "".join(f"      <p>{paragraph}</p>\n" for paragraph in paragraphs) + "    </section>\n"
        for anchor, title, paragraphs in TERMS)
    main = (
        '<main class="page">\n\n  <header class="head">\n'
        "    <div class=\"stitch\" aria-hidden=\"true\">\n      <svg>\n" +
        "".join(f"        <line x1=\"{3 + 25 * i}\" y1=\"3\" x2=\"{17 + 25 * i}\" y2=\"3\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\"/>\n"
                for i in range(8)) +
        "      </svg>\n    </div>\n"
        "    <h1>Terms of use</h1>\n"
        "    <div class=\"dateline\">\n      <span>RigTailor for Android and iPhone, this website and its plugin</span>\n"
        f"      <span>Last updated <time datetime=\"{today_iso}\">{today_long}</time></span>\n    </div>\n"
        "    <p class=\"intro\">RigTailor is an app for guitarists: you describe a tone in plain words and it builds that tone on your pedal. "
        "It is published by an independent developer. In these terms “we” and “us” mean that developer. "
        "These terms cover the app, the website rigtailor.com, the page that hands a tone to the app, and the RigTailor plugin for AI assistants. "
        "By using any of them you agree to these terms. They are written to be read.</p>\n"
        "  </header>\n\n"
        "  <nav class=\"contents\" aria-labelledby=\"contents-title\">\n    <p id=\"contents-title\">On this page</p>\n    <ol>\n" +
        contents + "\n    </ol>\n  </nav>\n\n  <div class=\"body\">\n" + sections + "\n  </div>\n</main>\n\n")
    # `masthead` is everything between <body> and <main>, the page's own <header>…</header> included.
    return head + "<body>" + masthead + main + footer


def privacy_page(template, today_long, today_iso):
    page = must_replace(template, "<p><strong>Report an answer.</strong>", PRIVACY_PARAGRAPH + "      <p><strong>Report an answer.</strong>",
                        "the privacy page: the plugin paragraph goes before “Report an answer”")
    page = must_replace(page, 'Last updated <time datetime="2026-12-11">11 December 2026</time>',
                        f'Last updated <time datetime="{today_iso}">{today_long}</time>', "the privacy page's date")
    page = must_replace(page, "  <p><a href=\"../setup/\">Install &amp; setup</a></p>\n</footer>",
                        "  <p><a href=\"../setup/\">Install &amp; setup</a></p>\n  <p><a href=\"../terms/\">Terms of use</a></p>\n</footer>",
                        "the privacy page's footer link to the terms")
    return page


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", default="/home/hagai/projects/rigtailor-site")
    parser.add_argument("--out", default=str(HERE))
    parser.add_argument("--date", default=datetime.date.today().isoformat())
    args = parser.parse_args()
    site, out = Path(args.site), Path(args.out)
    day = datetime.date.fromisoformat(args.date)
    today_long, today_iso = f"{day.day} {day.strftime('%B %Y')}", day.isoformat()

    template = (site / "privacy/index.html").read_text(encoding="utf-8")
    terms = terms_page(template, today_long, today_iso)
    privacy = privacy_page(template, today_long, today_iso)
    (out / "terms").mkdir(parents=True, exist_ok=True)
    (out / "privacy").mkdir(parents=True, exist_ok=True)
    (out / "terms/index.html").write_text(terms, encoding="utf-8")
    (out / "privacy/index.html").write_text(privacy, encoding="utf-8")
    print(f"wrote {out / 'terms/index.html'} ({len(terms.encode())} bytes) and {out / 'privacy/index.html'} ({len(privacy.encode())} bytes)")

    # The site's own checker, on a scratch copy of the public site with the drafts in place.
    stage = Path(tempfile.mkdtemp(prefix="rigtailor-site-stage-"))
    subprocess.run(["rsync", "-a", "--exclude", "receiver/", "--exclude", ".wrangler/", "--exclude", "*.md",
                    f"{site}/", f"{stage}/"], check=True)
    (stage / "terms").mkdir(exist_ok=True)
    shutil.copy2(out / "terms/index.html", stage / "terms/index.html")
    shutil.copy2(out / "privacy/index.html", stage / "privacy/index.html")
    checker = stage / "tools/check_page.py"
    for page in ("terms/index.html", "privacy/index.html"):
        result = subprocess.run([sys.executable, "-I", str(checker), str(stage / page)], capture_output=True, text=True)
        verdict = (result.stdout + result.stderr).strip().splitlines()
        check(any("HOLDS" in line for line in verdict) and not any("FAULT" in line for line in verdict),
              f"the site's checker on the {page.split('/')[0]} draft", " | ".join(verdict[-2:])[:200])
    shutil.rmtree(stage)


if __name__ == "__main__":
    try:
        main()
    except Breach as breach:
        print(f"STOPPED at: {breach}")
        sys.exit(1)
