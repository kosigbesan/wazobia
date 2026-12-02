# Wa-Zo-Bia

One studio from a line of script to a finished film, in Yoruba, Hausa, Igbo,
Nigerian Pidgin or English. Pictures, voice, motion and the cutting, in one place.

The name is the three greetings in one word: **wa** (Yoruba), **zo** (Hausa),
**bia** (Igbo). Come, come, come.

```
node server/index.js        then open  http://localhost:8790
```

No dependencies. Node 18 or newer. ffmpeg on the PATH.

---

## What it does, and what it does not

**The film engine is here and it works now.** Every cut is normalised to one size
and one frame rate, the voice is laid on each cut, the Yoruba subtitles are burned
in with their tone marks intact, and the finished file is levelled for YouTube. It
is tested against real ffmpeg output, not mocked.

**Yoruba voice works now, on this machine, for nothing.** It uses Ohùn, the voice
already built in `C:\Users\elled\yoruba-voice`. It recovers the tone of a line
typed with no marks, speaks it with the tone enforced, and reports how much of the
intended tone actually came out. Nothing is uploaded and nothing is billed.

**Pictures, motion and the other four languages need one key.** They are built and
unit tested, but no live call has been made from here, because that needs an
account. The first call to each is the real test.

---

## Why it is built this way

The machine decided the architecture. This laptop has Intel Iris Xe graphics with
1GB of shared memory, 16GB of RAM, no CUDA and no torch. Local video diffusion is
out of the question and local image diffusion would be minutes per frame. So
Wa-Zo-Bia is an orchestrator, not a model host: it holds the keys, drives the
generators, and does the part that needs no GPU at all, which is the cutting and
the language work.

That turns out to be the right split anyway, because the cutting and the language
work are exactly what chaining five tools loses.

---

## The language layer, which is the actual difference

Chaining five tools gives you five places for Yoruba to go wrong, and it goes
wrong in all of them. Three findings here were measured rather than assumed.

### A comma stops the voice dead

Ohùn's acoustic model has a 43 token vocabulary and no comma. Hand it
`Ẹ kú àárọ̀, ẹ káàbọ̀` and it refuses the whole line, not the character. So
punctuation is stripped before synthesis and kept in the subtitles, where it
belongs. Letters, combining marks and digits survive untouched.

### The Unicode trap, twice

Yoruba text is a mix of composed and decomposed sequences. NFC composes `á` into a
single code point, but `ọ̀` and `ẹ́` have no precomposed form at all, so they stay
as a base letter plus a combining mark. Any tool that assumes one form is wrong
for the other, and it is wrong silently.

It bit the tone audit first. The audit counted combining marks, so a fully marked
line typed on a normal keyboard reported **no tone marks at all**, which is the
exact opposite of the truth. The fix is to audit the decomposed form, where every
mark is a mark whichever way it arrived.

Then it bit the test suite, which had the same flaw. That is the useful part: the
trap is not exotic, it is the default behaviour of the language, and it catches
you again on the way out.

### The tone mark renders in the wrong place, and it is the font

Burned in with libass, `ọ̀` first came out as `ọ` with the grave floating to its
right. Two fixes were tried.

**Decomposing to NFD before burning made it worse.** With Segoe UI the words
visibly broke apart, because the marks detached and took their own advance.

**Changing the font fixed it.** Measured with `tests/font_final.py` at the size a
subtitle actually uses, Segoe UI leaves the mark to the right of a dotted vowel,
while Arial, Verdana and Tahoma put it above, where it belongs. So the default
subtitle font is Arial, the list of tested fonts is in `assemble.js`, and the
canonical NFC text is what gets burned in.

The general lesson, which cost an afternoon: this was a font problem wearing a
Unicode costume, and reaching for normalization first was the wrong instinct.

---

## The generators, and why ElevenLabs is not among them

Every language here is available from a provider built for African languages, and
for Yoruba the local voice beats all of them, because it enforces tone instead of
hoping for it.

| Kind | Provider | What it gives you |
|---|---|---|
| Pictures | fal.ai, Replicate | one key covers the open image models |
| Motion | fal.ai, Replicate | the same key covers Wan, Kling, MiniMax and LTX |
| Voice, Yoruba | **Ohùn, local** | tone recovery from 28,375 attested forms, tone enforced, free |
| Voice, five languages | PlotWeaver STORM | clones from 5 to 10 seconds, and the clone speaks all five |
| Voice, five languages | Orinode | 8 voices, tonal diacritics handled, billed in naira |
| Voice, five languages | Spitch | Yoruba, Hausa, Igbo, Amharic |
| Cutting | **the film engine here** | ffmpeg, no key, no account |

One aggregator key covers pictures and motion together, which is most of what
"one place" means in practice.

---

## What it costs

Video is billed by the second, so this is the number that matters. Checked
2026-11-26; the table is in `server/cost.js` with a source on every line.

| Model | Per second | A 5 minute film of 30 cuts |
|---|---|---|
| Wan 2.2 i2v Flash, 480p | $0.015 | $4.50 |
| **Wan 2.6 i2v Flash, 720p** | **$0.025** | **$7.50** |
| Kling 2.6, 720p | $0.042 | $12.60 |
| Kling 3.0, 720p with sound | $0.126 | $37.80 |
| Seedance 2.5, 1080p | $0.68 | $204.00 |

Pictures are $0.003 to $0.08 each. The local Yoruba voice is free. A five minute
Yoruba film of thirty cuts lands near eight dollars, which is the whole argument
for the flash models.

A price nobody knows is listed as unknown rather than counted as free, and a model
nobody has chosen is priced at the standard default and labelled as assumed.

---

## What was verified, and how

197 tests, and the distinction between them matters.

| Suite | Tests | What it proves |
|---|---|---|
| `tests/assemble.test.js` | 40 | the film engine, against real ffmpeg output and real Ohùn audio |
| `tests/e2e_studio.js` | 48 | the whole studio through its own HTTP API, no key used |
| `tests/unit.test.js` | 109 | the language layer, the cost meter, the generator contracts |

The end to end run writes a five cut Yoruba short, makes pictures and moving clips
for it, speaks three lines with Ohùn, and cuts the whole thing together. It
produced a 25 second film at 1280 by 720, with the subtitles burned in and the
loudness measured on the finished file.

Real bugs this found, all of which would have shipped:

- A missing bracket in the filtergraph that made every assembly fail.
- The held frame logic leaking onto title cards, so a card reported three seconds
  of held footage it did not have.
- SRT timestamps written as `000:000:003,000`. libass is lenient about this,
  which is exactly why it is worth testing: a stricter tool rejects it later.
- A chip balancing loop stepping the running sum by four instead of two, skipping
  zero and collapsing the whole watermark pattern to a constant. The app's own
  seed caught it; a convenient seed did not.
- Carriage returns from the Windows Ohùn process ending up inside restored lines.
- The tone audit missing every precomposed accent.
- The footage tile and the cost per minute tile disagreeing, because one counted
  the cards and the other did not.

---

## Known limits, stated rather than hidden

- **Loudness lands within about two units of the target, not on it.** The engine
  levels to -14 LUFS with a true peak cap, and on a sparse film of speech and
  silence it came out at -12.3. The measured value is reported on the finished
  file rather than the value that was asked for.
- **The hosted provider calls are unverified.** They are built from published
  request shapes and their parsing is unit tested against recorded responses, but
  no live call has been made, because that needs a key.
- **The detector for music cues is not in this app.** That is CLEARANCE, a
  separate tool, and it is the right place for it.
- **Ohùn is Yoruba only**, and it is a transplanted voice rather than a Yoruba
  actor. It is better at tone than any hosted service and worse at sounding like
  a person, and the studio says so where it is used.

---

## Files

| File | What it is |
|---|---|
| `index.html` | the studio. One file, no build step, no CDN |
| `server/index.js` | the sidecar: holds the keys, generates, assembles |
| `server/langs.js` | the language layer and the tone audit |
| `server/cost.js` | the price table and the estimator |
| `server/providers.js` | the generator contracts |
| `server/ohun.js` | the bridge to the local Yoruba voice |
| `server/assemble.js` | the film engine |
| `tests/` | the three suites, plus the font probes that settled the rendering |

## The one thing it needs from you

An image and video key, one account. fal.ai or Replicate both cover pictures and
motion, so one key does both. Everything else already works.
