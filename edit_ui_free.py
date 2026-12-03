"""Wire the free path into the studio UI: real pictures, real motion, the clone.

Loud asserts on every anchor, so a missed one fails instead of shipping a
half-applied change.
"""
import io
import os

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(HERE, "index.html")
s = io.open(P, encoding="utf-8").read()


def rep(a, b, n=1):
    global s
    assert a in s, "ANCHOR MISSING: " + a[:90]
    s = s.replace(a, b, n)


def rep_all(a, b):
    global s
    assert a in s, "ANCHOR MISSING: " + a[:90]
    s = s.replace(a, b)


# ---------------------------------------------------------------- state
rep("""  busy: {}, health: null, prices: null, langs: null, report: null, err: null,
  chosen: { provider: null, video: null, voice: null },
};""",
    """  busy: {}, health: null, prices: null, langs: null, report: null, err: null,
  chosen: { provider: null, video: null, voice: null },
  samples: [], sample: null, cloneTarget: null, queue: null,
};""")

# ---------------------------------------------------------------- api attaches the body
rep("""  const j = await r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; });
  if (!r.ok && j && j.error) throw new Error(j.error);
  return j;
}""",
    """  const j = await r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; });
  if (!r.ok && j && j.error) {
    /* Keep the whole body on the error. The free picture service answers a
       refusal with how many seconds to wait, and that is the useful part. */
    const e = new Error(j.error);
    e.body = j;
    e.status = r.status;
    throw e;
  }
  return j;
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* The free picture service allows one image every 45 seconds per address. That
   is a schedule, not a failure, so wait it out and show the wait rather than
   handing the user an error they can do nothing with. */
async function pictureFor(shot, tries) {
  const max = tries || 4;
  for (let i = 0; i < max; i++) {
    try {
      return await api("/image", { shotId: shot.id, prompt: shot.prompt || "a film still",
        width: S.film.width, height: S.film.height });
    } catch (e) {
      const wait = (e.body && e.body.retryAfterSeconds) || 0;
      if (!wait || i === max - 1) throw e;
      for (let t = Math.ceil(wait); t > 0; t--) {
        busy(shot.id, "free tier, waiting " + t + "s");
        await sleep(1000);
      }
    }
  }
  throw new Error("the free picture service kept refusing");
}""")

# ---------------------------------------------------------------- status strip
rep("""    img ? '<span class="pill ok">images ready</span>' : '<span class="pill plain">images need a key</span>',
    vid ? '<span class="pill ok">video ready</span>' : '<span class="pill plain">video needs a key</span>',""",
    """    h.free && h.free.images ? '<span class="pill ok">pictures free, one every 45s</span>' : "",
    h.free ? '<span class="pill ok">motion free</span>' : "",
    h.free && h.free.clone ? '<span class="pill ok">clone free</span>' : "",
    img && !h.free ? '<span class="pill ok">images ready</span>' : "",
    vid ? '<span class="pill ok">video ready</span>' : '<span class="pill plain">paid motion needs a key</span>',""")

# ---------------------------------------------------------------- rail: the clone card
rep("""  <div class="card">
    <h3>How this fits together</h3>""",
    """  <div class="card">
    <h3>Put a voice you have onto these words</h3>
    <p class="hint">Cloning moves who is speaking, not what tone they said. The tone comes from Ohùn, so Yoruba
    stays correct and only the timbre and register change. Runs here, costs nothing.</p>
    ${S.samples.length ? `
    <label class="f"><span>A voice sample on this machine</span>
      <select id="cl-sample">${S.samples.map(function (x) {
        return '<option value="' + esc(x.path) + '"' + (S.sample === x.path ? " selected" : "") + ">" +
          esc(x.name) + " (" + x.folder + ", about " + x.approxSeconds + "s)</option>"; }).join("")}
      </select></label>
    <label class="f"><span>Apply it to</span>
      <select id="cl-shot">${spokenShots().map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(x.id) + " · " + esc(((x.line || {}).text || "").slice(0, 30)) + "</option>"; }).join("") ||
        '<option value="">no spoken line yet</option>'}
      </select></label>
    <div class="acts"><button class="go" id="cl-run"${spokenShots().length ? "" : " disabled"}>Clone it</button>
    <button id="cl-all"${spokenShots().length ? "" : " disabled"}>Clone every line</button></div>`
    : '<p class="note">No voice samples found on this machine yet. Any recording will do: five seconds of clear speech is enough.</p>'}
    <div id="cl-out"></div>
  </div>

  <div class="card">
    <h3>How this fits together</h3>""")

# ---------------------------------------------------------------- rail handlers
rep("""  el("yo-restore").onclick = function () { yoruba("restore"); };
  el("yo-say").onclick = function () { yoruba("say"); };
}""",
    """  el("yo-restore").onclick = function () { yoruba("restore"); };
  el("yo-say").onclick = function () { yoruba("say"); };
  const cs = el("cl-sample"), ct = el("cl-shot");
  if (cs) cs.onchange = function () { S.sample = cs.value; save(); };
  if (ct) ct.onchange = function () { S.cloneTarget = ct.value; save(); };
  const cr = el("cl-run");
  if (cr) cr.onclick = function () { cloneOne(el("cl-shot").value, el("cl-sample").value); };
  const ca = el("cl-all");
  if (ca) ca.onclick = function () { cloneAll(); };
}

/* The cuts that actually have a spoken line, which is what a clone needs. */
function spokenShots() {
  return S.shots.filter(function (s) { return s.line && s.line.audioPath && s.line.text; });
}""")

# ---------------------------------------------------------------- board buttons
rep("""    <div style="margin-left:auto" class="acts">
      <button id="b-add">Add a cut</button>
      <button id="b-sample">Load the sample</button>
      <button id="b-clear">Clear</button>
    </div>""",
    """    <div style="margin-left:auto" class="acts">
      <button id="b-all-pics">Make every picture</button>
      <button id="b-add">Add a cut</button>
      <button id="b-sample">Load the sample</button>
      <button id="b-clear">Clear</button>
    </div>""")

rep("""  el("b-add").onclick = function () {""",
    """  el("b-all-pics").onclick = function () { makeEveryPicture(); };
  el("b-add").onclick = function () {""")

# ---------------------------------------------------------------- the per shot buttons
rep("""    if (q("img")) q("img").onclick = function () { act(s.id, "image"); };
    if (q("clip")) q("clip").onclick = function () { act(s.id, "video"); };""",
    """    if (q("img")) q("img").onclick = function () { act(s.id, "image"); };
    if (q("clip")) q("clip").onclick = function () { act(s.id, "video"); };
    if (q("card")) q("card").onclick = function () { act(s.id, "card"); };""")

rep("""        <button id="img-${s.id}">Picture</button>
        <button id="clip-${s.id}">Clip</button>""",
    """        <button id="img-${s.id}">Picture</button>
        <button id="clip-${s.id}"${s.image && s.image.path ? "" : " disabled"}>Move it</button>
        <button id="card-${s.id}" class="ghost">Card</button>""")

# ---------------------------------------------------------------- act: the free paths
rep("""    if (what === "image") {
      busy(id, "making the picture");
      const r = await api("/stub", { shotId: id, kind: "image", label: s.prompt ? s.prompt.slice(0, 28) : id,
        sub: s.kind, colour: s.colour, width: S.film.width, height: S.film.height });
      s.image = { path: r.path, provider: r.provider };
    }
    if (what === "video") {
      busy(id, "making the clip");
      const r = await api("/stub", { shotId: id, kind: "video", label: s.prompt ? s.prompt.slice(0, 28) : id,
        colour: s.colour, seconds: Number(s.seconds) || 5, fps: S.film.fps, width: S.film.width, height: S.film.height });
      s.video = { path: r.path, provider: r.provider, seconds: r.seconds };
    }""",
    """    if (what === "card") {
      busy(id, "making a card");
      const r = await api("/stub", { shotId: id, kind: "image", label: s.prompt ? s.prompt.slice(0, 28) : id,
        sub: s.kind, colour: s.colour, width: S.film.width, height: S.film.height });
      s.image = { path: r.path, provider: r.provider, label: "Placeholder card" };
    }
    if (what === "image") {
      busy(id, "asking for a picture");
      const r = await pictureFor(s);
      s.image = { path: r.path, provider: r.provider, label: r.providerLabel, note: r.note };
    }
    if (what === "video") {
      if (!s.image || !s.image.path) throw new Error("make the picture first, then the move");
      busy(id, "moving the still");
      const r = await api("/motion", { shotId: id, imagePath: s.image.path, seconds: Number(s.seconds) || 5,
        fps: S.film.fps, width: S.film.width, height: S.film.height, motion: s.motion || s.prompt });
      s.video = { path: r.path, provider: r.provider, seconds: r.seconds, move: r.move, moveNote: r.moveNote };
    }""")

# ---------------------------------------------------------------- make every picture
rep("""async function assemble() {""",
    """/* Every picture in one go, paced around the free tier's window. This is the
   button that makes the free path practical: leave it running, come back to a
   storyboard full of pictures. */
async function makeEveryPicture() {
  const need = S.shots.filter(function (s) { return !(s.image && s.image.path); });
  if (!need.length) { S.err = "every cut already has a picture"; renderBoard(); return; }
  S.queue = { done: 0, total: need.length };
  for (const s of need) {
    try {
      const r = await pictureFor(s);
      s.image = { path: r.path, provider: r.provider, label: r.providerLabel, note: r.note };
      S.queue.done++;
      save();
    } catch (e) { S.err = "picture for " + s.id + ": " + e.message; break; }
  }
  S.queue = null;
  render();
}

/* Clone a line, or every line, onto the chosen voice. */
async function cloneOne(shotId, samplePath) {
  const s = S.shots.filter(function (x) { return x.id === shotId; })[0];
  const out = el("cl-out");
  if (!s || !s.line || !s.line.audioPath) { if (out) out.innerHTML = '<p class="note warn">that cut has no spoken line yet</p>'; return; }
  if (!samplePath) { if (out) out.innerHTML = '<p class="note warn">pick a voice sample</p>'; return; }
  if (out) out.innerHTML = '<p class="note">converting, a few seconds</p>';
  busy(shotId, "cloning the voice");
  try {
    const r = await api("/clone", { shotId: shotId, sourcePath: s.line.audioPath, targetPath: samplePath });
    s.line = Object.assign({}, s.line, { clonedPath: r.path, cloneImprovement: r.improvementPercent,
      cloneNote: r.summary });
    save(); unbusy(shotId);
    if (out) out.innerHTML = '<p class="note ok">' + esc(r.summary) + '</p>' +
      '<audio controls src="/file?path=' + encodeURIComponent(r.path) + '" style="width:100%"></audio>';
  } catch (e) {
    unbusy(shotId);
    if (out) out.innerHTML = '<p class="note warn">' + esc(e.message) + '</p>';
  }
}

async function cloneAll() {
  const sample = el("cl-sample") && el("cl-sample").value;
  const list = spokenShots();
  for (const s of list) await cloneOne(s.id, sample);
  render();
}

async function assemble() {""")

# ---------------------------------------------------------------- shot row: show the clone
rep("""      ${s.line && s.line.voiceNote ? '<p class="note">' + esc(s.line.voiceNote) + "</p>" : ""}""",
    """      ${s.line && s.line.voiceNote ? '<p class="note">' + esc(s.line.voiceNote) + "</p>" : ""}
      ${s.line && s.line.cloneNote ? '<p class="note ok">cloned: ' + esc(s.line.cloneNote) + "</p>" : ""}
      ${s.image && s.image.note ? '<p class="note">' + esc(s.image.note) + "</p>" : ""}
      ${s.video && s.video.moveNote ? '<p class="note">camera: ' + esc(s.video.moveNote) + "</p>" : ""}""")

# ---------------------------------------------------------------- preview: the clone audio
rep("""  if (s.line && s.line.audioPath) preview.push('<audio src="/file?path=' + encodeURIComponent(s.line.audioPath) + '" controls></audio>');""",
    """  if (s.line && s.line.audioPath) preview.push('<audio src="/file?path=' + encodeURIComponent(s.line.audioPath) + '" controls></audio>');
  if (s.line && s.line.clonedPath) preview.push('<audio src="/file?path=' + encodeURIComponent(s.line.clonedPath) + '" controls title="cloned"></audio>');""")

# ---------------------------------------------------------------- boot: samples
rep("""    const [h, p, l] = await Promise.all([api("/health"), api("/prices"), api("/languages")]);
    S.health = h; S.prices = p; S.langs = l.languages;""",
    """    const [h, p, l, sm] = await Promise.all([api("/health"), api("/prices"), api("/languages"), api("/samples")]);
    S.health = h; S.prices = p; S.langs = l.languages;
    S.samples = (sm && sm.samples) || [];
    if (S.samples.length && !S.sample) S.sample = S.samples[0].path;""")

io.open(P, "w", encoding="utf-8").write(s)
print("index.html wired, %d bytes" % len(s))
