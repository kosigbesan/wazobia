/* ---------------------------------------------------------------------------
   Wa-Zo-Bia: the cost meter.

   Video is billed by the second and voice by the character, so a storyboard has
   a price before a single frame is generated. Chaining five tools means finding
   that out afterwards. The numbers here are list prices read from the vendors'
   own pages, with the date and the source kept next to each one, because they
   move and a stale price is worse than no price.

   The point of the meter is not precision. It is that a twenty shot film at
   1080p is eight dollars and a twenty shot film at 480p is one, and you should
   know which one you are buying before you press go.
   ------------------------------------------------------------------------- */

const PRICE_DATE = "2026-11-26";

/* Nigerian naira per US dollar, for the per character prices quoted in naira. */
const NGN_PER_USD = 1500;

const IMAGE_PRICES = [
  { id: "fal-flux-schnell", provider: "fal", model: "fal-ai/flux/schnell", usd: 0.003, note: "fast drafts", source: "fal.ai" },
  { id: "fal-flux-dev", provider: "fal", model: "fal-ai/flux/dev", usd: 0.025, note: "the workhorse", source: "fal.ai" },
  { id: "fal-flux-pro", provider: "fal", model: "fal-ai/flux-pro/v1.1", usd: 0.04, note: "better hands and text", source: "fal.ai" },
  { id: "fal-ideogram", provider: "fal", model: "fal-ai/ideogram/v2", usd: 0.08, note: "best for lettering on posters", source: "fal.ai" },
  { id: "replicate-flux-schnell", provider: "replicate", model: "black-forest-labs/flux-schnell", usd: 0.003, note: "fast drafts", source: "replicate.com" },
  { id: "replicate-flux-dev", provider: "replicate", model: "black-forest-labs/flux-dev", usd: 0.025, note: "the workhorse", source: "replicate.com" },
  { id: "replicate-sdxl", provider: "replicate", model: "stability-ai/sdxl", usd: 0.002, note: "cheapest usable", source: "replicate.com" },
];

const VIDEO_PRICES = [
  { id: "wan-2.2-i2v-flash-480", provider: "fal", model: "fal-ai/wan/v2.2-i2v-flash", res: "480p", usdPerSecond: 0.015, audio: false, note: "cheapest usable motion", source: "Alibaba Cloud Model Studio" },
  { id: "wan-2.6-i2v-flash-720", provider: "fal", model: "fal-ai/wan/v2.6-i2v-flash", res: "720p", usdPerSecond: 0.025, audio: false, note: "the value pick", source: "Alibaba Cloud Model Studio" },
  { id: "wan-2.6-i2v-flash-1080", provider: "fal", model: "fal-ai/wan/v2.6-i2v-flash", res: "1080p", usdPerSecond: 0.0375, audio: false, note: "value at full HD", source: "Alibaba Cloud Model Studio" },
  { id: "minimax-h3-lite-480", provider: "fal", model: "minimax/h3-lite/image-to-video", res: "480p", usdPerSecond: 0.025, audio: false, note: "drafts", source: "MiniMax API Platform" },
  { id: "minimax-h3-lite-768", provider: "fal", model: "minimax/h3-lite/image-to-video", res: "768p", usdPerSecond: 0.040, audio: false, note: "drafts, larger", source: "MiniMax API Platform" },
  { id: "minimax-h3-max-768", provider: "fal", model: "minimax/h3-max/image-to-video", res: "768p", usdPerSecond: 0.08, audio: true, note: "sound generated with the picture", source: "Runway Dev" },
  { id: "kling-2.6-720", provider: "fal", model: "fal-ai/kling-video/v2.6/standard/image-to-video", res: "720p", usdPerSecond: 0.042, audio: false, note: "strong motion", source: "kling.ai" },
  { id: "kling-3.0-720", provider: "fal", model: "fal-ai/kling-video/v3/standard/image-to-video", res: "720p", usdPerSecond: 0.084, audio: false, note: "better prompt adherence", source: "kling.ai" },
  { id: "kling-3.0-720-audio", provider: "fal", model: "fal-ai/kling-video/v3/standard/image-to-video", res: "720p", usdPerSecond: 0.126, audio: true, note: "with native sound", source: "kling.ai" },
  { id: "kling-4.0-1080", provider: "fal", model: "fal-ai/kling-video/v4/pro/image-to-video", res: "1080p", usdPerSecond: 0.235, audio: true, note: "first, middle and last frame", source: "Runway Dev" },
  { id: "seedance-2.5-1080", provider: "fal", model: "fal-ai/bytedance/seedance/v2.5", res: "1080p", usdPerSecond: 0.68, audio: true, note: "top of the leaderboard, priced like it", source: "Runway Dev" },
  { id: "ltx-2.3-fast-1080", provider: "fal", model: "fal-ai/ltx-video/v2.3/fast", res: "1080p", usdPerSecond: 0.06, audio: false, note: "fast, cheaper than Kling", source: "fal.ai" },
  { id: "runway-gen4-turbo", provider: "runway", model: "gen4_turbo", res: "720p", usdPerSecond: 0.05, audio: false, note: "Runway's own", source: "Runway Dev" },
  { id: "luma-ray-3.2-720", provider: "luma", model: "ray-3.2", res: "720p", usdPerSecond: 0.06, audio: false, note: "good camera moves", source: "Luma API" },
];

const VOICE_PRICES = [
  { id: "ohun-local", provider: "ohun", model: "mms-tts-yor", unit: "free", usd: 0, note: "Yoruba only, runs on this machine, tone enforced", source: "local" },
  { id: "plotweaver-storm", provider: "plotweaver", model: "storm-1.5", unit: "minute", usd: 0.06, note: "Yoruba, Hausa, Igbo, Pidgin, English. Clones from 5 to 10 seconds", source: "plotweaver.app" },
  { id: "plotweaver-gust", provider: "plotweaver", model: "storm-gust-1.0", unit: "minute", usd: 0.06, note: "same price, clones from a few seconds, streams", source: "plotweaver.app" },
  { id: "orinode", provider: "orinode", model: "orinode-tts-1.8", unit: "character", usd: 0.20 / NGN_PER_USD, note: "8 voices, five Nigerian languages, tonal diacritics handled", source: "maraba.ai" },
  { id: "spitch", provider: "spitch", model: "spitch-tts", unit: "minute", usd: 0.05, note: "Yoruba, Hausa, Igbo, Amharic. Price not published, this is a placeholder", source: "unconfirmed", confidence: "low" },
];

const ALL = { image: IMAGE_PRICES, video: VIDEO_PRICES, voice: VOICE_PRICES };

function find(kind, id) {
  return (ALL[kind] || []).filter(function (p) { return p.id === id; })[0] || null;
}

function money(n) {
  if (n == null || isNaN(n)) return "-";
  if (n === 0) return "free";
  if (n < 0.01) return "$" + n.toFixed(4);
  if (n < 10) return "$" + n.toFixed(2);
  return "$" + n.toFixed(2);
}

function charsIn(text) {
  return String(text == null ? "" : text).length;
}

/* The models a shot gets if nobody has chosen one. A storyboard that has not
   picked a model yet still needs a number, and the useful number is the standard
   one, not zero. It is labelled as assumed so the figure is never mistaken for a
   decision that was made. */
const DEFAULT_IMAGE = "fal-flux-dev";
const DEFAULT_VIDEO = "wan-2.6-i2v-flash-720";

/* What one shot costs. A price nobody knows is listed as unknown rather than
   quietly counted as free, because free is the one number that is never true. */
function estimateShot(shot) {
  const out = { image: 0, video: 0, voice: 0, unknown: [], assumed: [], seconds: 0 };
  const isCard = shot.kind === "title" || shot.kind === "end";
  const imgId = (shot.image && shot.image.priceId) || (isCard ? null : DEFAULT_IMAGE);
  const img = imgId ? find("image", imgId) : null;
  if (img) {
    out.image = img.usd;
    if (!(shot.image && shot.image.priceId)) out.assumed.push("image " + imgId);
  } else if (imgId) out.unknown.push("image " + imgId);

  const seconds = Number(shot.seconds || 0);
  out.seconds = seconds;
  const vidId = (shot.video && shot.video.priceId) || (isCard ? null : DEFAULT_VIDEO);
  const vid = vidId ? find("video", vidId) : null;
  if (vid) {
    out.video = vid.usdPerSecond * seconds;
    if (!(shot.video && shot.video.priceId)) out.assumed.push("video " + vidId);
  } else if (vidId) out.unknown.push("video " + vidId);

  const vc = shot.line && shot.line.voicePriceId ? find("voice", shot.line.voicePriceId) : null;
  if (vc) {
    if (vc.unit === "minute") out.voice = vc.usd * (Number(shot.line.seconds || seconds || 5) / 60);
    else if (vc.unit === "character") out.voice = vc.usd * charsIn(shot.line.text);
    else out.voice = 0;
  } else if (shot.line && shot.line.voicePriceId) out.unknown.push("voice " + shot.line.voicePriceId);

  out.total = out.image + out.video + out.voice;
  return out;
}

/* The whole film, before anything is spent. */
function estimateFilm(project) {
  const shots = ((project && project.shots) || []).filter(function (s) { return s.kind !== "title" && s.kind !== "end"; });
  const rows = shots.map(function (s) { return { id: s.id, seconds: Number(s.seconds || 0), cost: estimateShot(s) }; });
  const sum = function (key) { return rows.reduce(function (a, r) { return a + (r.cost[key] || 0); }, 0); };
  const unknown = [];
  rows.forEach(function (r) { r.cost.unknown.forEach(function (u) { if (unknown.indexOf(u) < 0) unknown.push(u); }); });
  const assumed = [];
  rows.forEach(function (r) { r.cost.assumed.forEach(function (u) { if (assumed.indexOf(u) < 0) assumed.push(u); }); });
  const seconds = rows.reduce(function (a, r) { return a + r.seconds; }, 0);
  const total = sum("total");
  return {
    rows: rows,
    shots: rows.length,
    seconds: seconds,
    image: sum("image"), video: sum("video"), voice: sum("voice"),
    total: total,
    unknown: unknown,
    assumed: assumed,
    perMinute: seconds > 0 ? total / (seconds / 60) : 0,
    /* The two things a producer actually compares. */
    compare: [
      { label: "draft at 480p", usd: rows.reduce(function (a, r) { return a + 0.015 * r.seconds; }, 0) },
      { label: "release at 1080p", usd: rows.reduce(function (a, r) { return a + 0.0375 * r.seconds; }, 0) },
    ],
  };
}

module.exports = {
  PRICE_DATE: PRICE_DATE, NGN_PER_USD: NGN_PER_USD,
  IMAGE_PRICES: IMAGE_PRICES, VIDEO_PRICES: VIDEO_PRICES, VOICE_PRICES: VOICE_PRICES,
  find: find, money: money, estimateShot: estimateShot, estimateFilm: estimateFilm, charsIn: charsIn,
  DEFAULT_IMAGE: DEFAULT_IMAGE, DEFAULT_VIDEO: DEFAULT_VIDEO,
};
