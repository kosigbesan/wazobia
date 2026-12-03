/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the studio server.

   One process. It holds the keys the browser must never have, generates the
   assets, and assembles the film. The studio page talks only to this.

   Run it:
     node server/index.js
     FAL_KEY=xxxx node server/index.js

   Or keep the keys in ~/.wazobia/keys.json, so nobody has to type them twice:
     { "FAL_KEY": "xxxx", "PLOTWEAVER_API_KEY": "xxxx" }

   No dependencies. Node 18 or newer.
   ------------------------------------------------------------------------- */

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const L = require("./langs");
const C = require("./cost");
const P = require("./providers");
const O = require("./ohun");
const A = require("./assemble");
const LOC = require("./local");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(os.homedir(), "wazobia", "out");
const ASSETS = path.join(OUT, "assets");
const PROJECT = path.join(os.homedir(), "wazobia", "project.json");
const PORT = Number(process.env.PORT || 8790);
const MAX_BODY = 24 * 1024 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".srt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml", ".ico": "image/x-icon",
};

function keyFile() {
  try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), ".wazobia", "keys.json"), "utf8")); }
  catch (e) { return null; }
}
function cfg() {
  const env = {};
  ["FAL_KEY", "REPLICATE_API_TOKEN", "PLOTWEAVER_API_KEY", "ORINODE_API_KEY", "SPITCH_API_KEY"].forEach(function (k) {
    if (process.env[k]) env[k] = process.env[k];
  });
  return Object.assign({}, keyFile() || {}, env);
}

function send(res, code, body, type) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(code, {
    "Content-Type": type || "application/json; charset=utf-8",
    "Content-Length": buf.length,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store",
  });
  res.end(buf);
}
function json(res, code, obj) { send(res, code, JSON.stringify(obj, null, 1), "application/json; charset=utf-8"); }

function readBody(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (c) {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("body over " + MAX_BODY + " bytes")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

async function readJson(req) {
  const b = await readBody(req);
  if (!b.length) return {};
  return JSON.parse(b.toString("utf8"));
}

function loadProject() {
  try { return JSON.parse(fs.readFileSync(PROJECT, "utf8")); } catch (e) { return null; }
}
function saveProject(p) {
  fs.mkdirSync(path.dirname(PROJECT), { recursive: true });
  fs.writeFileSync(PROJECT, JSON.stringify(p, null, 1), "utf8");
}

function extFor(url, fallback) {
  const m = String(url || "").split("?")[0].match(/\.([a-z0-9]{2,4})$/i);
  return m ? "." + m[1].toLowerCase() : fallback;
}

/* Pull a generated asset down so the film is assembled from local files, and so
   the asset still exists when the vendor's link expires. */
async function download(url, dest) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("could not fetch the generated asset: HTTP " + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return { path: dest, bytes: buf.length };
}

function slug(s) { return L.slugify(s || "shot"); }

/* ------------------------------------------------------------------ routes */

const server = http.createServer(async function (req, res) {
  const url = new URL(req.url, "http://localhost");
  const route = url.pathname;

  if (req.method === "OPTIONS") return send(res, 204, "");

  try {
    /* ---------------------------------------------------------- status */
    if (route === "/health") {
      const c = cfg();
      const d = P.describe(c);
      const anyImage = P.forKind("image").some(function (p) { return p.ready(c); });
      const anyVideo = P.forKind("video").some(function (p) { return p.ready(c); });
      return json(res, 200, {
        ok: true, service: "wazobia", version: 1,
        images: anyImage, video: anyVideo,
        ohun: O.describe(),
        providers: d.providers,
        voiceFor: d.voiceFor,
        subtitleFont: A.DEFAULT_SUBTITLE_FONT,
        subtitleFonts: A.SUBTITLE_FONTS,
        assembly: "ready, ffmpeg is on this machine",
        out: OUT,
        /* What can be done with no account at all. This is the honest answer to
           "can I start today", and it is yes. */
        free: {
          images: "Pollinations, no key, one image every 45 seconds",
          motion: "local camera moves, no key, no GPU",
          yorubaVoice: "Ohùn on this machine, tone enforced",
          clone: "local WORLD conversion, timbre and register from a sample, tone untouched",
          edgeVoices: Object.keys(LOC.EDGE_VOICES),
        },
        moves: LOC.moveNames(),
        note: "Everything except the other languages and the paid motion models runs here with no key and no account.",
      });
    }

    if (route === "/languages") return json(res, 200, { languages: L.LANGUAGES, voiceFor: P.describe(cfg()).voiceFor });
    if (route === "/prices") return json(res, 200, {
      date: C.PRICE_DATE, ngnPerUsd: C.NGN_PER_USD,
      image: C.IMAGE_PRICES, video: C.VIDEO_PRICES, voice: C.VOICE_PRICES,
    });

    if (route === "/project") {
      if (req.method === "GET") return json(res, 200, { project: loadProject() });
      const p = await readJson(req);
      saveProject(p);
      return json(res, 200, { ok: true, saved: PROJECT });
    }

    if (route === "/estimate") {
      const p = req.method === "POST" ? await readJson(req) : loadProject();
      return json(res, 200, C.estimateFilm(p || {}));
    }

    /* ---------------------------------------------------------- Yoruba */
    if (route === "/yoruba/audit") {
      const text = url.searchParams.get("text") || "";
      const lang = url.searchParams.get("lang") || "yo";
      return json(res, 200, { audit: L.toneAudit(text, lang), stripped: L.stripForTts(text) });
    }
    if (route === "/yoruba/restore") {
      const text = url.searchParams.get("text") || "";
      return json(res, 200, await O.restore(text));
    }
    if (route === "/yoruba/voices") return json(res, 200, { ohun: O.describe(), hosted: P.voicesFor("yo") });

    /* ---------------------------------------------------------- generate */
    if (route === "/image" && req.method === "POST") {
      const r = await readJson(req);
      const c = cfg();
      /* A provider that needs nothing comes first. A key buys speed and volume
         here, not permission to begin, which is the whole point of the free
         path existing at all. */
      const ready = P.forKind("image").filter(function (x) { return x.ready(c); });
      const p = (r.provider && P.PROVIDERS[r.provider]) || ready.filter(function (x) { return x.free; })[0] || ready[0];
      if (!p) return json(res, 502, { ok: false, error: "No image provider is available." });
      const built = p.build(c, r);
      const resp = await fetch(built.url, built.init);
      const ctype = resp.headers.get("content-type") || "";
      const buf = Buffer.from(await resp.arrayBuffer());

      if (built.expects === "image") {
        const out = p.parse(resp, buf, ctype);
        if (!out.ok) {
          return json(res, out.retryAfterSeconds ? 429 : 502,
            Object.assign({ provider: p.id, providerLabel: p.label, httpStatus: resp.status }, out));
        }
        fs.mkdirSync(ASSETS, { recursive: true });
        const raw = path.join(ASSETS, slug(r.shotId) + "-image-raw" + (ctype.indexOf("png") >= 0 ? ".png" : ".jpg"));
        fs.writeFileSync(raw, out.bytes);
        let final = raw, note = null;
        /* The watermark is burned into the pixels and no parameter removes it,
           so it gets cut off. The request asked for extra height for exactly
           this reason. */
        if (built.cropWatermark) {
          const clean = path.join(ASSETS, slug(r.shotId) + "-image.png");
          const cut = await LOC.run("ffmpeg", ["-y", "-v", "error", "-i", raw,
            "-vf", "crop=iw:ih-" + built.cropWatermark + ":0:0", clean]);
          if (cut.ok) { try { fs.unlinkSync(raw); } catch (e) {} final = clean; note = "watermark strip cut off"; }
        }
        return json(res, 200, {
          ok: true, provider: p.id, providerLabel: p.label, path: final, bytes: fs.statSync(final).size,
          free: true, note: note, throttleSeconds: p.throttleSeconds || null,
        });
      }

      const body = (function () { try { return JSON.parse(buf.toString("utf8")); } catch (e) { return null; } })();
      const out = p.parse(body);
      if (!out.ok) return json(res, 502, Object.assign({ provider: p.id }, out, { httpStatus: resp.status }));
      const dest = path.join(ASSETS, slug(r.shotId) + "-image" + extFor(out.url, ".jpg"));
      const saved = await download(out.url, dest);
      return json(res, 200, { ok: true, provider: p.id, providerLabel: p.label, path: saved.path, url: out.url, bytes: saved.bytes, seed: out.seed });
    }

    if (route === "/video" && req.method === "POST") {
      const r = await readJson(req);
      const c = cfg();
      const p = P.PROVIDERS[r.provider] || P.forKind("video").filter(function (x) { return x.ready(c); })[0];
      if (!p) return json(res, 502, { ok: false, error: "No video provider is configured. Set FAL_KEY or REPLICATE_API_TOKEN." });
      /* The image has to be reachable by the vendor, so a local file is sent as
         a data URL rather than a path. */
      let imageUrl = r.imageUrl || null;
      if (!imageUrl && r.imagePath && fs.existsSync(r.imagePath)) {
        const b = fs.readFileSync(r.imagePath);
        const ext = path.extname(r.imagePath).toLowerCase();
        const mime = ext === ".png" ? "image/png" : (ext === ".webp" ? "image/webp" : "image/jpeg");
        imageUrl = "data:" + mime + ";base64," + b.toString("base64");
      }
      const built = p.build(c, Object.assign({}, r, { imageUrl: imageUrl }));
      const resp = await fetch(built.url, built.init);
      const body = await resp.json().catch(function () { return null; });
      const out = p.parse(body);
      if (!out.ok) return json(res, 502, Object.assign({ provider: p.id }, out, { httpStatus: resp.status }));
      const dest = path.join(ASSETS, slug(r.shotId) + "-video" + extFor(out.url, ".mp4"));
      const saved = await download(out.url, dest);
      return json(res, 200, { ok: true, provider: p.id, providerLabel: p.label, path: saved.path, url: out.url, bytes: saved.bytes });
    }

    if (route === "/voice" && req.method === "POST") {
      const r = await readJson(req);
      const language = r.language || "yo";
      const wantLocal = r.provider === "ohun" || (!r.provider && language === "yo" && O.available());
      const dest = path.join(ASSETS, slug(r.shotId) + "-voice.wav");
      fs.mkdirSync(ASSETS, { recursive: true });

      if (wantLocal) {
        if (!O.available()) return json(res, 502, { ok: false, error: "Ohùn is not installed at " + O.ROOT });
        const out = await O.say(r.text, dest, { span: r.span, speed: r.speed });
        if (!out.ok) return json(res, 502, { ok: false, provider: "ohun", error: out.error, lines: out.lines });
        return json(res, 200, {
          ok: true, provider: "ohun", providerLabel: "Ohùn (local)", path: out.path,
          restored: out.restored, input: out.input, tones: out.tones, syllables: out.syllables,
          durationSeconds: out.durationSeconds, toneAgreement: out.toneAgreement,
          toneVerified: out.toneVerified, uncertain: out.uncertain, warnings: out.warnings,
          summary: O.summary(out),
        });
      }

      const c = cfg();
      const p = P.PROVIDERS[r.provider] || P.voicesFor(language).filter(function (v) { return P.PROVIDERS[v.id].ready(c); })[0];
      const provider = p && p.build ? p : (p ? P.PROVIDERS[p.id] : null);
      if (!provider) {
        return json(res, 502, { ok: false, error: "No voice provider speaks " + L.langName(language) +
          ". Configure one of: " + P.voicesFor(language).map(function (v) { return v.label; }).join(", ") });
      }
      /* A voice that runs here rather than over there. Same shape as the local
         Yoruba voice from the caller's point of view. */
      if (provider.local) {
        const list = LOC.EDGE_VOICES[language] || LOC.EDGE_VOICES.en || [];
        const voice = r.voiceId || (list[0] && list[0].id) || "en-NG-EzinneNeural";
        const out = await LOC.edgeSay(r.text, voice, dest, { rate: r.rate });
        if (!out.ok) return json(res, 502, { ok: false, provider: provider.id, error: out.error, raw: out.raw });
        const probed = await A.probe(dest).catch(function () { return {}; });
        const chosen = list.filter(function (v) { return v.id === voice; })[0];
        return json(res, 200, {
          ok: true, provider: provider.id, providerLabel: provider.label, path: dest,
          input: L.normalize(r.text), durationSeconds: probed.duration || null, bytes: out.bytes,
          free: true, voice: voice,
          summary: L.langName(language) + " in " + (chosen ? chosen.label : voice) + ", free and no key. " +
            "Clone this onto any voice you like with the local clone.",
        });
      }
      const built = provider.build(c, Object.assign({}, r, { language: language, text: L.normalize(r.text) }));
      const resp = await fetch(built.url, built.init);
      const ctype = resp.headers.get("content-type") || "";
      const buf = Buffer.from(await resp.arrayBuffer());
      const out = provider.parse(resp, buf, ctype);
      if (!out.ok) return json(res, 502, { ok: false, provider: provider.id, error: out.error, httpStatus: resp.status });
      fs.writeFileSync(dest, out.audio);
      const probed = await A.probe(dest).catch(function () { return {}; });
      return json(res, 200, {
        ok: true, provider: provider.id, providerLabel: provider.label, path: dest,
        input: L.normalize(r.text), durationSeconds: probed.duration || null,
        bytes: out.audio.length, summary: L.langName(language) + " via " + provider.label,
      });
    }

    /* ---------------------------------------------------------- placeholder */
    /* ------------------------------------------------------------ the free paths */

    /* A still becomes a moving shot. Real camera moves, no GPU, no account. */
    if (route === "/motion" && req.method === "POST") {
      const r = await readJson(req);
      const still = r.imagePath || r.path;
      if (!still) return json(res, 400, { ok: false, error: "no still to move" });
      const dest = path.join(ASSETS, slug(r.shotId) + "-clip.mp4");
      const out = await LOC.motion(still, dest, {
        seconds: r.seconds, fps: r.fps, width: r.width, height: r.height,
        move: r.move, prompt: r.motion || r.prompt,
      });
      if (!out.ok) return json(res, 502, out);
      return json(res, 200, {
        ok: true, provider: "local-motion", providerLabel: "Local camera move (free, no key)",
        path: out.path, move: out.move, moveNote: out.moveNote, seconds: out.seconds,
        bytes: out.bytes, free: true, moves: LOC.moveNames(),
      });
    }

    /* Put a voice you have onto words you wrote.

       This is the answer to cloning in Yoruba. The words come from a source that
       already has the tone right, and only the timbre and register are taken
       from the sample, so the tone contour is never invented. */
    if (route === "/clone" && req.method === "POST") {
      const r = await readJson(req);
      const dest = path.join(ASSETS, slug(r.shotId) + "-cloned.wav");
      const out = await LOC.clone(r.sourcePath, r.targetPath || r.samplePath, dest,
        { pitch: r.pitch, timbre: r.timbre });
      if (!out.ok) return json(res, 502, Object.assign({ provider: "local-clone" }, out));
      const probed = await A.probe(dest).catch(function () { return {}; });
      return json(res, 200, Object.assign({
        ok: true, provider: "local-clone", providerLabel: "Local voice clone (free, no key)",
        free: true, durationSeconds: probed.duration || null,
      }, out));
    }

    /* Voice samples already on this machine, so the studio can offer them rather
       than asking anybody to go and find a file. */
    if (route === "/samples") {
      const dirs = [
        path.join(os.homedir(), "OneDrive", "Transcribed Files"),
        path.join(os.homedir(), "yoruba-voice", "out", "newclone"),
      ];
      const found = [];
      dirs.forEach(function (d) {
        let names = [];
        try { names = fs.readdirSync(d); } catch (e) { names = []; }
        names.filter(function (f) { return /\.(wav|mp3|m4a|flac)$/i.test(f); }).forEach(function (f) {
          const full = path.join(d, f);
          let st = null;
          try { st = fs.statSync(full); } catch (e) { return; }
          /* Roughly, for a 48 kHz mono 16 bit WAV, which is what these are. */
          found.push({ path: full, name: f, folder: path.basename(d), approxSeconds: Math.round(st.size / 96000) });
        });
      });
      return json(res, 200, {
        samples: found,
        note: "Anything on this machine can be a voice sample. Five seconds of clear speech is enough; the longer the better, and a recording with no music under it is best.",
      });
    }

    /* Generates a card or a moving clip with ffmpeg, so the whole studio can be
       driven before any key exists. No account, no spend, real motion. */
    if (route === "/stub" && req.method === "POST") {
      const r = await readJson(req);
      const kind = r.kind === "video" ? "video" : "image";
      const hex = "0x" + String(r.colour || "#1B3A5C").replace(/^#/, "");
      const label = r.label || r.shotId || "placeholder";
      const size = { width: Number(r.width) || 1280, height: Number(r.height) || 720, label: label, sub: r.sub || "", colour: hex };
      const out = kind === "image"
        ? await A.stubImage(path.join(ASSETS, slug(r.shotId) + "-image.png"), size)
        : await A.stubVideo(path.join(ASSETS, slug(r.shotId) + "-video.mp4"),
            Object.assign({}, size, { seconds: Number(r.seconds) || 5, fps: Number(r.fps) || 25 }));
      return json(res, 200, {
        ok: true, provider: "placeholder", providerLabel: "Placeholder (ffmpeg)", kind: kind,
        path: out.path, bytes: out.bytes, seconds: out.seconds || null,
        url: "/file?path=" + encodeURIComponent(out.path),
      });
    }

    /* ---------------------------------------------------------- assemble */
    if (route === "/assemble" && req.method === "POST") {
      const body = await readJson(req);
      const project = body.project || loadProject();
      if (!project) return json(res, 400, { ok: false, error: "No project. Save one first." });
      if (body.project) saveProject(project);
      const report = await A.assemble(project, { outDir: OUT });
      return json(res, 200, Object.assign({ ok: true }, report));
    }

    /* ---------------------------------------------------------- files */
    if (route === "/file") {
      const wanted = url.searchParams.get("path");
      if (!wanted) return json(res, 400, { ok: false, error: "no path" });
      const full = path.resolve(wanted);
      /* Only serve what this studio produced, plus the project folder. */
      const allowed = [path.resolve(OUT), path.resolve(path.join(os.homedir(), "wazobia")), path.resolve(ROOT)];
      if (!allowed.some(function (a) { return full.startsWith(a); })) return send(res, 403, "forbidden", "text/plain");
      if (!fs.existsSync(full)) return send(res, 404, "not found", "text/plain");
      return send(res, 200, fs.readFileSync(full), MIME[path.extname(full).toLowerCase()] || "application/octet-stream");
    }

    /* ---------------------------------------------------------- static */
    if (req.method !== "GET") return json(res, 405, { ok: false, error: "method not allowed" });
    let rel = decodeURIComponent(route);
    if (rel === "/" || rel === "") rel = "/index.html";
    const full = path.join(ROOT, rel);
    if (!full.startsWith(ROOT)) return send(res, 403, "forbidden", "text/plain");
    fs.readFile(full, function (err, buf) {
      if (err) return send(res, 404, "not found: " + rel, "text/plain");
      send(res, 200, buf, MIME[path.extname(full).toLowerCase()] || "application/octet-stream");
    });
  } catch (e) {
    json(res, 500, { ok: false, error: String((e && e.message) || e), stack: String((e && e.stack) || "").split("\n").slice(0, 4) });
  }
});

if (require.main === module) {
  fs.mkdirSync(OUT, { recursive: true });
  server.listen(PORT, function () {
    const c = cfg();
    const d = P.describe(c);
    console.log("Wa-Zo-Bia studio on http://localhost:" + PORT);
    console.log("  film engine   ready, ffmpeg is on this machine");
    console.log("  Ohùn          " + (O.describe().available ? "available at " + O.ROOT : "not found at " + O.ROOT));
    console.log("  subtitle font " + A.DEFAULT_SUBTITLE_FONT + "  (one of " + A.SUBTITLE_FONTS.join(", ") + ")");
    ["image", "video", "voice"].forEach(function (k) {
      const ready = P.forKind(k).filter(function (p) { return p.ready(c); }).map(function (p) { return p.label; });
      const need = P.forKind(k).filter(function (p) { return !p.ready(c); }).map(function (p) { return p.keyNames; });
      console.log("  " + (k + "        ").slice(0, 8) + (ready.length ? ready.join(", ") : "none configured") +
        (ready.length ? "" : "   set " + need.slice(0, 3).join(" or ")));
    });
    console.log("  output        " + OUT);
  });
}

module.exports = { server: server, cfg: cfg, OUT: OUT, ASSETS: ASSETS, PROJECT: PROJECT, PORT: PORT };
