/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the generators.

   Three kinds of provider, one shape each, so the studio does not care which
   vendor is behind them.

     image   fal.ai and Replicate, both of which host the open image models
     video   the same two, which also host Wan, Kling, MiniMax and LTX
     voice   Ohùn locally for Yoruba, and the African language services for
             everything else

   On verification, stated plainly: the film engine in assemble.js is tested
   against real ffmpeg output, and the Ohùn bridge is tested against real audio
   generated on this machine. The hosted providers below are built from their
   published request shapes and their parsing is unit tested against recorded
   response bodies, but no live call has been made from here, because that needs
   a key. Treat the first call to each as the real test, and read the error it
   returns rather than assuming.

   The one deliberate omission: ElevenLabs. It is not in the list. Every language
   this studio targets is available from a provider built for African languages,
   and for Yoruba the local voice is better than any of them because it enforces
   tone instead of hoping for it.
   ------------------------------------------------------------------------- */

const fs = require("fs");
const path = require("path");

/* ------------------------------------------------------------------ helpers */

function multipart(fields, files) {
  const boundary = "----wazobia" + Math.random().toString(36).slice(2, 14);
  const parts = [];
  Object.keys(fields || {}).forEach(function (k) {
    parts.push(Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + k + "\"\r\n\r\n" + fields[k] + "\r\n"));
  });
  (files || []).forEach(function (f) {
    parts.push(Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + f.name +
      "\"; filename=\"" + (f.filename || "file") + "\"\r\nContent-Type: " + (f.type || "application/octet-stream") + "\r\n\r\n"));
    parts.push(Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data));
    parts.push(Buffer.from("\r\n"));
  });
  parts.push(Buffer.from("--" + boundary + "--\r\n"));
  return { boundary: boundary, body: Buffer.concat(parts) };
}

function jsonInit(key, body, extra) {
  return {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, key, extra || {}),
    body: JSON.stringify(body),
  };
}

function pickUrl(x) {
  if (!x) return null;
  if (typeof x === "string") return x;
  if (Array.isArray(x)) return pickUrl(x[0]);
  return x.url || x.image || x.video || null;
}

/* ------------------------------------------------------------------ images */

/* The one that needs no account, no key and no card.

   It answers with image bytes rather than JSON, and it throttles: one image
   every 45 seconds per address on the free tier. That is not a blocker, it is a
   schedule, and the studio paces itself around it. A key, from here or from
   fal or Replicate, removes the wait. */
const pollinations = {
  id: "pollinations", kind: "image", label: "Pollinations (free, no key)",
  needs: [], keyNames: "", expects: "image", free: true, perMinute: 1.33,
  throttleSeconds: 45,
  ready: function () { return true; },
  build: function (cfg, req) {
    /* This service snaps to sizes it likes rather than honouring arbitrary ones.
       Ask for 1280 by 760 and it hands back 996 by 551, which is neither the
       size nor the aspect that was asked for. So the request is made in the
       sizes it actually serves, and the shot is scaled to the film afterwards.

       The free tier tops out around 1024 on the long side. That is the honest
       limit of a free picture, and the studio says so rather than upscaling
       quietly and calling it full resolution. */
    const wantW = Number(req.width) || 1280, wantH = Number(req.height) || 720;
    const aspect = wantW / wantH;
    let w, h;
    if (aspect > 1.2) { w = 1024; h = Math.round(1024 / aspect); }
    else if (aspect < 0.83) { w = Math.round(1024 * aspect); h = 1024; }
    else { w = 1024; h = 1024; }
    /* Extra height so the watermark strip can be cut off afterwards. */
    const reqH = h + 40;
    const model = req.model || "flux";
    const q = "width=" + w + "&height=" + reqH + "&seed=" + (req.seed == null ? Math.floor(Math.random() * 1e6) : req.seed) +
      "&model=" + model + "&nologo=true&enhance=false";
    return {
      url: "https://image.pollinations.ai/prompt/" + encodeURIComponent(req.prompt || "a film still") + "?" + q,
      init: { method: "GET", headers: { "User-Agent": "wazobia/1" } },
      expects: "image",
      cropWatermark: 40,
      askedWidth: w, askedHeight: reqH, targetWidth: wantW, targetHeight: wantH,
    };
  },
  parse: function (res, bytes, contentType) {
    if (bytes && /json/i.test(contentType || "")) {
      let j = null;
      try { j = JSON.parse(bytes.toString("utf8")); } catch (e) { j = null; }
      const msg = j && j.error && j.error.message ? j.error.message : "the free image service refused";
      const retry = msg && /retry after (\d+)/i.exec(msg);
      return { ok: false, error: msg, retryAfterSeconds: retry ? Number(retry[1]) : null };
    }
    if (!bytes || bytes.length < 2000) return { ok: false, error: "the image came back empty" };
    return { ok: true, bytes: bytes, contentType: contentType || "image/jpeg" };
  },
};

const falImage = {
  id: "fal-image", kind: "image", label: "fal.ai (image)", needs: ["FAL_KEY"], keyNames: "FAL_KEY",
  ready: function (cfg) { return !!cfg.FAL_KEY; },
  build: function (cfg, req) {
    const model = req.model || "fal-ai/flux/dev";
    const size = req.aspect === "9:16" ? "portrait_16_9" : (req.aspect === "1:1" ? "square_hd" : "landscape_16_9");
    return {
      url: "https://fal.run/" + model,
      init: jsonInit({ Authorization: "Key " + cfg.FAL_KEY }, {
        prompt: req.prompt, image_size: size, num_images: 1,
        seed: req.seed == null ? undefined : req.seed,
      }),
    };
  },
  parse: function (json) {
    const url = pickUrl(json && (json.images || json.image));
    if (!url) return { ok: false, error: "fal returned no image url" };
    return { ok: true, url: url, seed: (json && json.seed) == null ? null : json.seed, raw: json };
  },
};

const replicateImage = {
  id: "replicate-image", kind: "image", label: "Replicate (image)", needs: ["REPLICATE_API_TOKEN"], keyNames: "REPLICATE_API_TOKEN",
  ready: function (cfg) { return !!cfg.REPLICATE_API_TOKEN; },
  build: function (cfg, req) {
    const model = req.model || "black-forest-labs/flux-dev";
    return {
      url: "https://api.replicate.com/v1/models/" + model + "/predictions",
      init: jsonInit({ Authorization: "Bearer " + cfg.REPLICATE_API_TOKEN }, {
        input: { prompt: req.prompt, aspect_ratio: req.aspect || "16:9", output_format: "jpg" },
      }, { Prefer: "wait" }),
    };
  },
  parse: function (json) {
    if (json && json.status === "failed") return { ok: false, error: json.error || "replicate failed" };
    const url = pickUrl(json && json.output);
    if (!url) return { ok: false, error: "replicate returned no image url (status " + ((json && json.status) || "?") + ")" };
    return { ok: true, url: url, seed: null, raw: json };
  },
};

/* ------------------------------------------------------------------ video */

const falVideo = {
  id: "fal-video", kind: "video", label: "fal.ai (video)", needs: ["FAL_KEY"], keyNames: "FAL_KEY",
  ready: function (cfg) { return !!cfg.FAL_KEY; },
  build: function (cfg, req) {
    const model = req.model || "fal-ai/wan/v2.6-i2v-flash";
    const body = { prompt: req.motion || req.prompt || "", duration: String(req.seconds || 5) };
    if (req.imageUrl) body.image_url = req.imageUrl;
    if (req.resolution) body.resolution = req.resolution;
    return { url: "https://fal.run/" + model, init: jsonInit({ Authorization: "Key " + cfg.FAL_KEY }, body) };
  },
  parse: function (json) {
    const url = pickUrl(json && (json.video || json.videos));
    if (!url) return { ok: false, error: "fal returned no video url" };
    return { ok: true, url: url, raw: json };
  },
};

const replicateVideo = {
  id: "replicate-video", kind: "video", label: "Replicate (video)", needs: ["REPLICATE_API_TOKEN"], keyNames: "REPLICATE_API_TOKEN",
  ready: function (cfg) { return !!cfg.REPLICATE_API_TOKEN; },
  build: function (cfg, req) {
    const model = req.model || "wan-video/wan-2.5-i2v-fast";
    const input = { prompt: req.motion || req.prompt || "", duration: req.seconds || 5 };
    if (req.imageUrl) input.image = req.imageUrl;
    return {
      url: "https://api.replicate.com/v1/models/" + model + "/predictions",
      init: jsonInit({ Authorization: "Bearer " + cfg.REPLICATE_API_TOKEN }, { input: input }, { Prefer: "wait" }),
    };
  },
  parse: function (json) {
    if (json && json.status === "failed") return { ok: false, error: json.error || "replicate failed" };
    const url = pickUrl(json && json.output);
    if (!url) return { ok: false, error: "replicate returned no video url (status " + ((json && json.status) || "?") + ")" };
    return { ok: true, url: url, raw: json };
  },
};

/* ------------------------------------------------------------------ voice */

/* Hosted voices return audio, not JSON, so the parser is told what to expect
   and the caller writes the bytes to a file. */
function audioParser(label) {
  return function (res, bytes, contentType) {
    if (contentType && /json/i.test(contentType)) {
      let j = null;
      try { j = JSON.parse(bytes.toString("utf8")); } catch (e) { j = null; }
      const msg = j && (j.error || j.message || j.detail);
      return { ok: false, error: label + ": " + (typeof msg === "string" ? msg : JSON.stringify(j).slice(0, 200)) };
    }
    if (!bytes || bytes.length < 200) return { ok: false, error: label + " returned no audio" };
    return { ok: true, audio: bytes, contentType: contentType || "audio/wav" };
  };
}

const plotweaver = {
  id: "plotweaver", kind: "voice", label: "PlotWeaver STORM", needs: ["PLOTWEAVER_API_KEY"], keyNames: "PLOTWEAVER_API_KEY",
  languages: ["yo", "ha", "ig", "pcm", "en"],
  voiceCloning: true, cloningNote: "clones from 5 to 10 seconds of speech, and the clone speaks all five Nigerian languages",
  ready: function (cfg) { return !!cfg.PLOTWEAVER_API_KEY; },
  build: function (cfg, req) {
    return {
      url: "https://api.plotweaver.app/v1/speech",
      expects: "audio",
      init: jsonInit({ "X-API-Key": cfg.PLOTWEAVER_API_KEY }, {
        text: req.text, language: req.language || "yo", voice_id: req.voiceId || "aderonke",
      }),
    };
  },
  parse: audioParser("PlotWeaver"),
};

const orinode = {
  id: "orinode", kind: "voice", label: "Orinode", needs: ["ORINODE_API_KEY"], keyNames: "ORINODE_API_KEY",
  languages: ["yo", "ha", "ig", "pcm", "en-NG"],
  voiceCloning: false, cloningNote: "voice cloning is on their enterprise plan only",
  voices: { yo: ["adunni", "bayo"], ha: ["aisha", "musa"], ig: ["chiamaka", "obi"], pcm: ["bobo"], "en-NG": ["tola"] },
  ready: function (cfg) { return !!cfg.ORINODE_API_KEY; },
  build: function (cfg, req) {
    const lang = req.language || "yo";
    const voice = req.voiceId || ((this.voices[lang] || ["adunni"])[0]);
    return {
      url: "https://maraba.ai/api/v1/tts/",
      expects: "audio",
      init: jsonInit({ "X-API-Key": cfg.ORINODE_API_KEY }, {
        text: req.text, voice: lang + "-" + voice, format: "wav", sample_rate: 16000,
      }),
    };
  },
  parse: audioParser("Orinode"),
};

const spitch = {
  id: "spitch", kind: "voice", label: "Spitch", needs: ["SPITCH_API_KEY"], keyNames: "SPITCH_API_KEY",
  languages: ["yo", "ha", "ig", "am", "en"],
  voiceCloning: false, cloningNote: "no cloning published; twelve named voices across five languages",
  ready: function (cfg) { return !!cfg.SPITCH_API_KEY; },
  build: function (cfg, req) {
    return {
      url: "https://api.spitch.app/v1/speech",
      expects: "audio",
      init: jsonInit({ Authorization: "Bearer " + cfg.SPITCH_API_KEY }, {
        text: req.text, voice: req.voiceId || "sade", language: req.language || "yo", format: "wav",
      }),
    };
  },
  parse: audioParser("Spitch"),
};

/* Speech with no key at all, from the service behind Edge's read aloud.

   It has no Yoruba, no Hausa and no Igbo, which is why the local Ohùn voice
   exists. What it does have is Nigerian English, Swahili and Amharic, and it
   costs nothing, so it is offered for those and named honestly. */
const edgetts = {
  id: "edgetts", kind: "voice", label: "Edge voices (free, no key)",
  needs: [], keyNames: "", local: true, free: true,
  languages: ["en-NG", "en", "sw", "am", "pcm"],
  voiceCloning: false,
  cloningNote: "no cloning here, but anything it says can be cloned onto any voice with the local clone, free. It has no Yoruba, Hausa or Igbo, so Pidgin is read in a Nigerian English voice",
  ready: function () { return true; },
  parse: audioParser("Edge voices"),
};

/* ------------------------------------------------------------------ registry */

const PROVIDERS = {
  pollinations: pollinations,
  "fal-image": falImage, "replicate-image": replicateImage,
  "fal-video": falVideo, "replicate-video": replicateVideo,
  plotweaver: plotweaver, orinode: orinode, spitch: spitch, edgetts: edgetts,
};

function forKind(kind) {
  return Object.keys(PROVIDERS).map(function (k) { return PROVIDERS[k]; }).filter(function (p) { return p.kind === kind; });
}

/* Which provider speaks a language. This is the query the studio actually needs,
   and the reason the language column comes before the provider column. */
function voicesFor(language) {
  return forKind("voice").filter(function (p) {
    return (p.languages || []).indexOf(language) >= 0;
  }).map(function (p) {
    return { id: p.id, label: p.label, cloning: !!p.voiceCloning, local: !!p.local,
      free: !!p.free, note: p.cloningNote || "" };
  });
}

function describe(cfg) {
  cfg = cfg || {};
  const out = { providers: {}, voiceFor: {} };
  Object.keys(PROVIDERS).forEach(function (k) {
    const p = PROVIDERS[k];
    out.providers[k] = {
      label: p.label, kind: p.kind, ready: p.ready(cfg),
      needs: (p.needs || []).filter(function (n) { return !cfg[n]; }),
      keys: p.keyNames || "",
    };
  });
  ["yo", "ha", "ig", "pcm", "en"].forEach(function (l) { out.voiceFor[l] = voicesFor(l); });
  return out;
}

module.exports = {
  PROVIDERS: PROVIDERS, forKind: forKind, voicesFor: voicesFor, describe: describe,
  multipart: multipart, pickUrl: pickUrl, audioParser: audioParser,
  falImage: falImage, replicateImage: replicateImage, falVideo: falVideo, replicateVideo: replicateVideo,
  plotweaver: plotweaver, orinode: orinode, spitch: spitch, edgetts: edgetts,
  pollinations: pollinations,
};
