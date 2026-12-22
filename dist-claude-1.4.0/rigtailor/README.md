# RigTailor

RigTailor builds guitar tones on a pedal from plain language. This plugin writes the first step, the **Tone Brief**: ask for a song, a riff, a player or a sound in your own words, and get a short description of the tone plus a **Send to RigTailor** link. Open the link on a phone with the RigTailor app installed, and the app builds the tone on the pedal, ready to be refined by talking.

It is for guitarists who use the RigTailor app with a BOSS GT-1000 family pedal (GT-1000, GT-1000L or GT-1000 Core).

## Use it

Ask for a tone in plain words. Three examples:

1. "Give me the tone of the opening riff of Master of Puppets."
2. "A warm jazz clean tone with a little reverb."
3. "The chorus-heavy intro tone of Come as You Are."

The reply is at most two short sentences about the tone, then one **Send to RigTailor** link. On a phone with the RigTailor app, the link opens the app and the tone lands in the pedal's temporary edit buffer; a saved patch is never overwritten unless you choose to save it. On a phone without the app, the link opens a page on rigtailor.com that offers the Tone Brief to copy, for a phone that has the app.

To use the plugin in a chat on claude.ai or in Cowork, connect the `rigtailor` connector under **Connectors** on the plugin's page. In Claude Code it connects by itself.

## How the link is made

The plugin runs no code of its own. It is one skill, Tone Brief, that writes the brief from your request, and one connector: its single tool, `make_tone_link`, sends the brief to rigtailor.com, which checks it the way the app does and returns the link.

## What it does not do

- It describes a tone in words. It does not play or produce sound, and it does not connect to a pedal.
- It never gives parameter values or routing to set by hand, and it never writes a pedal's user slot. Saving a tone is the player's own step.
- For a song outside RigTailor's tone catalog, the brief is based on published accounts of the recording's gear. When those are thin, it says so instead of guessing.

## Data

To make a link, the plugin sends the Tone Brief (the song, the artist and the tone words you asked for) to rigtailor.com. The server needs no account, keeps nothing, and writes nothing about a brief to its log. The plugin fetches nothing else and reads no other data from the conversation. Your conversation with the AI assistant is covered by that assistant's own privacy policy; RigTailor's privacy policy, which has a section on this plugin, is at https://rigtailor.com/privacy/.

## Troubleshooting

- **No link in the reply.** Ask for the tone directly: "Give me the tone of …".
- **The tool could not be reached.** In a chat on claude.ai or in Cowork, open the plugin's page and check that the `rigtailor` connector shows **Connected**. Then ask again.
- **The link does not open the app.** RigTailor must be installed on that phone: see [Install & setup](https://rigtailor.com/setup/). Or copy the Tone Brief from the link's page and paste it into RigTailor on a phone that has the app.

Questions and problem reports: support@rigtailor.com.
