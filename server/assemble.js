/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the film engine.

   This is the half that replaces the video editor, and it is the half that can
   be verified without a single API call, so it is built first and tested hardest.

   What it does to a storyboard:

     1. probes every shot, so it knows how long each clip really is
     2. works out each shot's real length: a dialogue shot cannot be shorter
        than its line, so a five second clip under a seven second line is held
        on its last frame rather than cut off mid sentence
     3. normalises every clip to one size, one frame rate and one pixel format,
        because a generator will happily hand back a different size per shot
     4. builds an audio bed of exactly the same length, with each line starting
        at its shot, so sync is arithmetic rather than hope
     5. concatenates picture and sound separately
     6. mixes music under the whole thing if there is music
     7. measures loudness, then applies it in a second pass, targeting the level
        YouTube plays back at rather than a guess
     8. burns in subtitles, with the tone marks intact
   ------------------------------------------------------------------------- */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const L = require("./langs");

const VOICE_TAIL = 0.6;          /* a beat of air after a line, so it does not sit on the cut */
const MIN_SHOT = 1.0;

/* Subtitle fonts that place a Yoruba tone mark above a dotted vowel. Segoe UI
   does not: it leaves the mark slightly to the right, which a Yoruba reader
   notices at once. Measured with tests/font_final.py at the size a subtitle
   actually uses, so this list is a result rather than a preference. */
const SUBTITLE_FONTS = ["Arial", "Verdana", "Tahoma"];
const DEFAULT_SUBTITLE_FONT = "Arial";

function run(cmd, args, opts) {
  return new Promise(function (resolve, reject) {
    execFile(cmd, args, Object.assign({ maxBuffer: 64 * 1024 * 1024, windowsHide: true }, opts || {}), function (err, stdout, stderr) {
      if (err) {
        err.stderr = stderr;
        err.args = args;
        return reject(err);
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

async function probe(file) {
  const out = await run("ffprobe", ["-v", "error", "-show_entries",
    "format=duration", "-show_entries", "stream=codec_type,width,height,duration,sample_rate,channels",
    "-of", "json", file]);
  let j = {};
  try { j = JSON.parse(out.stdout); } catch (e) { j = {}; }
  const streams = j.streams || [];
  const v = streams.filter(function (s) { return s.codec_type === "video"; })[0];
  const a = streams.filter(function (s) { return s.codec_type === "audio"; })[0];
  const fmt = j.format || {};
  const num = function (x) { const n = parseFloat(x); return isFinite(n) ? n : null; };
  return {
    duration: num(fmt.duration) || (v ? num(v.duration) : null) || 0,
    videoSeconds: v ? (num(v.duration) || num(fmt.duration) || 0) : 0,
    voiceSeconds: a ? (num(a.duration) || num(fmt.duration) || 0) : 0,
    width: v ? v.width : null,
    height: v ? v.height : null,
    hasVideo: !!v, hasAudio: !!a,
  };
}

/* ------------------------------------------------------------------ the plan */

/* Pure. Give it the project and the probe results and it returns every timing,
   the subtitle file, and the exact commands that will run. A plan you can read
   is a plan you can test. */
function planAssembly(project, probed) {
  project = project || {};
  const W = Number(project.width || 1280), H = Number(project.height || 720);
  const FPS = Number(project.fps || 25);
  const shots = project.shots || [];
  probed = probed || {};

  const segments = [];
  let t = 0;
  shots.forEach(function (shot, i) {
    const p = probed[shot.id] || {};
    const isCard = shot.kind === "title" || shot.kind === "end";
    const voiceSeconds = p.voiceSeconds || Number((shot.line && shot.line.seconds) || 0) || 0;
    const wanted = Number(shot.seconds || 0) || (isCard ? 3 : 5);
    let dur = Math.max(wanted, MIN_SHOT);
    if (!isCard && voiceSeconds > 0) dur = Math.max(dur, voiceSeconds + VOICE_TAIL);
    const videoSeconds = p.videoSeconds || 0;
    const start = t;
    t += dur;
    segments.push({
      id: shot.id || ("s" + (i + 1)),
      index: i,
      kind: shot.kind || "shot",
      start: Math.round(start * 1000) / 1000,
      end: Math.round(t * 1000) / 1000,
      dur: Math.round(dur * 1000) / 1000,
      videoSeconds: videoSeconds,
      voiceSeconds: voiceSeconds,
      /* How much of the clip is held on its last frame, and how much is cut.
         Cards are generated at their own length, so neither applies to them. */
      holdSeconds: isCard ? 0 : Math.round(Math.max(0, dur - videoSeconds) * 1000) / 1000,
      cutSeconds: isCard ? 0 : Math.round(Math.max(0, videoSeconds - dur) * 1000) / 1000,
      videoPath: (shot.video && shot.video.path) || null,
      audioPath: (shot.line && shot.line.audioPath) || null,
      prompt: shot.prompt || "",
      motion: shot.motion || "",
      line: shot.line || null,
      subtitle: shot.subtitle !== false && !!(shot.line && shot.line.text),
      text: (shot.line && shot.line.text) || (isCard ? (shot.text || "") : ""),
    });
  });

  const warnings = [];
  segments.forEach(function (s) {
    if (s.kind === "shot" && !s.videoPath) warnings.push("shot " + s.id + " has no video yet");
    if (s.kind === "shot" && s.holdSeconds > 0) {
      warnings.push("shot " + s.id + " is held on its last frame for " + s.holdSeconds.toFixed(1) +
        "s, because its line runs " + s.voiceSeconds.toFixed(1) + "s");
    }
    if (s.kind === "shot" && s.cutSeconds > 0.05) {
      warnings.push("shot " + s.id + " is cut by " + s.cutSeconds.toFixed(1) + "s to fit its line");
    }
  });

  return {
    width: W, height: H, fps: FPS,
    segments: segments,
    totalSeconds: Math.round(t * 1000) / 1000,
    warnings: warnings,
    srt: L.buildSrt(segments),
    voiceTail: VOICE_TAIL,
  };
}

/* ------------------------------------------------------------------ the run */

function ffmpegError(e) {
  const tail = String((e && e.stderr) || "").split("\n").filter(Boolean).slice(-6).join(" | ");
  return (e && e.message ? e.message : "ffmpeg failed") + (tail ? " :: " + tail : "");
}

/* Normalise one clip: one size, one rate, one pixel format, exact length. */
function normalizeArgs(input, output, seg, plan) {
  const vf = [
    "scale=" + plan.width + ":" + plan.height + ":force_original_aspect_ratio=decrease",
    "pad=" + plan.width + ":" + plan.height + ":(ow-iw)/2:(oh-ih)/2:color=black",
    "fps=" + plan.fps,
    "format=yuv420p",
  ];
  if (seg.holdSeconds > 0) vf.push("tpad=stop_mode=clone:stop_duration=" + (seg.holdSeconds + 0.5).toFixed(3));
  return [
    "-y", "-v", "error",
    "-i", input,
    "-vf", vf.join(","),
    "-t", String(seg.dur),
    "-an",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-g", String(Math.round(plan.fps * 2)),
    "-pix_fmt", "yuv420p",
    output,
  ];
}

/* One audio segment of exactly the shot's length: the line, then air. */
function audioArgs(seg, output, plan) {
  const dur = String(seg.dur);
  if (!seg.audioPath) {
    return ["-y", "-v", "error", "-f", "lavfi", "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000", "-t", dur,
      "-c:a", "pcm_s16le", output];
  }
  return [
    "-y", "-v", "error",
    "-i", seg.audioPath,
    "-af", "aresample=48000,speechnorm=e=6.5:r=0.0001:l=1,apad,atrim=0:" + dur + ",asetpts=N/SR/TB",
    "-ac", "2", "-ar", "48000", "-t", dur,
    "-c:a", "pcm_s16le", output,
  ];
}

/* Picture and sound concatenated separately, then joined. */
function concatArgs(videoList, output) {
  return ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", videoList,
    "-c", "copy", output];
}
function concatAudioArgs(listFile, output) {
  return ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile,
    "-c:a", "pcm_s16le", output];
}


function subtitleStyle(project) {
  const font = (project.subtitleFont || DEFAULT_SUBTITLE_FONT).replace(/'/g, "");
  const size = Number(project.subtitleSize || 20);
  return [
    "FontName=" + font,
    "FontSize=" + size,
    "PrimaryColour=&H00FFFFFF",
    "OutlineColour=&H00101010",
    "BorderStyle=1",
    "Outline=1.6",
    "Shadow=0",
    "MarginV=34",
  ].join(",");
}

function cardArgs(seg, output, plan, project) {
  const bg = project.cardColour || "0x101F2C";
  const fg = project.cardTextColour || "0xEAF2F8";
  const size = Math.round(plan.height * 0.062);
  const small = Math.round(plan.height * 0.028);
  const text = L.escapeDrawtext(seg.cardText || seg.text || (seg.kind === "title" ? (project.title || "") : ""));
  const sub = L.escapeDrawtext(seg.kind === "title" ? (project.subtitle || "") : (project.endText || ""));
  const filters = [
    "drawtext=text='" + text + "':fontfile='" + FONT + "':fontcolor=" + fg + ":fontsize=" + size +
      ":x=(w-text_w)/2:y=(h-text_h)/2-" + Math.round(size * 0.7),
  ];
  if (sub) {
    filters.push("drawtext=text='" + sub + "':fontfile='" + FONT + "':fontcolor=" + fg + "@0.72:fontsize=" + small +
      ":x=(w-text_w)/2:y=(h-text_h)/2+" + Math.round(size * 0.9));
  }
  return ["-y", "-v", "error",
    "-f", "lavfi", "-i", "color=c=" + bg + ":s=" + plan.width + "x" + plan.height + ":r=" + plan.fps + ":d=" + seg.dur,
    "-vf", filters.join(","),
    "-t", String(seg.dur),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
    output];
}

/* A font that actually has Yoruba. Segoe UI and Arial both carry Latin
   Extended Additional, which is where ẹ ọ ṣ live. */
const FONT_CANDIDATES = [
  "C:/Windows/Fonts/segoeui.ttf",
  "C:/Windows/Fonts/arial.ttf",
  "C:/Windows/Fonts/calibri.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
];
let FONT = FONT_CANDIDATES.filter(function (f) { return fs.existsSync(f); })[0] || "C:/Windows/Fonts/arial.ttf";

async function measureLoudness(file, project) {
  const target = Number(project && project.lufs == null ? -14 : project.lufs);
  const tp = Number(project && project.truePeak == null ? -1 : project.truePeak);
  const out = await run("ffmpeg", ["-hide_banner", "-i", file, "-af",
    "loudnorm=I=" + target + ":TP=" + tp + ":LRA=11:print_format=json", "-f", "null", "-"]);
  const text = out.stderr || "";
  const start = text.lastIndexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch (e) { return null; }
}

/* Assemble the film. Returns the report as well as the path, because a film
   that was assembled by holding four shots on their last frame should say so. */
async function assemble(project, opts) {
  opts = opts || {};
  const log = opts.onProgress || function () {};

  /* Accept both shapes.

     The studio page keeps the film's settings under `film` and the cuts under
     `shots`, while the assembler reads them at the top level. Without this,
     every film the page produced was named after nothing in particular and
     lost its title, its size and its subtitle font. Merge the nested form up
     so a project saved by the page assembles exactly like one built by hand.
   */
  project = Object.assign({}, (project && project.film) || {}, project || {});
  if (!project.shots) project.shots = [];

  const outDir = opts.outDir || path.join(os.homedir(), "wazobia", "out");
  const slug = L.slugify(project.title || project.slug || "film");

  /* Two films with the same title must not overwrite each other, and the same
     film must overwrite itself when it is re-cut. A short stamp over the shot
     ids and the title gives both: stable for one project, distinct between two.
     This was a real loss: a film made with the free pictures was silently
     replaced by a later test film that happened to share a title. */
  function stamp(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h.toString(36).slice(0, 5);
  }
  const name = slug + "-" + stamp(((project.shots || []).map(function (s) { return s.id; }).join(",")) + "|" + (project.title || ""));
  const work = path.join(outDir, slug + "-work");
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const shots = project.shots || [];
  if (!shots.length) throw new Error("nothing to assemble: the storyboard is empty");

  /* 1. probe everything we are going to use */
  log("Reading the shots");
  const probed = {};
  for (const shot of shots) {
    const p = {};
    const vp = shot.video && shot.video.path;
    const ap = shot.line && shot.line.audioPath;
    if (vp && fs.existsSync(vp)) {
      const r = await probe(vp);
      p.videoSeconds = r.videoSeconds || r.duration || 0;
      p.width = r.width; p.height = r.height;
    }
    if (ap && fs.existsSync(ap)) {
      const r = await probe(ap);
      p.voiceSeconds = r.voiceSeconds || r.duration || 0;
    }
    probed[shot.id] = p;
  }

  /* 2. plan */
  const plan = planAssembly(project, probed);
  log("Planned " + plan.segments.length + " shots, " + plan.totalSeconds.toFixed(1) + " seconds");

  /* 3. one normalised picture and one exact length of sound per shot */
  const videoFiles = [], audioFiles = [], missing = [];
  for (const seg of plan.segments) {
    const vOut = path.join(work, "v" + String(seg.index).padStart(3, "0") + ".mp4");
    const aOut = path.join(work, "a" + String(seg.index).padStart(3, "0") + ".wav");
    log("Shot " + (seg.index + 1) + " of " + plan.segments.length);
    if (seg.kind === "title" || seg.kind === "end") {
      await run("ffmpeg", cardArgs(seg, vOut, plan, project));
    } else if (!seg.videoPath || !fs.existsSync(seg.videoPath)) {
      /* No footage for this cut. Do not refuse to make the film: put a labelled
         card where the shot goes, say so in the report, and let the rest of it
         come together. A film with a gap you can see is more useful than an
         error, and it is how you find out which shots are still missing. */
      missing.push(seg.id);
      seg.cardText = "no footage yet\n" + seg.id;
      await run("ffmpeg", cardArgs(seg, vOut, plan, project));
    } else {
      await run("ffmpeg", normalizeArgs(seg.videoPath, vOut, seg, plan));
    }
    await run("ffmpeg", audioArgs(seg, aOut, plan));
    videoFiles.push(vOut);
    audioFiles.push(aOut);
  }
  if (missing.length) log("Cuts with no footage, filled with a card: " + missing.join(", "));

  /* 4. concatenate picture and sound */
  log("Joining the picture");
  const vList = path.join(work, "video.txt");
  fs.writeFileSync(vList, videoFiles.map(function (f) { return "file '" + f.replace(/\\/g, "/") + "'"; }).join("\n"), "utf8");
  const joinedVideo = path.join(work, "picture.mp4");
  await run("ffmpeg", concatArgs(vList, joinedVideo));

  log("Joining the sound");
  const aList = path.join(work, "audio.txt");
  fs.writeFileSync(aList, audioFiles.map(function (f) { return "file '" + f.replace(/\\/g, "/") + "'"; }).join("\n"), "utf8");
  const joinedAudio = path.join(work, "sound.wav");
  await run("ffmpeg", concatAudioArgs(aList, joinedAudio));

  /* 5. mux */
  log("Putting them together");
  const muxed = path.join(work, "muxed.mp4");
  await run("ffmpeg", ["-y", "-v", "error", "-i", joinedVideo, "-i", joinedAudio,
    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", muxed]);

  /* 6. subtitles, with the tone marks kept */
  let srtPath = null;
  let renderSrt = null;
  if (plan.srt && plan.srt.trim()) {
    srtPath = path.join(outDir, slug + ".srt");
    /* No BOM. libass reads the BOM as text and shows it. */
    fs.writeFileSync(srtPath, plan.srt, { encoding: "utf8" });
    /* Burned in exactly as written, in NFC. Decomposing was tried and made the
       marks detach; see the note at the top of langs.js. */
    renderSrt = srtPath;
    log("Wrote the subtitles");
  }

  /* 7. measure, then apply, so the loudness is a fact not a setting */
  log("Measuring loudness");
  const measured = await measureLoudness(muxed, project).catch(function () { return null; });

  /* 8. final pass */
  log("Final pass");
  const output = path.join(outDir, name + ".mp4");
  const args = ["-y", "-v", "error", "-i", muxed];
  const filters = [];
  /* Labels inside a filter graph need their brackets. "0:a" is a stream
     reference in -map, but "[0:a]" is what a filter chain needs, and getting
     that wrong produces "No such filter: '0:aloudnorm'". */
  let audioLabel = "[0:a]";
  if (project.music && project.music.path && fs.existsSync(project.music.path)) {
    args.push("-stream_loop", "-1", "-i", project.music.path);
    filters.push("[1:a]volume=" + (project.music.level == null ? 0.16 : project.music.level) + "[m]");
    filters.push("[0:a][m]amix=inputs=2:duration=first:normalize=0[amix]");
    audioLabel = "[amix]";
  }
  const target = Number(project.lufs == null ? -14 : project.lufs);
  const tp = Number(project.truePeak == null ? -1 : project.truePeak);
  const ln = ["loudnorm=I=" + target + ":TP=" + tp + ":LRA=11"];
  if (measured && measured.input_i) {
    ln.push("measured_I=" + measured.input_i, "measured_TP=" + measured.input_tp,
      "measured_LRA=" + measured.input_lra, "measured_thresh=" + measured.input_thresh,
      "offset=" + measured.target_offset, "linear=true");
  }
  filters.push(audioLabel + ln.join(":") + "[aout]");
  if (renderSrt) {
    filters.push("[0:v]subtitles='" + renderSrt.replace(/\\/g, "/").replace(/:/g, "\\:") +
      "':force_style='" + subtitleStyle(project) + "'[vout]");
  }
  args.push("-filter_complex", filters.join(";"));
  args.push("-map", renderSrt ? "[vout]" : "0:v", "-map", "[aout]");
  args.push("-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p");
  args.push("-c:a", "aac", "-b:a", "192k", "-ar", "48000");
  args.push("-movflags", "+faststart", output);
  await run("ffmpeg", args);

  /* 9. report what actually came out */
  const final = await probe(output);
  const report = {
    output: output, work: work, srt: srtPath, renderSrt: renderSrt,
    seconds: final.duration,
    plannedSeconds: plan.totalSeconds,
    width: final.width, height: final.height,
    shots: plan.segments.length,
    heldShots: plan.segments.filter(function (s) { return s.holdSeconds > 0; }).length,
    warnings: plan.warnings,
    measuredLufs: measured ? Number(measured.input_i) : null,
    targetLufs: target,
    segments: plan.segments,
    sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
    missingShots: missing,
  };
  log("Done");
  return report;
}

/* Placeholders, so the studio can be driven end to end before any key exists.

   This matters more than it looks. It means a producer can write the film, hear
   the Yoruba, watch the cuts and see a finished file tonight, with no account
   anywhere and no money spent. The placeholder video has real movement rather
   than a frozen frame, so the assembly is tested against something
   representative instead of a still. */
async function stubImage(outPath, o) {
  o = o || {};
  const w = o.width || 1280, h = o.height || 720;
  const colour = o.colour || "0x1B3A5C";
  const label = L.escapeDrawtext(o.label || "");
  const sub = L.escapeDrawtext(o.sub || "");
  const vf = "drawtext=text='" + label + "':fontcolor=0xEAF2F8:fontsize=" + Math.round(h / 9) +
    ":x=(w-text_w)/2:y=(h-text_h)/2-" + Math.round(h / 14) + ":font=" + DEFAULT_SUBTITLE_FONT +
    ",drawtext=text='" + sub + "':fontcolor=0x9DB8CC:fontsize=" + Math.round(h / 26) +
    ":x=(w-text_w)/2:y=(h-text_h)/2+" + Math.round(h / 12) + ":font=" + DEFAULT_SUBTITLE_FONT;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i",
    "color=c=" + colour + ":s=" + w + "x" + h + ":d=1", "-vf", vf, "-frames:v", "1", outPath]);
  return { path: outPath, bytes: fs.statSync(outPath).size };
}

async function stubVideo(outPath, o) {
  o = o || {};
  const w = o.width || 1280, h = o.height || 720;
  const fps = o.fps || 25;
  const seconds = Number(o.seconds || 5);
  const colour = o.colour || "0x1B3A5C";
  const label = L.escapeDrawtext(o.label || "");
  const frames = Math.max(2, Math.round(seconds * fps));
  const vf = "zoompan=z='min(zoom+0.0004,1.15)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'" +
    ":d=" + frames + ":s=" + w + "x" + h + ":fps=" + fps +
    ",drawtext=text='" + label + "':fontcolor=0xEAF2F8:fontsize=" + Math.round(h / 9) +
    ":x=(w-text_w)/2:y=(h-text_h)/2:font=" + DEFAULT_SUBTITLE_FONT;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i",
    "color=c=" + colour + ":s=" + w + "x" + h + ":d=" + seconds + ":r=" + fps,
    "-vf", vf, "-t", String(seconds), "-an",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", outPath]);
  return { path: outPath, bytes: fs.statSync(outPath).size, seconds: seconds };
}

module.exports = {
  assemble: assemble, planAssembly: planAssembly, probe: probe,
  normalizeArgs: normalizeArgs, audioArgs: audioArgs, cardArgs: cardArgs,
  finishArgs: null, subtitleStyle: subtitleStyle, measureLoudness: measureLoudness,
  escapeDrawtext: L.escapeDrawtext, VOICE_TAIL: VOICE_TAIL, MIN_SHOT: MIN_SHOT,
  SUBTITLE_FONTS: SUBTITLE_FONTS, DEFAULT_SUBTITLE_FONT: DEFAULT_SUBTITLE_FONT,
  stubImage: stubImage, stubVideo: stubVideo,
  font: function () { return FONT; },
};
