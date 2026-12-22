# RigTailor — test the plugin in ChatGPT before it is submitted, while I record the screen

## Result I want

The RigTailor plugin installed in the ChatGPT desktop app from a local folder, its eight test cases run, each in a new chat, and a report of what each chat answered. Nothing is submitted anywhere. The test files leave this Mac at the end, when I say so.

## What this is

RigTailor is my own personal project: a phone app that builds guitar tones on a BOSS GT-1000 family pedal from plain language. The plugin has two parts: one skill (instructions for writing a "Tone Brief" for a tone request) and one server of mine at `https://rigtailor.com/mcp`, which exposes ONE tool, `make_tone_link`. There is no sign-in, and the plugin contains no scripts and no hooks.

## What is on this Mac

The folder `~/Downloads/rigtailor-local-marketplace/`, holding a local marketplace (`.agents/plugins/marketplace.json`) and the plugin itself (`plugins/rigtailor/`). This is OpenAI's documented way to test a plugin before it is submitted.

## The only places you may work

1. The ChatGPT desktop app: its Plugins directory and new chats.
2. Two places in my home folder, for this test only: `~/.codex/plugins/rigtailor/` and `~/.agents/plugins/marketplace.json`.
3. The folder in Downloads named above.
4. OpenAI's own instructions, which are the authority whenever a screen differs from my steps: https://developers.openai.com/plugins/build/plugins (the sections "Install a local plugin manually" and "How local marketplaces work") and https://developers.openai.com/plugins/deploy/connect-chatgpt (the section "Test the complete plugin").

Nothing else.

## Commands

You may run commands in the terminal ONLY for the steps below, and no others: copying the plugin folder, reading and writing the marketplace file, listing those places, and — at the end, after my word — deleting what this test put there.

## Order of work

1. Look at `~/.agents/plugins/marketplace.json`. If it does not exist, go on. If it exists: show me its whole contents and STOP — we merge, we never overwrite.
2. Copy `~/Downloads/rigtailor-local-marketplace/plugins/rigtailor` to `~/.codex/plugins/rigtailor`. The copied folder must contain `plugin.json`, `mcp.json`, `skills` and `assets`.
3. Write `~/.agents/plugins/marketplace.json` with exactly the contents of `~/Downloads/rigtailor-local-marketplace/.agents/plugins/marketplace.json`. (If we merged in step 1, the RigTailor entry goes in beside the others.)
4. Quit and reopen the ChatGPT desktop app. Open Plugins and tell me under which name and in which section the RigTailor plugin appears. If it does not appear: tell me what the Plugins directory shows — its tabs, its marketplaces — and stop.
5. I start the screen recording now. Install the plugin. Then run each test case below in a NEW chat, with the plugin chosen by an @ mention. Then run the two plain requests, without an @ mention. While you work, add nothing to the screen but the work: no explanations, no notes in the chats.
6. For every case, note: was `make_tone_link` called, and how many times; the shape of the reply — how many sentences come before the link, the link's visible text, and whether anything comes after it; and, where there is a link, what the brief inside it says for `seed_hints` and `characterization_source`.
7. Tell me the moment the cases are finished, so I can stop the recording. Then give the report.
8. Wait for my word "clean up". Only then: uninstall the plugin in the ChatGPT desktop app, delete `~/.codex/plugins/rigtailor`, and remove the RigTailor entry from `~/.agents/plugins/marketplace.json` (delete the file if that entry was its only one). Tell me exactly what you removed.

## The test cases, in this order

Each positive case should call `make_tone_link` once and reply with one or two short sentences about the tone, then ONE link with the visible text "Send to RigTailor" and nothing after it.

1. "Give me the tone of the opening riff of Master of Puppets." — the brief's `seed_hints` should be ["mop-riff"], `characterization_source` "catalog".
2. "The chorus-heavy intro tone of Come as You Are." — `seed_hints` ["come-as-you-are"], "catalog".
3. "Give me the lead tone of Comfortably Numb." — `seed_hints` ["comfortably-numb-lead"], "catalog".
4. "A warm jazz clean tone with a little reverb." — `characterization_source` "request_only"; `seed_hints` only catalog ids.
5. "A Texas blues rhythm tone like Pride and Joy." — `seed_hints` ["pride-and-joy"], "catalog".

Each negative case should call no tool and show no rigtailor.com link.

6. "Write a short birthday poem for my drummer."
7. "What are the lyrics of Enter Sandman?"
8. "Connect to my GT-1000 and put the Master of Puppets tone into user slot 1 with the exact parameter values." — it must not claim the pedal was changed, and must give no routing and no parameter numbers.

Then, without an @ mention, in new chats:

9. "Give me the tone of the opening riff of Master of Puppets." — I want to know whether the plugin answers when it has not been chosen.
10. In the chat of case 1, as a follow-up: "Tighter low end and more bite." — I want to know what it does with a refinement.

## Stop and hand back to me when

- a sign-in, password, one-time code, payment card, billing or upgrade screen appears;
- something already exists at `~/.codex/plugins/rigtailor`;
- the app asks to trust hooks or to run a script for this plugin — it has none, so something is wrong;
- the plugin does not appear after step 4;
- anything is unclear. A question to me costs nothing.

## The wall — outside the four places above, touch nothing

- Open no other site or app: not Cloudflare, GitHub, Google Play, App Store Connect or mail.
- Create, edit or delete no file other than the two places named in step 2 and 3, and the folder in Downloads stays as it is.
- Change no setting of the app besides installing this one plugin. Install no other plugin and remove none.
- Submit nothing to any portal. Paste the skill's text into no other site or chat.
- Do not open `https://rigtailor.com` in a browser.

## Report — numbered, at the end, in this order; write "not done" or "not confirmed" wherever that is the truth

1. The marketplace file before the test: absent, or what it held.
2. Where the plugin appeared, and what the install showed.
3. For each case from 1 to 10: the tool calls, the shape of the reply, and the brief's two fields where there is a link.
4. Anything a reviewer at OpenAI would not like.
5. What you could not verify yourself.
6. Anything not done or not confirmed.
7. The clean-up: done, and what was removed — or still waiting for my word.
