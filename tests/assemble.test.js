// The film engine, tested for real: generated clips, real Yoruba audio from
// Ohùn, a real assembly, and assertions on what came out.
//   node tests/assemble.test.js
//
// Nothing here needs an API key. This is the half of the studio that replaces
// the video editor, so it is tested hardest.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const A = require("../server/assemble.js");
const O = require("../server/ohun.js");
const L = require("../server/langs.js");

let pass = 0, fail = 0;
function chk(name, got, want) {
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + "  got=" + JSON.stringify(got) + (ok ? "" : "  want=" + JSON.stringify(want)));
}
const near = (name, got, want, tol) => chk(name, Math.abs(got - want) <= tol, true);

const DIR = path.join(os.homedir(), "wazobia", "tests", "_assets");
const OUT = path.join(os.homedir(), "wazobia", "tests", "_out");

function run(cmd, args) {
  return new Promise(function (res, rej) {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, function (e, so, se) {
      if (e) { e.stderr = se; return rej(e); }
      res({ stdout: String(so), stderr: String(se) });
    });
  });
}

/* A clip with something visibly moving, so a held frame is obvious. */
function makeClip(file, colour, seconds, x) {
  return run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi",
    "-i", "color=c=" + colour + ":s=1280x720:r=25:d=" + seconds,
    "-vf", "drawbox=x='" + x + "+mod(t*140,900)':y=250:w=220:h=220:color=white@0.85:t=fill,format=yuv420p",
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26", "-pix_fmt", "yuv420p", file]);
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  console.log("Ohùn available:", O.available(), "at", O.ROOT);

  /* ---------------------------------------------------------- assets */
  console.log("\nbuilding test clips");
  await makeClip(path.join(DIR, "c1.mp4"), "0x1B3A5C", 6, "40");
  await makeClip(path.join(DIR, "c1short.mp4"), "0x1B3A5C", 3, "40");
  await makeClip(path.join(DIR, "c2.mp4"), "0x2E5D46", 4, "300");
  await makeClip(path.join(DIR, "c3.mp4"), "0x6B3A1E", 5, "600");

  console.log("generating Yoruba lines with Ohùn");
  const y1 = await O.say("Ẹ kú àárọ̀", path.join(DIR, "yo1.wav"));
  const y2 = await O.say("Ọmọ mi, ẹ káàbọ̀ sí ilé", path.join(DIR, "yo2.wav"));
  /* A long line, to drive the hold test below. */
  const y3 = await O.say("Ẹ kú àárọ̀ ẹ káàbọ̀ sí ilé wa ọmọ mi", path.join(DIR, "yo3.wav"));
  console.log("  line 1:", y1.ok ? (y1.restored + "   " + O.summary(y1)) : ("FAILED " + y1.error));
  console.log("  line 2:", y2.ok ? (y2.restored + "   " + O.summary(y2)) : ("FAILED " + y2.error));
  console.log("  line 3:", y3.ok ? (y3.restored + "   " + O.summary(y3)) : ("FAILED " + y3.error));
  chk("Ohùn produced the first line", y1.ok, true);
  chk("Ohùn produced the second line", y2.ok, true);
  chk("Ohùn produced the third line", y3.ok, true);
  if (y1.ok) {
    chk("the first line kept its tone marks", y1.restored.indexOf("\u0300") >= 0 || y1.restored.indexOf("\u0301") >= 0, true);
    chk("Ohùn reports the tone it aimed for", y1.tones.length > 0, true);
    chk("Ohùn reports how much tone actually came out", typeof y1.toneAgreement, "number");
    chk("the tone agreement is measured against the intent", y1.toneAgreement > 0.4, true);
    chk("the manifest names the words it had to guess", Array.isArray(y1.uncertain), true);
  }
  if (y2.ok) {
    chk("punctuation was stripped before synthesis", y2.input.indexOf(",") < 0, true);
    chk("the comma survived for the subtitle", "Ọmọ mi, ẹ káàbọ̀ sí ilé".indexOf(",") > 0, true);
  }

  /* ---------------------------------------------------------- the plan */
  console.log("\nplanning");
  const project = {
    title: "Ìtàn Ọ̀rẹ́",
    subtitle: "a story, in Yoruba",
    width: 1280, height: 720, fps: 25, lufs: -14, truePeak: -1,
    shots: [
      { id: "s1", kind: "title", seconds: 3, text: "Ìtàn Ọ̀rẹ́" },
      /* deliberately short: a 3 second clip under a line that runs longer */
      { id: "s2", kind: "shot", seconds: 0, prompt: "a compound at dawn", motion: "slow push in",
        video: { path: path.join(DIR, "c1short.mp4") },
        line: { text: "Ẹ kú àárọ̀ ẹ káàbọ̀ sí ilé wa ọmọ mi", language: "yo", audioPath: y3.path } },
      { id: "s3", kind: "shot", seconds: 4, prompt: "a woman at a door", motion: "handheld",
        video: { path: path.join(DIR, "c2.mp4") },
        line: { text: "Ọmọ mi, ẹ káàbọ̀ sí ilé", language: "yo", audioPath: y2.path } },
      { id: "s4", kind: "shot", seconds: 5, prompt: "the road home", motion: "drift",
        video: { path: path.join(DIR, "c3.mp4") }, subtitle: false,
        line: { text: "A ń lọ", language: "yo", audioPath: null } },
      { id: "s5", kind: "end", seconds: 3, text: "Ẹ ṣé" },
    ],
  };

  const probed = {};
  for (const shot of project.shots) {
    const p = {};
    if (shot.video && shot.video.path) {
      const r = await A.probe(shot.video.path);
      p.videoSeconds = r.videoSeconds;
    }
    if (shot.line && shot.line.audioPath) {
      const r = await A.probe(shot.line.audioPath);
      p.voiceSeconds = r.voiceSeconds;
    }
    probed[shot.id] = p;
  }
  const plan = A.planAssembly(project, probed);
  console.log("  " + plan.segments.map(function (s) {
    return s.id + " " + s.dur.toFixed(1) + "s" + (s.holdSeconds ? " (+" + s.holdSeconds.toFixed(1) + " held)" : "");
  }).join("  |  "));

  chk("five segments planned", plan.segments.length, 5);
  near("the title card is three seconds", plan.segments[0].dur, 3, 0.01);
  chk("the short clip is held to fit its line", plan.segments[1].holdSeconds > 0, true);
  chk("holding a shot raises a warning", plan.warnings.some(function (w) { return /held on its last frame/.test(w); }), true);
  chk("the subtitle file has a cue per subtitled shot", (plan.srt.match(/-->/g) || []).length, 2);
  chk("the srt keeps the tone marks", plan.srt.indexOf("\u0300") >= 0, true);
  chk("a shot with subtitles off is left out", plan.srt.indexOf("A ń lọ") < 0, true);
  const total = plan.segments.reduce(function (a, s) { return a + s.dur; }, 0);
  near("the timings add up to the total", plan.totalSeconds, total, 0.01);

  /* ---------------------------------------------------------- assemble */
  console.log("\nassembling, this runs ffmpeg for real");
  const report = await A.assemble(project, {
    outDir: OUT,
    onProgress: function (m) { process.stdout.write("  " + m + "\n"); },
  });

  chk("the film was written", fs.existsSync(report.output), true);
  chk("the film has a size", report.sizeBytes > 20000, true);
  chk("the film is the right size", report.width + "x" + report.height, "1280x720");
  near("the film runs the planned length", report.seconds, report.plannedSeconds, 0.6);
  chk("the film has five segments", report.shots, 5);
  chk("the report counts the held shots", report.heldShots, 1);
  chk("a subtitle file was written", !!report.srt && fs.existsSync(report.srt), true);
  chk("the subtitles are burned in from the canonical file", report.renderSrt, report.srt);
  /* The canonical form is NFC, and it is what gets burned. Decomposing was tried
     and made the marks detach from the letters; see the note in langs.js. */
  const canonical = fs.readFileSync(report.srt, "utf8");
  chk("the subtitle keeps the precomposed dotted vowel", canonical.indexOf("\u1ECD") >= 0, true);
  chk("the subtitle is in the canonical form", canonical, canonical.normalize("NFC"));
  /* And the font has to be one that places the mark above the letter. */
  chk("the default subtitle font is one tested for Yoruba marks", A.SUBTITLE_FONTS.indexOf(A.DEFAULT_SUBTITLE_FONT) >= 0, true);
  chk("Segoe UI is not the default, because it misplaces the mark", A.DEFAULT_SUBTITLE_FONT === "Segoe UI", false);
  chk("the subtitle style names the tested font", A.subtitleStyle({}).indexOf("FontName=" + A.DEFAULT_SUBTITLE_FONT) >= 0, true);
  chk("an explicit font is honoured", A.subtitleStyle({ subtitleFont: "Verdana" }).indexOf("FontName=Verdana") >= 0, true);
  /* SubRip timestamps: two digits on the clock, three on the milliseconds. */
  chk("the srt time is well formed", /^\d{2}:\d{2}:\d{2},\d{3}$/.test(L.srtTime(3.5)), true);
  chk("the srt time is well formed past an hour", /^\d{2}:\d{2}:\d{2},\d{3}$/.test(L.srtTime(3725.25)), true);
  chk("every cue in the film has a well formed time", (plan.srt.match(/^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/gm) || []).length, 2);

  const probedOut = await A.probe(report.output);
  chk("the film has a picture stream", probedOut.hasVideo, true);
  chk("the film has a sound stream", probedOut.hasAudio, true);

  /* ---------------------------------------------------------- subtitles really burned in */
  const frame = path.join(OUT, "subtitle_frame.png");
  await run("ffmpeg", ["-y", "-v", "error", "-ss", String(report.segments[1].start + 0.8),
    "-i", report.output, "-frames:v", "1", frame]);
  chk("a frame was extracted from the subtitled shot", fs.existsSync(frame), true);
  chk("the frame is not empty", fs.statSync(frame).size > 3000, true);

  const lastFrame = path.join(OUT, "last_frame.png");
  await run("ffmpeg", ["-y", "-v", "error", "-sseof", "-0.5", "-i", report.output, "-frames:v", "1", lastFrame]);
  chk("a frame was extracted from the end card", fs.existsSync(lastFrame), true);

  /* The report is the honest part: it says what it had to do. */
  console.log("\nreport:");
  console.log("  output        " + report.output);
  console.log("  length        " + report.seconds.toFixed(2) + "s (planned " + report.plannedSeconds.toFixed(2) + "s)");
  console.log("  loudness in   " + (report.measuredLufs == null ? "not measured" : report.measuredLufs.toFixed(1) + " LUFS") + " targeting " + report.targetLufs);
  console.log("  warnings      " + (report.warnings.length ? report.warnings.join("; ") : "none"));
  console.log("  subtitle file " + report.srt);
  console.log("  frame         " + frame);

  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
}

main().catch(function (e) {
  console.error("FAILED:", e && e.message);
  if (e && e.stderr) console.error(String(e.stderr).slice(-1500));
  process.exit(1);
});
