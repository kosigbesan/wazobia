// The whole studio, driven through its own HTTP API, the way the page drives it.
//   node tests/e2e_studio.js        (the server has to be running on PORT)
//
// This is the test that matters: it writes a film, makes pictures and moving
// clips for it, speaks the Yoruba lines with Ohùn, and cuts the whole thing
// together. No API key is used anywhere.
const fs = require("fs");
const os = require("os");
const path = require("path");

const PORT = Number(process.env.PORT || 8790);
const BASE = "http://127.0.0.1:" + PORT;

let pass = 0, fail = 0;
function chk(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + "\n  got  " + g + "\n  want " + w); }
}

async function call(pathname, body) {
  const r = await fetch(BASE + pathname, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; });
  return { status: r.status, body: j };
}

const FILM = { title: "Ìtàn Ọ̀rẹ́", slug: "itan-ore", width: 1280, height: 720, fps: 25,
  subtitleFont: "Arial", subtitleSize: 20, lufs: -14 };

/* A Yoruba short: a title card, three cuts, an end card. */
const SHOTS = [
  { id: "s1", kind: "title", seconds: 3, prompt: "Ìtàn Ọ̀rẹ́", motion: "", line: { text: "", language: "yo", english: "" } },
  { id: "s2", kind: "shot", seconds: 6, colour: "#1B3A5C",
    prompt: "A woman in a green wrapper at a bus stop before dawn",
    motion: "slow push in", line: { text: "Ẹ kú àárọ̀ ọmọ mi", language: "yo", english: "Good morning my child", voicePriceId: "ohun-local" } },
  { id: "s3", kind: "shot", seconds: 6, colour: "#2E5A4B",
    prompt: "Hands counting naira in a market stall",
    motion: "drift right", line: { text: "Owó tí mo fi ra ọjà", language: "yo", english: "The money I bought goods with", voicePriceId: "ohun-local" } },
  { id: "s4", kind: "shot", seconds: 7, colour: "#4A3B5C",
    prompt: "An empty street after rain",
    motion: "hold", line: { text: "Mo ti padà wá ilé ni mo ń lọ", language: "yo", english: "I have come back, home is where I am going", voicePriceId: "ohun-local" } },
  { id: "s5", kind: "end", seconds: 3, prompt: "End card", motion: "", line: { text: "", language: "yo", english: "" } },
];

(async function main() {
  /* ---------------------------------------------------------- the server */
  const health = await call("/health");
  chk("the studio answers", health.status, 200);
  chk("the film engine reports ready", health.body.assembly, "ready, ffmpeg is on this machine");
  chk("Ohùn is found on this machine", health.body.ohun.available, true);
  chk("the subtitle font is a tested one", health.body.subtitleFonts.indexOf(health.body.subtitleFont) >= 0, true);
  /* The world changed for the better: pictures no longer need a key at all, so
     this asserts the free path is there rather than that it is missing. */
  chk("pictures work with no key at all", health.body.images, true);
  chk("the free paths are declared", !!health.body.free, true);
  chk("the free picture wait is declared", /45 seconds/.test(health.body.free.images), true);

  const prices = await call("/prices");
  chk("the price table is served", prices.body.video.length > 5, true);

  const langs = await call("/languages");
  chk("five languages are offered", langs.body.languages.length, 5);
  chk("Yoruba lists the local voice", langs.body.voiceFor.yo.length >= 1, true);

  /* ---------------------------------------------------------- the project */
  const saved = await call("/project", { film: FILM, shots: SHOTS });
  chk("the project saves", saved.body.ok, true);

  const est = await call("/estimate");
  chk("the estimate prices the film", est.body.shots, 3);
  chk("the local voice is free", est.body.voice, 0);
  chk("the estimate is not free overall, because footage is not", est.body.total > 0, true);
  chk("the estimate says which model it assumed", est.body.assumed.length >= 1, true);

  /* ---------------------------------------------------------- the pictures */
  console.log("\nbuilding the cuts");
  const built = [];
  for (const s of SHOTS) {
    const img = await call("/stub", { shotId: s.id, kind: "image", label: s.prompt.slice(0, 24), sub: s.kind,
      colour: s.colour, width: FILM.width, height: FILM.height });
    chk("a picture was made for " + s.id, img.body.ok && fs.existsSync(img.body.path), true);
    s.image = { path: img.body.path, provider: img.body.provider };

    const vid = await call("/stub", { shotId: s.id, kind: "video", label: s.prompt.slice(0, 24),
      colour: s.colour, seconds: s.seconds, fps: FILM.fps, width: FILM.width, height: FILM.height });
    chk("a moving clip was made for " + s.id, vid.body.ok && fs.existsSync(vid.body.path), true);
    s.video = { path: vid.body.path, provider: vid.body.provider, seconds: vid.body.seconds };
    built.push(s);
  }

  /* ---------------------------------------------------------- the voices */
  console.log("\nspeaking the Yoruba");
  for (const s of SHOTS) {
    if (!s.line.text) continue;
    const v = await call("/voice", { shotId: s.id, text: s.line.text, language: "yo", provider: "ohun" });
    chk("Ohùn spoke " + s.id, v.body.ok, true);
    /* Decompose before looking for a tone mark. A restored line is mostly
       precomposed accents (ó, í, à) with only the dotted vowels left combining,
       so a test that looks for combining marks alone fails on a perfectly toned
       line. This is the same trap the app had to fix, and it caught this test
       too, which is the point of writing the test this way. */
    chk("the line came back with its tone marks on " + s.id,
      /[\u0300\u0301\u0304]/.test(v.body.restored.normalize("NFD")), true);
    chk("the audio is a real file on " + s.id, fs.existsSync(v.body.path), true);
    chk("the manifest reports how much of the tone landed on " + s.id, typeof v.body.toneAgreement, "number");
    s.line = Object.assign({}, s.line, { audioPath: v.body.path, duration: v.body.durationSeconds, toneAgreement: v.body.toneAgreement });
  }

  /* ---------------------------------------------------------- the film */
  console.log("\ncutting it together");
  await call("/project", { film: FILM, shots: SHOTS });
  const asm = await call("/assemble", {});
  chk("the film assembled", asm.body.ok, true);
  const r = asm.body;
  chk("every cut is in the film", r.shots, 5);
  chk("the running time is the sum of the cuts", Math.abs(r.seconds - 25) < 1.0, true);
  chk("the film is the size that was asked for", r.width + "x" + r.height, "1280x720");
  chk("the film is on disk", fs.existsSync(r.output), true);
  chk("the film is not a stub", r.sizeBytes > 40000, true);
  chk("a subtitle file came with it", fs.existsSync(r.srt), true);
  chk("loudness was measured on the finished file", typeof r.measuredLufs, "number");
  chk("loudness landed near where YouTube plays", Math.abs(r.measuredLufs - FILM.lufs) < 3, true);

  const srt = fs.readFileSync(r.srt, "utf8");
  chk("the subtitles carry the tone marks", /[\u0300\u0301\u0304]/.test(srt.normalize("NFD")), true);
  chk("the subtitles carry the dotted vowels", srt.indexOf("\u1ECD") >= 0, true);
  chk("there is one cue per spoken cut", (srt.match(/-->/g) || []).length, 3);
  chk("the timestamps are well formed", /^1\r?\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/m.test(srt), true);

  const held = r.segments.filter(function (s) { return s.holdSeconds > 0.05; });
  console.log("\n" + (held.length ? "held frames: " + held.map(function (s) { return s.id + " " + s.holdSeconds.toFixed(1) + "s"; }).join(", ")
    : "no cut needed holding: every clip was long enough for its line"));
  console.log("film: " + r.output);
  console.log(r.seconds.toFixed(2) + "s  " + (r.sizeBytes / 1048576).toFixed(2) + " MB  " + r.measuredLufs.toFixed(1) + " LUFS");

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error("CRASH " + (e && e.stack || e)); process.exit(1); });
