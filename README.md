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

## You need no account for any of this

- **Pictures.** Free, no key. One image every 45 seconds, about 1024 pixels wide,
  and the studio paces itself around the wait and shows you the countdown.
- **Motion.** Seven real camera moves, applied to a still, no GPU, unlimited.
- **Yoruba voice.** Ohùn on this machine. Recovers the tone of a line typed
  without marks, speaks it with the tone enforced, and tells you how much of the
  tone landed.
- **A voice clone.** Put any voice on this machine onto those words. Free,
  local, a few seconds. It reads WAV, m4a, mp3, whatever ffmpeg can open.
- **Other voices.** Nigerian English, Swahili and Amharic, free.
- **The cutting.** Every cut normalised, the voice laid on it, the subtitles
  burned in with their tone marks intact, the finished file levelled for YouTube.

Press **Make every picture**, leave it running, come back to a storyboard.

## A key buys speed and volume, not permission to start

One key from fal.ai or Replicate adds full resolution pictures and real generative
motion, and covers both.

```
FAL_KEY=xxxx node server/index.js
```

or keep it in `~/.wazobia/keys.json`:

```json
{ "FAL_KEY": "xxxx" }
```

## The two things worth knowing

**Yoruba tone is meaning, not decoration.** A comma stops the local voice dead, so
punctuation is stripped before synthesis and kept in the subtitles. Tone marks are
never stripped anywhere, in either their composed or their decomposed form.

**Cloning moves who is speaking, not what tone they said.** The clone takes the
timbre and the register from your sample and leaves the F0 contour alone, so the
Yoruba stays correct. That is the opposite of how a hosted clone works, and it is
why this one gets the tones right.

## Tests

```
node tests/unit.test.js        # the language layer, the prices, the contracts
node tests/assemble.test.js    # the film engine, against real ffmpeg output
node tests/e2e_studio.js       # the whole studio, through its own API
node tests/e2e_free.js         # the whole studio again, with no key anywhere
```

The last two need the server running. The free one paces itself around the 45
second picture window, so it takes a few minutes.

## More

`BRIEFING.md` has the reasoning, the measurements, the costs, and the limits
stated plainly, including the things that are known not to be perfect yet.
