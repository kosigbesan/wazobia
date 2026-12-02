/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the language layer.

   This is the part that makes the studio different from chaining five tools
   together, and it is not decoration. Yoruba is tonal: iya with a high tone on
   the first syllable is mother, with a low tone it is suffering. Same
   consonants, same vowels, opposite meaning. Every tool in the chain that
   touches the text can destroy that, and most do.

   Three specific ways it gets destroyed, all of which this file guards against:

     1. Lowercasing. Yoruba tone is carried by combining marks. Some languages
        drop them on case folding, and the diacritic that made the word correct
        disappears silently.

     2. Punctuation. The Yoruba acoustic model has a 43 character vocabulary and
        no comma in it, so a comma in the script is a hard error, not a pause.
        Punctuation has to be stripped before synthesis and kept for subtitles.

     3. Unicode form. The underdot vowel ẹ is a single code point, U+1EB9, but
        ẹ́ has no precomposed form at all and stays as U+1EB9 plus U+0301. So
        the text is a mix of composed and decomposed sequences, and any check
        that assumes one form is wrong for the other.
   ------------------------------------------------------------------------- */

const TONE_HIGH = "\u0301";
const TONE_LOW = "\u0300";
const TONE_MID = "\u0304";
const UNDERDOT = "\u0323";

const TONE_MARKS = [TONE_HIGH, TONE_LOW, TONE_MID, UNDERDOT];

/* The languages this studio speaks, and what is known about each. */
const LANGUAGES = [
  { code: "yo", name: "Yoruba", endonym: "Yorùbá", tonal: true, dotted: true,
    note: "Tone carries meaning. Use the Ohùn voice, which recovers and then enforces tone." },
  { code: "ha", name: "Hausa", endonym: "Hausa", tonal: true, dotted: false,
    note: "Tonal, and written with hooked letters. Fewer marks to lose than Yoruba." },
  { code: "ig", name: "Igbo", endonym: "Igbo", tonal: true, dotted: true,
    note: "Tonal, with dotted vowels. No ElevenLabs model speaks it at all." },
  { code: "pcm", name: "Nigerian Pidgin", endonym: "Naija", tonal: false, dotted: false,
    note: "Not tonal. Written as it sounds." },
  { code: "en", name: "English", endonym: "English", tonal: false, dotted: false,
    note: "The fallback. Every provider does this well." },
];

const LANG_BY_CODE = {};
LANGUAGES.forEach(function (l) { LANG_BY_CODE[l.code] = l; });

function langName(code) {
  const l = LANG_BY_CODE[code];
  return l ? l.name : (code || "unknown");
}

/* Compose where Unicode can, and leave the rest alone. NFC composes ẹ but
   cannot compose ẹ́, which is exactly why both forms coexist. */
function normalize(text) {
  return String(text == null ? "" : text).normalize("NFC");
}

/* A note that cost an afternoon, recorded so nobody repeats it.

   Yoruba writes ọ̀ as the precomposed ọ (U+1ECD) plus a combining grave, and
   that pair is where subtitle rendering goes wrong. Two fixes were tried and
   measured with tests/font_probe.py and tests/font_final.py:

     Decomposing to NFD before burning. This makes it *worse*, not better. With
     Segoe UI the words visibly break apart, because the marks detach and take
     up their own advance. Rejected.

     Changing the font. This is the fix. Segoe UI leaves the tone mark slightly
     to the right of a dotted vowel; Arial, Verdana and Tahoma put it above,
     where it belongs. So the canonical NFC text is what gets burned in, and the
     default subtitle font is one from the tested list. See SUBTITLE_FONTS in
     assemble.js.

   The general lesson: this is a font problem wearing a Unicode costume, and
   reaching for normalization first is the wrong instinct. */

function isLetter(ch) {
  const c = ch.codePointAt(0);
  if (c >= 0x41 && c <= 0x5A) return true;
  if (c >= 0x61 && c <= 0x7A) return true;
  if (c >= 0x00C0 && c <= 0x024F) return true;   /* Latin 1, Extended A and B */
  if (c >= 0x1E00 && c <= 0x1EFF) return true;   /* Latin Extended Additional: ẹ ọ ṣ */
  return false;
}

function isCombining(ch) {
  const c = ch.codePointAt(0);
  return (c >= 0x0300 && c <= 0x036F);
}

/* Strip what the acoustic model cannot say, and nothing else. Letters,
   combining marks, digits and spaces survive. Everything else goes, including
   the comma that would otherwise stop synthesis dead. */
function stripForTts(text) {
  const s = normalize(text);
  let out = "";
  let lastWasSpace = true;
  for (const ch of s) {
    if (isLetter(ch) || isCombining(ch)) { out += ch; lastWasSpace = false; }
    else if (ch >= "0" && ch <= "9") { out += ch; lastWasSpace = false; }
    else if (!lastWasSpace) { out += " "; lastWasSpace = true; }
  }
  return out.trim();
}

/* Count what the writer actually marked. This is the honest measure of how much
   the voice is being told versus how much it will have to guess. */
function toneAudit(text, lang) {
  const s = normalize(text);
  const code = lang || "yo";
  const info = LANG_BY_CODE[code] || { tonal: false };
  const words = s.split(/\s+/).filter(Boolean);
  const result = {
    language: code, tonal: !!info.tonal,
    letters: 0, high: 0, low: 0, mid: 0, dottedVowels: 0,
    words: [], bare: [], marked: 0, toned: false,
  };
  words.forEach(function (raw) {
    const w = raw.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "");
    if (!w) return;
    /* Audit the decomposed form.

       This is the trap that catches every naive Yoruba text tool. NFC composes
       the common accents, so a normal keyboard gives á, à and ì as single code
       points, while ọ̀ and ẹ́ have no precomposed form and stay as a base letter
       plus a combining mark. An audit that looks only for combining marks
       therefore reports "no tone marks at all" on a fully marked line, which is
       the exact opposite of the truth, and it does it silently.

       Decomposing first makes every mark a mark whichever way it arrived, and it
       turns the dotted vowels into countable underdots at the same time. */
    const nfd = w.normalize("NFD");
    let high = 0, low = 0, mid = 0, dots = 0, dotted = 0;
    for (const ch of nfd) {
      if (isLetter(ch)) {
        result.letters++;
        if (ch === "\u1EB9" || ch === "\u1ECD" || ch === "\u1E63") dotted++;
      } else if (ch === TONE_HIGH) high++;
      else if (ch === TONE_LOW) low++;
      else if (ch === TONE_MID) mid++;
      else if (ch === UNDERDOT) dots++;
    }
    result.high += high; result.low += low; result.mid += mid;
    result.dottedVowels += dots;
    const toned = (high + low + mid) > 0;
    if (toned) result.marked++;
    result.words.push({ word: w, toned: toned, high: high, low: low, mid: mid, dotted: dotted });
    /* Which words the voice will have to decide for itself.

       Not simply "every word with no tone mark": Yoruba writes mid tone bare, so
       a correctly marked line is full of them, and flagging those would cry wolf
       on good text. What actually indicates an unmarked line is a word carrying
       no diacritic at all, neither a tone mark nor an underdot. That is the line
       somebody typed on a phone keyboard. */
    const anyDiacritic = (high + low + mid + dots) > 0;
    if (!toned && !anyDiacritic && info.tonal) result.bare.push(w);
  });
  result.toned = (result.high + result.low + result.mid) > 0;
  if (info.tonal) {
    result.verdict = result.bare.length
      ? result.bare.length + " word" + (result.bare.length === 1 ? " carries" : "s carry") +
        " no tone mark, so the voice will guess: " + result.bare.slice(0, 6).join(", ")
      : "Every word that needs a tone mark has one.";
    result.coverage = result.words.length ? Math.round(result.marked / result.words.length * 100) : 0;
  } else {
    result.verdict = "Not a tonal language, so tone marks do not apply.";
    result.coverage = 100;
  }
  return result;
}

/* SubRip, in the order the shots play. Marks are preserved exactly, which is
   the whole point: this is the artefact a video editor mangles. */
function pad3(n) { return n < 10 ? "00" + n : (n < 100 ? "0" + n : "" + n); }
function pad2(n) { return n < 10 ? "0" + n : "" + n; }

/* SubRip is hh:mm:ss,mmm with exactly two digits on the clock and three on the
   milliseconds. libass is lenient about this, which is exactly why it is worth
   testing: a file that plays here is rejected by a stricter tool later. */
function srtTime(sec) {
  if (!(sec >= 0)) sec = 0;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60), ms = Math.round((sec - Math.floor(sec)) * 1000);
  return pad2(h) + ":" + pad2(m) + ":" + pad2(s) + "," + pad3(Math.min(999, ms));
}

function buildSrt(shots) {
  const lines = [];
  let n = 0;
  (shots || []).forEach(function (s) {
    if (!s.subtitle || !s.line || !s.line.text) return;
    if (s.start == null || s.end == null || s.end <= s.start) return;
    n++;
    lines.push(String(n));
    lines.push(srtTime(s.start) + " --> " + srtTime(s.end));
    lines.push(normalize(s.line.text));
    lines.push("");
  });
  return lines.join("\n");
}

/* A filename that survives being carried between tools.

   The diacritics come off here on purpose. This string becomes a filename and
   then part of an ffmpeg command, and it has to survive being copied to another
   machine and another operating system. The tone marks are not lost: they live
   in the WAV and the SRT, which are UTF-8 and tested. A filename is not the
   place to be precious about them. */
function slugify(text) {
  const s = normalize(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 60) || "film";
}

/* drawtext takes its text inside a filter graph, so a colon, a quote, a comma
   or a percent sign in a title breaks the command. Every one of these has bitten
   somebody. */
function escapeDrawtext(text) {
  return String(text == null ? "" : text)
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\u2019")
    .replace(/,/g, "\\,")
    .replace(/%/g, "\\%")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/;/g, "\\;")
    .replace(/\n/g, " ");
}

/* Text for an ASS subtitle, where braces and backslashes are markup. */
function escapeAss(text) {
  return String(text == null ? "" : text).replace(/[\\{}]/g, "");
}

module.exports = {
  LANGUAGES: LANGUAGES, LANG_BY_CODE: LANG_BY_CODE, langName: langName,
  TONE_MARKS: TONE_MARKS, TONE_HIGH: TONE_HIGH, TONE_LOW: TONE_LOW, TONE_MID: TONE_MID, UNDERDOT: UNDERDOT,
  normalize: normalize, isLetter: isLetter, isCombining: isCombining,
  stripForTts: stripForTts, toneAudit: toneAudit, buildSrt: buildSrt, srtTime: srtTime,
  pad2: pad2, pad3: pad3,
  slugify: slugify, escapeDrawtext: escapeDrawtext, escapeAss: escapeAss,
};
