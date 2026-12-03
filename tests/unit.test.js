// Unit tests for the language layer, the cost meter and the generators.
//   node tests/unit.test.js
const path = require("path");

const L = require(path.join(__dirname, "..", "server", "langs.js"));
const C = require(path.join(__dirname, "..", "server", "cost.js"));
const P = require(path.join(__dirname, "..", "server", "providers.js"));

let pass = 0, fail = 0;
function chk(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + "\n  got  " + g + "\n  want " + w); }
}

/* ------------------------------------------------------------ the language layer */

chk("the language list covers the three the name comes from plus English",
  L.LANGUAGES.map(function (l) { return l.code; }).join(","), "yo,ha,ig,pcm,en");
chk("Yoruba is marked tonal", L.LANG_BY_CODE.yo.tonal, true);
chk("Nigerian Pidgin is not marked tonal", !!L.LANG_BY_CODE.pcm.tonal, false);
chk("Yoruba names the local voice as the answer", /Ohùn/.test(L.LANG_BY_CODE.yo.note), true);
chk("Hausa is tonal as well", L.LANG_BY_CODE.ha.tonal, true);
chk("Igbo has dotted vowels too", L.LANG_BY_CODE.ig.dotted, true);

/* The comma is the one that bit us: Ohùn has no token for it and refuses the
   whole line. Punctuation goes, letters and their marks stay. */
chk("punctuation is stripped before synthesis", L.stripForTts("Ọmọ mi, ẹ káàbọ̀!"), "Ọmọ mi ẹ káàbọ̀");
chk("a combining tone mark survives the strip", L.stripForTts("ẹ̀wọ̀"), "ẹ̀wọ̀");
chk("a dotted vowel survives the strip", L.stripForTts("ọ̀rẹ́"), "ọ̀rẹ́");
chk("the dotted s survives", L.stripForTts("ṣe"), "ṣe");
chk("quotes and dashes go", L.stripForTts('a "b" - c'), "a b c");
chk("inner whitespace collapses", L.stripForTts("a   b\n c"), "a b c");
chk("nothing left of punctuation only", L.stripForTts("... ,, !!"), "");

/* The audit is the warning system: a line with no marks will be guessed at. */
const bare = L.toneAudit("omo mi kaabo", "yo");
chk("a bare line reports no tone marks", bare.high + bare.low, 0);
chk("a bare line lists the words that carry no mark", bare.bare.length, 3);
chk("a bare line is not marked as toned", bare.toned, false);
chk("a bare line says the voice will guess", /guess/i.test(bare.verdict), true);
chk("a bare line reports its coverage as nothing", bare.coverage, 0);

const marked = L.toneAudit("ọmọ mì káàbọ̀", "yo");
chk("a marked line counts the high tones", marked.high > 0, true);
chk("a marked line counts the low tones", marked.low > 0, true);
/* Ọ is precomposed, so counting has to happen on the decomposed form. Three
   dotted vowels: two in ọmọ and one in bọ̀. */
chk("a marked line counts the dotted vowels", marked.dottedVowels, 3);
chk("a marked line counts the high tone on a precomposed á", marked.high, 1);
chk("a marked line counts every low tone", marked.low, 3);
/* Two words in three carry a mark: ọmọ is mid tone, which Yoruba writes bare.
   Reporting 100 here would be the lie; 67 is the truth. */
chk("a marked line reports the coverage it really has", marked.coverage, 67);
chk("a marked line reports no bare words", marked.bare.length, 0);
chk("a marked line is marked as toned", marked.toned, true);

const half = L.toneAudit("ọmọ mi kaabo", "yo");
chk("a half marked line names only the bare words", half.bare.join(","), "mi,kaabo");
chk("a half marked line says how many were bare", /2 words carry no tone mark/.test(half.verdict), true);

chk("an English line is not audited for tone", L.toneAudit("hello there", "en").tonal, false);

/* Subtitles. */
const shots = [
  { id: "s1", start: 0, end: 3.5, subtitle: true, line: { text: "Ẹ kú àárọ̀" } },
  { id: "s2", start: 3.5, end: 7, subtitle: true, line: { text: "Káàbọ̀" } },
  { id: "s3", start: 7, end: 9, subtitle: false, line: { text: "not shown" } },
  { id: "s4", start: 9, end: 12, subtitle: true },
];
const srt = L.buildSrt(shots);
chk("the srt has one cue per subtitled shot", (srt.match(/-->/g) || []).length, 2);
chk("the srt numbers cues from one", /^1\n00:00:00,000 --> 00:00:03,500/.test(srt), true);
chk("the srt keeps the tone marks", srt.indexOf("Ẹ kú àárọ̀") >= 0, true);
chk("the srt keeps the precomposed dotted vowel", srt.indexOf("\u1ECD") >= 0, true);
chk("the srt is in the canonical form", srt, srt.normalize("NFC"));
chk("the srt skips a shot with subtitles off", srt.indexOf("not shown") < 0, true);
chk("the srt ends with a blank line", /\n$/.test(srt), true);
chk("an empty list makes an empty srt", L.buildSrt([]), "");

chk("the srt clock is two digits", L.srtTime(3.5), "00:00:03,500");
chk("the srt clock rolls over a minute", L.srtTime(65.25), "00:01:05,250");
chk("the srt clock rolls over an hour", L.srtTime(3725.25), "01:02:05,250");
chk("a negative time is clamped to zero", L.srtTime(-4), "00:00:00,000");

chk("a slug is safe to use as a filename", /^[a-z0-9-]+$/.test(L.slugify("Ọmọ Mì")), true);
chk("a slug folds the diacritics rather than dropping the letters", L.slugify("Ọmọ Mì"), "omo-mi");
chk("a slug drops punctuation", L.slugify("Itan: Ore! (2026)"), "itan-ore-2026");
chk("an empty slug falls back", L.slugify(""), "film");
chk("an overlong slug is cut", L.slugify("a".repeat(120)).length <= 60, true);

/* drawtext is a quoting minefield, and a colon in a title breaks the filter. */
chk("a colon is escaped for drawtext", L.escapeDrawtext("Itan: Ore"), "Itan\\: Ore");
/* A straight quote is swapped for a typographic one rather than escaped, which
   sidesteps the quoting problem entirely and looks better in the title card. */
chk("a straight quote becomes a typographic one", L.escapeDrawtext("the 'end'"), "the \u2019end\u2019");
chk("a backslash is escaped for drawtext", L.escapeDrawtext("a\\b"), "a\\\\b");
chk("a percent is escaped for drawtext", L.escapeDrawtext("100%"), "100\\%");

/* ------------------------------------------------------------ the cost meter */

chk("the price table is dated", /^\d{4}-\d{2}-\d{2}$/.test(C.PRICE_DATE), true);
chk("the cheapest video is the flash model", C.VIDEO_PRICES[0].usdPerSecond <= 0.02, true);
chk("a price can be looked up by id", C.find("video", "wan-2.6-i2v-flash-720").usdPerSecond, 0.025);
chk("a price can be looked up by kind and id", C.find("image", "fal-flux-dev").usd, 0.025);
chk("an unknown id returns nothing", C.find("video", "nope"), null);
chk("the local voice costs nothing", C.find("voice", "ohun-local").usd, 0);

const shot = {
  seconds: 10,
  image: { priceId: "fal-flux-dev" },
  video: { priceId: "wan-2.6-i2v-flash-720" },
  line: { text: "Ẹ kú àárọ̀ ọmọ mi", language: "yo", voicePriceId: "ohun-local" },
};
const one = C.estimateShot(shot);
chk("a shot prices its image", one.image, 0.025);
chk("a shot prices its video by the second", one.video, 0.25);
chk("the local voice is free", one.voice, 0);
chk("the shot total adds up", Math.round(one.total * 1000) / 1000, 0.275);

const film = C.estimateFilm({ shots: [shot, shot, shot] });
chk("the film counts its shots", film.shots, 3);
chk("the film totals the shots", Math.round(film.total * 1000) / 1000, 0.825);
chk("the film totals the seconds", film.seconds, 30);
chk("the film prices per shot", film.rows.length, 3);
chk("the film reports a cost per minute", Math.round(film.perMinute * 1000) / 1000, 1.65);

/* A price nobody knows is reported as unknown, not quietly counted as free. */
const mystery = C.estimateFilm({ shots: [{ seconds: 5, video: { priceId: "some-model-nobody-priced" } }] });
chk("an unknown price is listed rather than ignored", mystery.unknown.length, 1);
/* The unknown video model contributes nothing and is named, while the picture
   falls back to the assumed default and is counted. Neither is hidden. */
chk("the unknown model is named in full", mystery.unknown[0], "video some-model-nobody-priced");
chk("an unknown price does not become free money", mystery.total, 0.025);
chk("the assumed default is declared", mystery.assumed.length, 1);
chk("a title card is not priced for footage it does not have",
  C.estimateShot({ kind: "title", seconds: 3 }).total, 0);

/* A hosted voice is priced per character, and Orinode quotes in naira. */
const hosted = C.estimateShot({
  seconds: 5, line: { text: "a".repeat(200), language: "yo", voicePriceId: "orinode" },
});
chk("a per character voice is priced by length", hosted.voice > 0, true);
chk("the naira rate is stated", C.NGN_PER_USD > 0, true);

chk("money reads as dollars", C.money(0.275), "$0.28");
chk("small money keeps its detail", C.money(0.0042), "$0.0042");
chk("free reads as free", C.money(0), "free");

/* ------------------------------------------------------------ the generators */

chk("three image providers are wired", P.forKind("image").length, 3);
chk("two video providers are wired", P.forKind("video").length, 2);
chk("four voice providers are wired", P.forKind("voice").length, 4);

/* The free paths have to be reachable with an empty config, or "you can start
   today with no account" is not true. */
const freeImages = P.forKind("image").filter(function (p) { return p.ready({}); });
chk("a picture provider works with no key at all", freeImages.length >= 1, true);
chk("the keyless picture provider is the free one", freeImages[0].id, "pollinations");
chk("the keyless picture provider declares its wait", freeImages[0].throttleSeconds > 0, true);
chk("the free picture provider asks for image bytes, not json", freeImages[0].expects, "image");
const freeVoices = P.forKind("voice").filter(function (p) { return p.ready({}); });
chk("a voice works with no key at all", freeVoices.length >= 1, true);
chk("the free voice has no Yoruba, which is why the local one exists",
  (freeVoices[0].languages || []).indexOf("yo"), -1);
chk("the free voice does have Nigerian English", (freeVoices[0].languages || []).indexOf("en-NG") >= 0, true);

/* The free picture request has to ask for a size the service actually serves. */
const pReq = P.pollinations.build({}, { prompt: "x", width: 1920, height: 1080 });
chk("the free picture request stays inside the free tier's ceiling", /width=1024/.test(pReq.url), true);
chk("it asks for extra height for the watermark strip", /height=616/.test(pReq.url), true);
chk("it knows the film size it is standing in for", pReq.targetWidth, 1920);
chk("a refusal is reported as a wait, not a failure", P.pollinations.parse(null,
  Buffer.from('{"error":{"message":"Free limit reached: 1 image every 45 seconds per IP. Retry after 7s"}}'),
  "application/json").retryAfterSeconds, 7);

const yoVoices = P.voicesFor("yo");
chk("Yoruba has hosted voices", yoVoices.length >= 2, true);
chk("one of them clones", yoVoices.some(function (v) { return v.cloning; }), true);
chk("the cloning one is PlotWeaver", yoVoices.filter(function (v) { return v.cloning; })[0].id, "plotweaver");
chk("a language nobody voices returns nothing", P.voicesFor("fr").length, 0);

const cfgAll = { FAL_KEY: "k", REPLICATE_API_TOKEN: "r", PLOTWEAVER_API_KEY: "p" };
const desc = P.describe(cfgAll);
chk("a configured provider reports ready", desc.providers["fal-image"].ready, true);
chk("an unconfigured provider names the key it needs", P.describe({}).providers["fal-image"].needs[0], "FAL_KEY");
chk("describe lists who speaks Yoruba", desc.voiceFor.yo.length >= 2, true);

const img = P.falImage.build(cfgAll, { prompt: "a market at dawn", aspect: "16:9" });
chk("the fal image url names the model", img.url, "https://fal.run/fal-ai/flux/dev");
chk("the fal key goes in the Authorization header", img.init.headers.Authorization, "Key k");
chk("a landscape aspect maps to a size fal knows", /landscape_16_9/.test(img.init.body), true);

const rimg = P.replicateImage.build(cfgAll, { prompt: "x" });
chk("replicate uses its models endpoint", /api\.replicate\.com\/v1\/models\//.test(rimg.url), true);
chk("replicate waits for the result", rimg.init.headers.Prefer, "wait");
chk("the replicate token is a bearer token", rimg.init.headers.Authorization, "Bearer r");

const vid = P.falVideo.build(cfgAll, { imageUrl: "https://x/a.jpg", motion: "slow push in", seconds: 5 });
chk("the video body carries the image", /https:\/\/x\/a\.jpg/.test(vid.init.body), true);
chk("the video body carries the motion", /slow push in/.test(vid.init.body), true);
chk("the video duration is sent as a string", /"duration":"5"/.test(vid.init.body), true);

const wv = P.plotweaver.build(cfgAll, { text: "Ẹ kú àárọ̀", language: "yo", voiceId: "aderonke" });
chk("PlotWeaver takes the text", /Ẹ kú àárọ̀/.test(wv.init.body), true);
chk("PlotWeaver is told the language", /"language":"yo"/.test(wv.init.body), true);
chk("PlotWeaver expects audio back", wv.expects, "audio");

/* Parsing. The audio providers answer with bytes, and an error comes back as
   JSON even though the endpoint normally returns audio. */
const okAudio = P.plotweaver.parse(null, Buffer.alloc(5000), "audio/wav");
chk("audio bytes parse as a success", okAudio.ok, true);
const badAudio = P.plotweaver.parse(null, Buffer.from('{"error":"bad voice"}'), "application/json");
chk("a json error is reported as an error", badAudio.ok, false);
chk("the error text is carried through", /bad voice/.test(badAudio.error), true);
const emptyAudio = P.plotweaver.parse(null, Buffer.alloc(4), "audio/wav");
chk("a stub response is treated as no audio", emptyAudio.ok, false);

chk("fal images parse", P.falImage.parse({ images: [{ url: "https://x/i.jpg" }] }).url, "https://x/i.jpg");
chk("fal videos parse", P.falVideo.parse({ video: { url: "https://x/v.mp4" } }).url, "https://x/v.mp4");
chk("a bare string output parses", P.replicateImage.parse({ output: "https://x/i.jpg" }).url, "https://x/i.jpg");
chk("an array output parses", P.replicateVideo.parse({ output: ["https://x/v.mp4"] }).url, "https://x/v.mp4");
chk("a failed prediction is an error", P.replicateVideo.parse({ status: "failed", error: "oom" }).ok, false);
chk("a missing url is an error", P.falImage.parse({}).ok, false);

/* ------------------------------------------------------------ the honesty rule */

chk("ElevenLabs is not among the voices", P.forKind("voice").some(function (p) { return /eleven/i.test(p.id + p.label); }), false);
chk("every voice provider declares what it clones", P.forKind("voice").every(function (p) { return typeof p.cloningNote === "string"; }), true);

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
