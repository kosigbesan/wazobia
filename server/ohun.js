/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the Ohùn bridge.

   Ohùn is the Yoruba voice in C:\Users\elled\yoruba-voice. It does something no
   hosted provider does: it recovers the tone marks a writer left out, and then
   it *enforces* the tone on the audio, because the acoustic model renders tone
   weakly on its own. Measured in that repo, tone agreement goes from 28 per cent
   to 94 per cent once the contour is transplanted in.

   So for Yoruba this bridge is used instead of a hosted voice, and for the other
   languages a hosted voice is used instead of this. Cloning transfers who is
   speaking, not which tone they said, so a cloned voice driven by a model that
   does not know Yoruba tone sounds exactly like the person and says the wrong
   word. Identity and intonation are separate layers, and this is the layer that
   owns intonation.

   Two things this bridge has to handle that are not obvious:

     punctuation. The model's vocabulary is 43 characters and has no comma, so a
     comma in the script is a hard error rather than a pause. Text is stripped
     before synthesis and the original, punctuated line is kept for subtitles.

     the environment. torch and pyworld are already installed in that project's
     own venv. This bridge finds it rather than asking anyone to set it up.
   ------------------------------------------------------------------------- */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const L = require("./langs");

const ROOT = process.env.OHUN_ROOT || path.join(os.homedir(), "yoruba-voice");

function run(cmd, args, opts) {
  return new Promise(function (resolve) {
    execFile(cmd, args, Object.assign({ maxBuffer: 32 * 1024 * 1024, windowsHide: true, timeout: 600000 }, opts || {}),
      function (err, stdout, stderr) {
        resolve({ ok: !err, stdout: String(stdout || ""), stderr: String(stderr || ""), error: err });
      });
  });
}

function candidates() {
  return [
    path.join(ROOT, ".venv", "Scripts", "python.exe"),
    path.join(ROOT, ".venv", "bin", "python"),
    "python",
  ];
}

function pythonPath() {
  const list = candidates();
  for (const c of list) {
    if (c === "python" || fs.existsSync(c)) return c;
  }
  return "python";
}

function available() {
  return fs.existsSync(path.join(ROOT, "ohun.py"));
}

/* Run the Ohùn CLI. Text is stripped first: see the note at the top. */
async function cli(args) {
  const py = pythonPath();
  const script = path.join(ROOT, "ohun.py");
  const r = await run(py, [script].concat(args), { cwd: ROOT });
  /* torch prints a deprecation warning on every run. It is noise. */
  const clean = (r.stdout + "\n" + r.stderr)
    .split("\n")
    .filter(function (l) {
      return l && !/FutureWarning|warnings\.warn|Loading weights|torch\.jit|_script\.py/.test(l);
    });
  return { ok: r.ok, lines: clean, raw: r.stdout + "\n" + r.stderr, error: r.error };
}

/* The CLI is a Windows process, so its output arrives with carriage returns.
   Left in, every restored line reaches the film with a stray control character
   in it. */
function tidy(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); }

/* Show the tone marking Ohùn would use, and say where each word's evidence came
   from. This is the honest half: it reports what it knows and what it guessed. */
async function restore(text) {
  const cleaned = L.stripForTts(text);
  const r = await cli(["restore", cleaned]);
  const restored = tidy((r.lines.filter(function (l) { return /^restored/.test(l); })[0] || "").replace(/^restored\s+/, ""));
  const notes = r.lines.filter(function (l) { return /unknown|guess|teach/i.test(l); }).map(tidy);
  return { ok: r.ok, input: cleaned, restored: restored || cleaned, notes: notes, lines: r.lines.map(tidy) };
}

/* Synthesise. Returns the path to a WAV, the tone it aimed for, and the
   manifest Ohùn wrote, which carries the per syllable tones it produced. */
async function say(text, outWav, opts) {
  opts = opts || {};
  if (!available()) return { ok: false, error: "Ohùn is not at " + ROOT };
  const cleaned = L.stripForTts(text);
  if (!cleaned) return { ok: false, error: "nothing left to say after stripping punctuation" };
  const manifest = outWav.replace(/\.wav$/i, "") + ".manifest.json";
  const args = ["lab", cleaned, "-o", outWav, "--manifest", manifest];
  if (opts.span) args.push("--span", String(opts.span));
  if (opts.speed) args.push("--speed", String(opts.speed));
  if (opts.noTransplant) args.push("--no-transplant");
  const r = await cli(args);
  const secondsLine = r.lines.filter(function (l) { return /^wrote/.test(l); })[0] || "";
  const tonesLine = r.lines.filter(function (l) { return /^tones/.test(l); })[0] || "";
  const syllLine = r.lines.filter(function (l) { return /^syllables/.test(l); })[0] || "";
  const fixLine = r.lines.filter(function (l) { return /^tone fix/.test(l); })[0] || "";
  let man = null;
  try { man = JSON.parse(fs.readFileSync(manifest, "utf8")); } catch (e) { man = null; }
  const exists = fs.existsSync(outWav) && fs.statSync(outWav).size > 44;
  return {
    ok: r.ok && exists,
    path: exists ? outWav : null,
    manifestPath: fs.existsSync(manifest) ? manifest : null,
    input: cleaned,
    restored: tidy((r.lines.filter(function (l) { return /^restored/.test(l); })[0] || "").replace(/^restored\s+/, "")) || cleaned,
    tones: tonesLine.replace(/^tones\s+/, ""),
    syllables: syllLine.replace(/^syllables\s+/, ""),
    toneFix: fixLine.replace(/^tone fix\s+/, ""),
    manifest: man,
    /* The manifest is the honest part: how long it is, which tone it aimed for,
       how much of that tone actually came out, and which words it had to guess.
       A line that is 60 per cent guessed should say so on screen. */
    durationSeconds: man && man.duration_seconds != null ? man.duration_seconds : null,
    toneAgreement: man && man.tone_agreement != null ? man.tone_agreement : null,
    toneVerified: man ? !!man.tone_verified : null,
    uncertain: (man && man.words ? man.words : [])
      .filter(function (w) { return w.trustworthy === false; })
      .map(function (w) { return { word: w.input, tier: w.tier, confidence: w.confidence, note: (w.notes || [])[0] || "" }; }),
    warnings: (man && man.warnings) || [],
    lines: r.lines,
    error: r.ok ? (exists ? null : "Ohùn did not write a wav") : (r.lines.slice(-3).join(" ") || "Ohùn failed"),
  };
}

/* One line for a shot row: what came out, and how much of the tone is real. */
function summary(result) {
  if (!result || !result.ok) return "failed: " + ((result && result.error) || "unknown");
  const bits = [];
  if (result.durationSeconds != null) bits.push(result.durationSeconds.toFixed(2) + "s");
  if (result.toneAgreement != null) bits.push("tone " + Math.round(result.toneAgreement * 100) + "%");
  if (result.tones) bits.push(result.tones);
  if (result.uncertain && result.uncertain.length) bits.push(result.uncertain.length + " word(s) guessed");
  return bits.join("  ");
}

/* A one line description of what the voice will be told to do. */
function describe() {
  return {
    id: "ohun",
    label: "Ohùn (local)",
    root: ROOT,
    available: available(),
    python: pythonPath(),
    languages: ["yo"],
    cost: "free, runs on this machine, no key",
    strength: "tone recovery and tone enforcement for Yoruba",
    limit: "Yoruba only. It is a transplanted voice, not a Yoruba actor.",
  };
}

module.exports = { available: available, restore: restore, say: say, summary: summary, describe: describe, ROOT: ROOT, pythonPath: pythonPath, cli: cli };
