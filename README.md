# Wa-Zo-Bia

One studio from a line of script to a finished film. Pictures, voice, motion and
the cutting, in one place, in Yoruba, Hausa, Igbo, Nigerian Pidgin or English.

Wa, zo, bia. Come, come, come.

## Run it

```
node server/index.js
```

Then open <http://localhost:8790>. Nothing to install, no build step. ffmpeg needs
to be on your PATH, and Node 18 or newer.

## What works right now, with no key

- **The film engine.** Normalises every cut, lays the voice on it, burns in the
  subtitles, levels it for YouTube, and writes the file.
- **Yoruba voice.** Recovers the tone of a line typed without marks, speaks it
  with the tone enforced, and tells you how much of the tone landed. Free, local,
  nothing uploaded.
- **Placeholders.** Pictures and moving clips made with ffmpeg, so a whole film can
  be built, watched and cut tonight before you sign up for anything.

## What needs one key

Pictures and motion, from fal.ai or Replicate. One account covers both.

```
FAL_KEY=xxxx node server/index.js
```

or keep them in `~/.wazobia/keys.json`:

```json
{ "FAL_KEY": "xxxx" }
```

For the other four languages, add a voice service: PlotWeaver, Orinode or Spitch.
The studio names which one speaks each language, and it will not offer you a voice
that cannot speak it.

## The two things worth knowing

**Yoruba tone is not decoration, it is meaning.** A comma stops the local voice
dead, so punctuation is stripped before synthesis and kept in the subtitles. Tone
marks are never stripped anywhere, in either their composed or decomposed form.

**Subtitle font matters.** Segoe UI draws a Yoruba tone mark to the right of a
dotted vowel. Arial, Verdana and Tahoma draw it above, where it belongs. The
studio defaults to Arial and will not let you pick a font that gets it wrong.

## Tests

```
node tests/unit.test.js        # the language layer, the prices, the contracts
node tests/assemble.test.js    # the film engine, against real ffmpeg output
node tests/e2e_studio.js       # the whole studio, no key used
```

The end to end suite needs the server running. All three are green: 197 tests.

## More

`BRIEFING.md` has the reasoning, the measurements, the costs, and the limits
stated plainly, including the things that are known not to be perfect yet.
