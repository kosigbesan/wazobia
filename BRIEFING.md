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

## The short version

**You can make a film tonight with no account, no key and no card.** Pictures,
motion, Yoruba voice, a voice clone, and the cut. All of it runs here or on a
free service.

**A key buys speed and volume, not permission to begin.** One aggregator key
(fal.ai or Replicate) adds full resolution pictures and real generative motion.

---

## What works right now, with nothing

| Step | What does it | What it costs |
|---|---|---|
| Pictures | Pollinations, no key | free, one image every 45 seconds |
| Motion | local camera moves, seven of them, no GPU | free, unlimited |
| Yoruba voice | **Ohùn on this machine**, tone recovered and enforced | free, unlimited |
| Voice clone | **local WORLD conversion**, timbre and register from a sample | free, unlimited |
| Other voices | Edge voices: Nigerian English, Swahili, Amharic | free, unlimited |
| The cutting | the film engine here: ffmpeg, subtitles, loudness | free, unlimited |

The 45 second wait is the only real cost of free, and the studio paces itself
around it and shows you the countdown.

## What a key adds

| Step | Provider | What changes |
|---|---|---|
| Pictures | fal.ai or Replicate | full resolution, no wait, better models |
| Motion | the same key | generative video: Wan, Kling, MiniMax, LTX |

One key covers both. `FAL_KEY=xxxx node server/index.js`, or put it in
`~/.wazobia/keys.json`.

---

## The voice clone, which is the interesting part

**Cloning transfers who is speaking, not which tone they said.** Identity and
intonation are separate layers of speech. That is why a hosted clone reads Yoruba
with the wrong tones: it learned the timbre and not the tone system.

So this does it the other way round:

```
source  =  Ohùn speaking Yoruba, tone correct, wrong voice
target  =  five seconds of the person you want, off your own machine
output  =  that person speaking that line, tone contour untouched
```

Both sides are analysed into pitch, spectral envelope and aperiodicity. The
**F0 contour is taken from the source and never invented**, only shifted once into
the target's register. The **spectral envelope is replaced frame by frame** with
the closest match from the target's own repertoire. Then it is synthesised.

Measured, not asserted. On a line of Yoruba cloned onto a voice from this
machine:

```
source median F0   112.5 Hz        (Ohùn)
target median F0   237.1 Hz        (the sample)
register moved     +12.9 semitones
timbre distance    1.6428 -> 1.0042
closer to target   true, 38.9% better
```

It is a vector quantisation voice conversion, not a neural clone, and it does not
pretend to be one. It takes a few seconds on a CPU. What it has that a hosted
clone does not is tone that survives, because nothing in the pipeline touches the
F0 contour except one register shift.

It reads whatever the machine has: WAV, m4a, mp3, anything ffmpeg can open.

---

## The language layer

Three findings, all measured rather than assumed.

### A comma stops the voice dead

Ohùn's acoustic model has a 43 token vocabulary and no comma. Hand it
`Ẹ kú àárọ̀, ẹ káàbọ̀` and it refuses the whole line, not the character. So
punctuation is stripped before synthesis and kept in the subtitles, where it
belongs. Letters, combining marks and digits survive untouched.

### The Unicode trap, twice

Yoruba text mixes composed and decomposed sequences. NFC composes `á` into one
code point, but `ọ̀` and `ẹ́` have no precomposed form at all, so they stay as a
base letter plus a combining mark. Any tool that assumes one form is wrong for the
other, and wrong silently.

It bit the tone audit first: it counted combining marks, so a fully marked line
typed on a normal keyboard reported **no tone marks at all**, the exact opposite
of the truth. The fix is to audit the decomposed form. Then it bit the test
suite, which had the same flaw. That is the useful part: this is the default
behaviour of the language, not an exotic edge case, and it catches you again on
the way out.

### The tone mark renders in the wrong place, and it is the font

Burned in with libass, `ọ̀` first came out as `ọ` with the grave floating to its
right. Decomposing to NFD made it **worse**: with Segoe UI the words broke apart.
Changing the font fixed it. Measured at the size a subtitle actually uses, Segoe
UI leaves the mark to the right of a dotted vowel, while Arial, Verdana and Tahoma
put it above. The default is Arial, the tested list is in `assemble.js`, and the
canonical NFC text is what gets burned in.

The lesson, which cost an afternoon: this was a font problem wearing a Unicode
costume, and reaching for normalization first was the wrong instinct.

---

## Why it is built this way

The machine decided the architecture. This laptop has Intel Iris Xe graphics with
1GB of shared memory, 16GB of RAM, no CUDA and no torch. Local video diffusion is
out of the question and local image diffusion would be minutes per frame. So
Wa-Zo-Bia orchestrates rather than hosts: it holds the keys, drives the
generators, and does the part that needs no GPU at all, which is the cutting, the
language work and the voice conversion.

That is the right split anyway, because the cutting and the language work are
exactly what chaining five tools loses.

---

## What it costs when you do pay

Video is billed by the second. Checked 2026-11-26, with a source on every line in
`server/cost.js`.

| Model | Per second | A 5 minute film of 30 cuts |
|---|---|---|
| Wan 2.2 i2v Flash, 480p | $0.015 | $4.50 |
| **Wan 2.6 i2v Flash, 720p** | **$0.025** | **$7.50** |
| Kling 2.6, 720p | $0.042 | $12.60 |
| Kling 3.0, 720p with sound | $0.126 | $37.80 |
| Seedance 2.5, 1080p | $0.68 | $204.00 |

A price nobody knows is listed as unknown rather than counted as free, and a model
nobody has chosen is priced at the standard default and labelled as assumed.

---

## Tests

| Suite | What it proves |
|---|---|
| `tests/unit.test.js` | the language layer, the cost meter, the generator contracts |
| `tests/assemble.test.js` | the film engine, against real ffmpeg output and real Ohùn audio |
| `tests/e2e_studio.js` | the whole studio through its own HTTP API |
| `tests/e2e_free.js` | the whole studio again with no key anywhere |

The free suite paces itself around the 45 second picture window, so it takes a
few minutes. That is the real cost of free and the test pays it rather than
pretending it is not there.

Real bugs these found, all of which would have shipped:

- **A clone that asked for 83 GB.** Matching against every voiced frame of a nine
  minute recording. Fixed with a capped codebook and a memory-flat loop.
- **Six of seven camera moves silently produced no footage**, because the
  expressions used a `d` variable that zoompan does not have. Only the push
  worked, and the rest were blank until the film was looked at.
- **soundfile cannot read m4a**, and a producer's voice sample is at least as
  likely to be a phone recording as a WAV. Everything goes through ffmpeg now.
- **The assembly refused to run when a cut had no footage.** It now fills the gap
  with a labelled card and names the shots in the report, because a film with a
  visible gap is more useful than an error.
- A missing bracket in the filtergraph that made every assembly fail.
- SRT timestamps written as `000:000:003,000`. libass is lenient about this, which
  is exactly why it is worth testing: a stricter tool rejects it later.
- A chip balancing loop stepping the running sum by four instead of two, skipping
  zero and collapsing the whole watermark pattern to a constant.
- Carriage returns from the Windows Ohùn process ending up inside restored lines.
- The tone audit missing every precomposed accent.
- The footage tile and the cost per minute tile disagreeing about the film's
  length.

---

## Known limits, stated rather than hidden

- **The free pictures are about 1024 pixels on the long side.** That is the
  free tier's ceiling, and the shot is upscaled to the film with Lanczos. A key
  removes the ceiling. The studio does not pretend otherwise.
- **Loudness lands within about two units of the target, not on it.** On a sparse
  film of speech and silence the engine came out at -12.3 against a -14 target.
  The measured value is reported on the finished file, not the one that was asked
  for.
- **The clone is a conversion, not a neural clone.** It carries the sample's
  timbre and register convincingly; it will not be mistaken for a studio
  recording of that person.
- **Edge voices have no Yoruba, Hausa or Igbo.** That is why Ohùn exists. Pidgin
  is read in a Nigerian English voice and the studio says so.
- **The hosted provider calls are unverified.** Built from published request
  shapes, parsing unit tested against recorded responses, no live call made
  because that needs a key.

---

## Files

| File | What it is |
|---|---|
| `index.html` | the studio. One file, no build step, no CDN |
| `server/index.js` | the sidecar: holds the keys, generates, assembles |
| `server/local.js` | the free paths: camera moves, the clone, the free voices |
| `server/voiceconv.py` | the voice conversion, WORLD, runs on the CPU |
| `server/edge_say.py` | the free voices |
| `server/langs.js` | the language layer and the tone audit |
| `server/cost.js` | the price table and the estimator |
| `server/providers.js` | the generator contracts |
| `server/ohun.js` | the bridge to the local Yoruba voice |
| `server/assemble.js` | the film engine |
| `tests/` | the four suites, plus the probes that settled the rendering |

## If you want a key

fal.ai or Replicate, one account, covers pictures and motion. Everything else
already works without one.
