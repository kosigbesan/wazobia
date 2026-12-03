/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the parts that need no account.

   Three capabilities that cost nothing and need no key, which between them mean
   the studio is usable end to end the day it is installed:

     motion    a still becomes a moving shot, with a real camera move
     clone     one person's timbre onto another's words, using WORLD
     edgetts   speech for the languages the local voice does not cover

   The clone is the interesting one. It is a vector quantisation voice
   conversion, not a neural clone, and it is honest about that. What it has that
   a hosted clone does not is tone that survives: the F0 contour comes from the
   source and is never invented, so Yoruba comes out with the right tones on it.
   ------------------------------------------------------------------------- */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

/* The Ohùn virtual environment already has pyworld, soundfile and numpy, and it
   is the only Python on this machine that does. Use it rather than asking for a
   second install of the same heavy wheels. */
const OHUN_PY = path.join(os.homedir(), "yoruba-voice", ".venv", "Scripts", "python.exe");
const OHUN_PY_POSIX = path.join(os.homedir(), "yoruba-voice", ".venv", "bin", "python");

function python() {
  if (process.env.WAZOBIA_PYTHON) return process.env.WAZOBIA_PYTHON;
  if (fs.existsSync(OHUN_PY)) return OHUN_PY;
  if (fs.existsSync(OHUN_PY_POSIX)) return OHUN_PY_POSIX;
  return "python";
}

function run(cmd, args, opts) {
  return new Promise(function (resolve) {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(function () { try { p.kill(); } catch (e) {} }, (opts && opts.timeoutMs) || 900000);
    p.stdout.on("data", function (d) { out += d; });
    p.stderr.on("data", function (d) { err += d; });
    p.on("error", function (e) { clearTimeout(timer); resolve({ ok: false, code: -1, stdout: out, stderr: String(e.message), error: String(e.message) }); });
    p.on("close", function (code) { clearTimeout(timer); resolve({ ok: code === 0, code: code, stdout: out, stderr: err, error: code === 0 ? null : (err.split("\n").filter(Boolean).slice(-3).join(" | ") || "exit " + code) }); });
  });
}

/* ---------------------------------------------------------------- motion */

/* Named camera moves. A shot that only holds is a photograph; these are the
   cheapest way to make a still behave like footage, and they need no GPU and no
   account, which is the whole point.

   Each one is a zoompan expression pair: z for the zoom, x and y for where the
   window sits, spread across the shot using `on`, the output frame number.

   F is replaced with the shot's frame count before the filter is built. It used
   to say `d`, which reads like the duration and is not a variable zoompan has.
   Every move that used it therefore failed to parse, and those shots came out
   with no footage at all: a silent failure that only shows up when you look at
   the film. The count is known when the shot is built, so it is written in. */
const MOVES = {
  push:     { z: "min(1+0.00055*on,1.16)", x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)", note: "slow push in" },
  pull:     { z: "max(1.16-0.00055*on,1.0)", x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)", note: "slow pull out" },
  panRight: { z: "1.18", x: "(iw-iw/zoom)*(on/max(F-1,1))", y: "ih/2-(ih/zoom/2)", note: "pan right" },
  panLeft:  { z: "1.18", x: "(iw-iw/zoom)*(1-on/max(F-1,1))", y: "ih/2-(ih/zoom/2)", note: "pan left" },
  tilt:     { z: "1.18", x: "iw/2-(iw/zoom/2)", y: "(ih-ih/zoom)*(on/max(F-1,1))", note: "tilt down" },
  drift:    { z: "min(1+0.00030*on,1.12)", x: "(iw-iw/zoom)*(on/max(F-1,1))", y: "ih/2-(ih/zoom/2)", note: "drift and push" },
  hold:     { z: "1.02", x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)", note: "hold, barely alive" },
};

function moveNames() { return Object.keys(MOVES); }

/* Choose a move from what the shot says, so nobody has to learn the names. */
function moveFor(text) {
  const t = String(text || "").toLowerCase();
  if (/push|closer|in on|approach/.test(t)) return "push";
  if (/pull|out|away|reveal|wider/.test(t)) return "pull";
  if (/pan right|left to right|drift right/.test(t)) return "panRight";
  if (/pan left|right to left|drift left/.test(t)) return "panLeft";
  if (/tilt|down|up|reveal sky/.test(t)) return "tilt";
  if (/hold|still|no camera|static/.test(t)) return "hold";
  return "drift";
}

async function motion(stillPath, outPath, o) {
  o = o || {};
  if (!fs.existsSync(stillPath)) return { ok: false, error: "no still at " + stillPath };
  const w = Number(o.width) || 1280, h = Number(o.height) || 720;
  const fps = Number(o.fps) || 25;
  const seconds = Math.max(1, Number(o.seconds) || 5);
  const name = MOVES[o.move] ? o.move : moveFor(o.move || o.prompt);
  const m = MOVES[name];
  const frames = Math.max(2, Math.round(seconds * fps));
  /* The move expressions need the frame count, and zoompan will not give it to
     them. Write it in. */
  const at = function (e) { return String(e).replace(/\bF\b/g, String(frames)); };

  /* Scale up first so there is room to move inside the frame without the edges
     showing, then the move, then a light grain so it does not read as a still. */
  const chain = [
    /* Lanczos, because a free still is usually smaller than the film and this is
       where the upscale happens. Worth the extra moment. */
    "scale=" + Math.round(w * 1.3) + ":" + Math.round(h * 1.3) + ":force_original_aspect_ratio=increase:flags=lanczos",
    "crop=" + Math.round(w * 1.3) + ":" + Math.round(h * 1.3),
    "zoompan=z='" + at(m.z) + "':x='" + at(m.x) + "':y='" + at(m.y) + "':d=" + frames + ":s=" + w + "x" + h + ":fps=" + fps,
    "noise=alls=3:allf=t",
    "format=yuv420p",
  ];
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const r = await run("ffmpeg", ["-y", "-v", "error", "-loop", "1", "-i", stillPath,
    "-vf", chain.join(","), "-t", String(seconds), "-r", String(fps), "-an",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", outPath]);
  if (!r.ok) return { ok: false, error: r.error, move: name };
  return { ok: true, path: outPath, move: name, moveNote: m.note, seconds: seconds,
    bytes: fs.statSync(outPath).size };
}

/* ---------------------------------------------------------------- clone */

async function clone(sourceWav, targetWav, outWav, o) {
  o = o || {};
  if (!fs.existsSync(sourceWav)) return { ok: false, error: "no source audio at " + sourceWav };
  if (!fs.existsSync(targetWav)) return { ok: false, error: "no voice sample at " + targetWav };
  const script = path.join(__dirname, "voiceconv.py");
  const report = outWav.replace(/\.wav$/i, "") + ".clone.json";
  const args = [script, "--source", sourceWav, "--target", targetWav, "--out", outWav, "--report", report];
  if (o.pitch != null) args.push("--pitch", String(o.pitch));
  if (o.timbre != null) args.push("--timbre", String(o.timbre));
  fs.mkdirSync(path.dirname(outWav), { recursive: true });
  const r = await run(python(), args, { timeoutMs: 600000 });
  if (!r.ok) return { ok: false, error: r.error, raw: r.stderr.slice(-500) };
  let man = null;
  try { man = JSON.parse(fs.readFileSync(report, "utf8")); } catch (e) { man = null; }
  return {
    ok: fs.existsSync(outWav), path: outWav, report: man,
    improvementPercent: man ? man.improvement_percent : null,
    closerToTarget: man ? man.closer_to_target : null,
    pitchShiftSemitones: man ? man.pitch_shift_semitones : null,
    sourceMedianF0: man ? man.source_median_f0 : null,
    targetMedianF0: man ? man.target_median_f0 : null,
    summary: man
      ? "timbre moved " + man.improvement_percent + "% toward the sample, register shifted " +
        man.pitch_shift_semitones + " semitones to " + man.target_median_f0 + " Hz, tone contour untouched"
      : "converted",
  };
}

/* ---------------------------------------------------------------- edge tts */

/* The languages the local voice does not cover, from a service that needs no key.
   It has no Yoruba, no Hausa and no Igbo, so it is offered for what it actually
   has rather than pretending. */
const EDGE_VOICES = {
  "en-NG": [{ id: "en-NG-EzinneNeural", label: "Ezinne, Nigerian English" },
            { id: "en-NG-AbeoNeural", label: "Abeo, Nigerian English" }],
  "en":    [{ id: "en-GB-SoniaNeural", label: "Sonia, British English" },
            { id: "en-US-AriaNeural", label: "Aria, American English" }],
  "sw":    [{ id: "sw-KE-ZuriNeural", label: "Zuri, Swahili" },
            { id: "sw-KE-RafikiNeural", label: "Rafiki, Swahili" }],
  "am":    [{ id: "am-ET-MekdesNeural", label: "Mekdes, Amharic" },
            { id: "am-ET-AmehaNeural", label: "Ameha, Amharic" }],
};

async function edgeSay(text, voiceId, outPath, o) {
  o = o || {};
  const script = path.join(__dirname, "edge_say.py");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const args = [script, "--text", String(text), "--voice", voiceId || "en-NG-EzinneNeural", "--out", outPath];
  if (o.rate) args.push("--rate", String(o.rate));
  const r = await run(python(), args, { timeoutMs: 180000 });
  if (!r.ok) return { ok: false, error: r.error, raw: r.stderr.slice(-400) };
  return { ok: fs.existsSync(outPath), path: outPath, bytes: fs.existsSync(outPath) ? fs.statSync(outPath).size : 0, voice: voiceId };
}

function available() { return fs.existsSync(python()) || python() !== "python"; }

module.exports = {
  motion: motion, moveNames: moveNames, moveFor: moveFor, MOVES: MOVES,
  clone: clone, edgeSay: edgeSay, EDGE_VOICES: EDGE_VOICES,
  python: python, run: run, available: available,
};
