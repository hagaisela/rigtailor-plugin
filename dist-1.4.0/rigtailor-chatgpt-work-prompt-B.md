# RigTailor plugin — upload it to OpenAI's plugin portal and connect its server

(The package carries its video walkthrough: `https://youtu.be/w8OSNqBHzaM`. It should appear under "Review details"; nothing is typed there.)

## Result I want

The RigTailor plugin — a finished ZIP file on this Mac — is uploaded to OpenAI's plugin portal, its server is connected and its tool is scanned, its review information and listing are checked against the values below, and the automatic checks are read to me. Then you stop. Nothing is submitted for review and nothing is published unless I write "submit" in chat.

## What this is

RigTailor is my own personal project: a phone app that builds guitar tones on a BOSS GT-1000 family pedal from plain language. The plugin has two parts: one skill (instructions for writing a "Tone Brief" for a tone request) and one server of mine at `https://rigtailor.com/mcp`, which exposes ONE tool, `make_tone_link`. There is no sign-in: no account, no OAuth, no key. The ZIP is finished; do not change it. Your part is the portal only.

## The only places you may work

1. The portal: https://platform.openai.com/plugins (the Plugins page) and the draft's own pages under it.
2. My organization's settings page, to read one line: https://platform.openai.com/settings/organization/general
3. OpenAI's own instructions, which are the authority whenever a screen differs from my steps: https://developers.openai.com/plugins/deploy/submission , https://developers.openai.com/plugins/deploy/submission-errors and https://developers.openai.com/plugins/deploy/app-review
4. The file `~/Downloads/rigtailor-plugin-1.4.0.zip`.
5. One address of mine, opened in a browser tab only at step 7, only to read it: https://rigtailor.com/.well-known/openai-apps-challenge

Nothing else.

## The file

- Path: `~/Downloads/rigtailor-plugin-1.4.0.zip`
- SHA-256: `2dfb860a9d56b2d51f698a84453716ff4bb256c9a8d3aa2fec37be559aea5a7f`
- Check the hash before uploading. You may run exactly one command in the terminal, this one: `shasum -a 256 ~/Downloads/rigtailor-plugin-1.4.0.zip` — and no other command at any time. If the hash differs, stop.

## Before you touch anything — two readings, then wait for my yes

1. Tell me the exact name of the organization you are signed into on the settings page. Then wait. The plugin will belong to whichever organization it is created in, and it must be my own personal one — not a company's or a team's. If it is a company or team workspace, stop.
2. Tell me whether that page still shows my identity verification as approved (individual). If it does not: open the page for me and stop — the verification is mine to do by hand.

## Order of work — after my yes

3. On the Plugins page choose "Upload new or existing plugin". If a draft named RigTailor already exists, open it and continue at step 5. Otherwise choose my verified developer identity, choose "Upload plugin", and upload the file. If you cannot pick the file in the browser's file dialog, tell me and wait; I will pick it.
4. If validation fails: use "Copy issues" if it is offered and report every message word for word. Stop. Do not edit the ZIP or any file to make a check pass; a fix is made on my side and I will give you a new file.
5. Open "Metadata & Skills". Report the package version it shows. Report every issue under "Issues" word for word, or that there is none. OpenAI says skill scans can take up to two hours: if they are still running after 15 minutes, stop and report, and I will ask you to continue later.
6. Open "MCPs", select the server, and choose "Connect" to open "Connect MCP server". Check that the server address is `https://rigtailor.com/mcp` and that authentication is none. If the dashboard asks for settings the ZIP already carries, enter the same values.
7. The domain check. The portal shows a challenge token and the address where it must appear. Copy the token EXACTLY, character for character, and show it to me in chat. Then STOP and wait: I place it on my server myself. When I write "the token is in place", open the address named in place 5 above in a browser tab and confirm that it shows exactly that token and nothing else. Close the tab. Then press the portal's button that verifies the domain.
8. Connect the server and wait for the automated tool scan to finish. Report every tool it found — there should be exactly one, `make_tone_link`, with readOnlyHint true, destructiveHint false and openWorldHint false — and every issue word for word.
9. Open "Review information", then "Review details". Check what the portal imported against the values below: five positive and three negative test cases, the release notes and the video walkthrough's address. Tell me if it asks for reviewer credentials — it should not, because the plugin has no sign-in. Report every difference. Do not type a correction: these come from the file.
10. Read the listing the portal now shows, field by field, against the values below. Report every difference. Do not type a correction: the listing comes from the file.
11. Stop and ask me in chat whether to submit.
12. Only after I write "submit": select the draft, choose "Submit for review", show me each policy attestation it asks for, and tick each only when I have said yes to it. Then read me the "Review status". Never press "Publish plugin": publishing waits for a separate "publish" from me, after OpenAI's approval email.

## Values the portal must show (they come from the file; never reword, never add)

- Display name: RigTailor
- Short description: Turn a song into a pedal tone
- Category: Creativity
- Website: https://rigtailor.com/
- Support: https://rigtailor.com/
- Privacy policy: https://rigtailor.com/privacy/
- Terms of service: https://rigtailor.com/terms/
- Brand color: #4F54D8
- Starter prompts (three):
  1. Give me the tone of the opening riff of Master of Puppets.
  2. A warm jazz clean tone with a little reverb.
  3. The chorus-heavy intro tone of Come as You Are.
- Package: name `rigtailor`, version 1.4.0, one skill named `tone-brief` (its text is RigTailor Tone Architect v2.5, catalog 2026-12-14).
- Server: one, named `rigtailor`, at `https://rigtailor.com/mcp`, no sign-in; it exposes one tool, `make_tone_link`.
- Test cases: five positive and three negative, each as the file carries them.
- Release notes: as the file carries them.
- Video walkthrough: `https://youtu.be/w8OSNqBHzaM`
- Developer name: OpenAI fills it in from my verified identity.

## Stop and hand back to me when

- a sign-in, password, one-time code, payment card, billing or upgrade screen appears;
- a page asks to create an OAuth client, a client secret, an API key, a new project or a new organization — the server needs no sign-in, so something is wrong;
- the project is said to have EU data residency, or the portal will not let a plugin with a server be submitted from it;
- the organization is not my own;
- any error is still there after one retry;
- anything on a screen differs from these steps in a way the three OpenAI pages do not answer;
- anything is unclear. A question to me costs nothing; a wrong click here is seen by a reviewer.

## The wall — outside the five places above, touch nothing

- Do not use Plugin Creator, and do not create or edit the plugin inside ChatGPT itself; the portal and the file are the only route.
- Do not test the plugin in a chat during this task.
- Do not modify, unzip, rename, move or copy the ZIP. Create, edit or delete no other file on this Mac. Change nothing in `~/Downloads`.
- Do not install anything. Do not change browser settings.
- Do not change organization settings, members, roles, projects, keys or billing. Do not delete any plugin or draft.
- Do not open ChatGPT conversations, other pages of rigtailor.com, Cloudflare, GitHub, Google Play, App Store Connect, mail, or any other site.
- Do not accept terms for me, except the submission's own attestations after my yes to each.
- Do not paste the ZIP's contents or this prompt into any other site or chat.

## Report — numbered, at the end, in this order; write "not done" or "not confirmed" wherever that is the truth

1. Organization name; whether I said yes.
2. The verification line as the page shows it.
3. File hash: matched, or not.
4. The plugin's address in the portal; its name, version and status.
5. Validation: passed, or every message word for word.
6. "Metadata & Skills": the package version; every issue word for word, or none.
7. The MCP server: address and authentication as the dashboard shows them; the challenge token exactly as the portal gave it; whether the address showed it back; whether the domain check passed.
8. The tool scan: every tool found with its three annotations; every issue word for word.
9. "Review details": the test cases, the video address and the release notes as imported, each beside its value above; every difference; whether reviewer credentials were asked for.
10. The listing field by field as the portal shows it, each beside its value above; every difference.
11. Whether "Submit for review" was pressed (only after my "submit"), and the Review status.
12. What you could not verify yourself.
13. Anything not done or not confirmed.
14. Anything left on this Mac other than the file I put there.
