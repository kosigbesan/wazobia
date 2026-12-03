// The whole studio with no key, no account and no card, end to end.
//   node tests/e2e_free.js        (the server has to be running on PORT)
//
// Pictures from a free service, motion from a local camera move, Yoruba voice
// from Ohùn on this machine, one line cloned onto a voice sample, and the whole
// thing cut together. Nothing here touches a paid endpoint.
//
// The free picture service allows one image every 45 seconds per address, so
// this test paces itself and takes a few minutes. That is the real cost of free,
// and the test pays it rather than pretending it is not there.
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8790);
const BASE = "http://127.0.0.1:" + PORT;

let pass = 0, fail = 0;
function chk(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + "\n  got  " + g + "\n  want " + w); }
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

async function call(pathname, body) {
  const r = await fetch(BASE + pathname, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; });
  return { status: r.status, body: j };
}

/* Retry around the free tier's throttle, waiting exactly as long as it asks. */
async function imageWithPatience(payload, attempts) {
  for (let i = 0; i < (attempts || 4); i++) {
    const r = await call("/image", payload);
    if (r.body.ok) return r.body;
    const wait = Number(r.body.retryAfterSeconds || 45) + 3;
    console.log("   free tier says wait " + wait + "s, waiting");
    await sleep(wait * 1000);
  }
  return { ok: false, error: "the free image service kept refusing" };
}

const FILM = { title: "Ìtàn Ọ̀rẹ́", slug: "itan-ore-free", width: 1280, height: 720, fps: 25,
  subtitleFont: "Arial", subtitleSize: 20, lufs: -14 };

const SHOTS = [
  { id: "f1", kind: "title", seconds: 3, prompt: "Ìtàn Ọ̀rẹ́", motion: "", line: { text: "", language: "yo", english: "" } },
  { id: "f2", kind: "shot", seconds: 6, motion: "slow push in",
    prompt: "a woman in a green wrapper at a Lagos bus stop before dawn, cinematic, shallow depth of field",
    line: { text: "Ẹ kú àárọ̀ ọmọ mi", language: "yo", english: "Good morning my child", voicePriceId: "ohun-local" } },
  { id: "f3", kind: "shot", seconds: 6, motion: "pan right",
    prompt: "hands counting naira notes at a market stall, warm morning light, close up",
    line: { text: "Owó tí mo fi ra ọjà", language: "yo", english: "The money I bought goods with", voicePriceId: "ohun-local" } },
  { id: "f4", kind: "end", seconds: 3, prompt: "End card", motion: "", line: { text: "", language: "yo", english: "" } },
];

(async function main() {
  const health = await call("/health");
  chk("the studio answers", health.status, 200);
  chk("pictures are available with no key", health.body.images, true);
  chk("the free paths are declared", !!health.body.free, true);
  chk("the local clone is declared free", /WORLD/.test(health.body.free.clone), true);
  chk("the local camera moves are listed", health.body.moves.length >= 5, true);
  chk("Yoruba is voiced on this machine", health.body.ohun.available, true);

  /* ---------------------------------------------------------- pictures */
  console.log("\npictures, free, paced around the throttle");
  for (const s of SHOTS) {
    const img = await imageWithPatience({ shotId: s.id, prompt: s.prompt, width: FILM.width, height: FILM.height });
    chk("a picture was made for " + s.id, img.ok && fs.existsSync(img.path), true);
    if (img.ok) {
      chk("the watermark was cut off " + s.id, img.note, "watermark strip cut off");
      s.image = { path: img.path, provider: img.provider };
    }
  }

  /* ---------------------------------------------------------- motion */
  console.log("\nmotion, local, free");
  for (const s of SHOTS) {
    const m = await call("/motion", { shotId: s.id, imagePath: (s.image || {}).path, seconds: s.seconds,
      fps: FILM.fps, width: FILM.width, height: FILM.height, motion: s.motion || s.prompt });
    chk("the still moves for " + s.id, m.body.ok && fs.existsSync(m.body.path), true);
    chk("a named camera move was chosen for " + s.id, typeof m.body.move, "string");
    s.video = { path: m.body.path, provider: m.body.provider, seconds: m.body.seconds };
  }

  /* ---------------------------------------------------------- voice */
  console.log("\nYoruba voice from Ohùn, on this machine");
  for (const s of SHOTS) {
    if (!s.line.text) continue;
    const v = await call("/voice", { shotId: s.id, text: s.line.text, language: "yo", provider: "ohun" });
    chk("Ohùn spoke " + s.id, v.body.ok, true);
    chk("the tone marks survived on " + s.id, /[\u0300\u0301\u0304]/.test((v.body.restored || "").normalize("NFD")), true);
    chk("the tone was measured on " + s.id, typeof v.body.toneAgreement, "number");
    s.line = Object.assign({}, s.line, { audioPath: v.body.path, duration: v.body.durationSeconds,
      toneAgreement: v.body.toneAgreement, restored: v.body.restored });
  }

  /* ---------------------------------------------------------- clone */
  console.log("\ncloning one line onto a voice from this machine");
  const samples = await call("/samples");
  chk("the machine's own voice samples are listed", samples.body.samples.length > 0, true);
  const sample = samples.body.samples.filter(function (r) { return r.approxSeconds > 60; })[0] || samples.body.samples[0];
  const spoken = SHOTS.filter(function (s) { return s.line.audioPath; })[0];
  const cl = await call("/clone", { shotId: spoken.id, sourcePath: spoken.line.audioPath, targetPath: sample.path });
  chk("the clone ran", cl.body.ok, true);
  chk("it reports a timbre improvement", cl.body.improvementPercent > 0, true);
  chk("the output is closer to the sample than the source was", cl.body.closerToTarget, true);
  chk("the clone is a real file", fs.existsSync(cl.body.path), true);
  console.log("   " + cl.body.summary);
  spoken.line.clonedPath = cl.body.path;
  spoken.line.cloneImprovement = cl.body.improvementPercent;

  /* ---------------------------------------------------------- the film */
  console.log("\ncutting it together, with the cloned line in the mix");
  /* Use the cloned take for that cut, so the film contains the clone rather than
     sitting beside it. */
  const forFilm = SHOTS.map(function (s) {
    if (s.id !== spoken.id) return s;
    return Object.assign({}, s, { line: Object.assign({}, s.line, { audioPath: s.line.clonedPath }) });
  });
  await call("/project", { film: FILM, shots: forFilm });
  const asm = await call("/assemble", {});
  chk("the film assembled", asm.body.ok, true);
  const r = asm.body;
  chk("every cut is in the film", r.shots, 4);
  chk("the film is on disk", fs.existsSync(r.output), true);
  chk("the film is not empty", r.sizeBytes > 100000, true);
  chk("the film is the size that was asked for", r.width + "x" + r.height, "1280x720");
  chk("a subtitle file came with it", fs.existsSync(r.srt), true);
  chk("loudness was measured on the finished file", typeof r.measuredLufs, "number");
  chk("the film runs about as long as the cuts sum to", Math.abs(r.seconds - 18) < 1.5, true);

  const srt = fs.readFileSync(r.srt, "utf8");
  chk("the subtitles carry the tone marks", /[\u0300\u0301\u0304]/.test(srt.normalize("NFD")), true);
  chk("the subtitles carry the dotted vowels", srt.indexOf("\u1ECD") >= 0, true);
  chk("one cue per spoken cut", (srt.match(/-->/g) || []).length, 2);

  console.log("\n" + (r.sizeBytes / 1048576).toFixed(2) + " MB  " + r.seconds.toFixed(2) + "s  " +
    (r.measuredLufs == null ? "-" : r.measuredLufs.toFixed(1)) + " LUFS");
  console.log("film: " + r.output);
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error("CRASH " + (e && e.stack || e)); process.exit(1); });
