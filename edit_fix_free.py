"""Three fixes found by running the free path end to end.

1. The camera moves that used a `d` variable silently failed, because zoompan
   has no `d`. Half the moves produced no footage at all.
2. The assembly threw when a cut had no footage, instead of making the film with
   a labelled card in its place.
3. soundfile cannot read m4a, and a producer's voice sample is as likely to be a
   phone recording as a WAV.
"""
import io
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name):
    return io.open(os.path.join(HERE, name), encoding="utf-8").read()


def save(name, s):
    io.open(os.path.join(HERE, name), "w", encoding="utf-8").write(s)


def rep(s, a, b, label):
    assert a in s, "ANCHOR MISSING in %s: %s" % (label, a[:90])
    return s.replace(a, b, 1)


# ------------------------------------------------------- 1. the camera moves
L = load("server/local.js")
L = rep(L, """   Each one is a zoompan expression pair: z for the zoom, x and y for where the
   window sits. `on` is the output frame number and `d` is the total, which is
   how the move is spread across the shot. */""",
        """   Each one is a zoompan expression pair: z for the zoom, x and y for where the
   window sits, spread across the shot using `on`, the output frame number.

   F is replaced with the shot's frame count before the filter is built. It used
   to say `d`, which reads like the duration and is not a variable zoompan has.
   Every move that used it therefore failed to parse, and those shots came out
   with no footage at all: a silent failure that only shows up when you look at
   the film. The count is known when the shot is built, so it is written in. */""", "local.js comment")
L = rep(L, 'x: "(iw-iw/zoom)*(on/max(d-1,1))"', 'x: "(iw-iw/zoom)*(on/max(F-1,1))"', "panRight")
L = rep(L, 'x: "(iw-iw/zoom)*(1-on/max(d-1,1))"', 'x: "(iw-iw/zoom)*(1-on/max(F-1,1))"', "panLeft")
L = rep(L, 'y: "(ih-ih/zoom)*(on/max(d-1,1))"', 'y: "(ih-ih/zoom)*(on/max(F-1,1))"', "tilt")
L = rep(L, 'x: "(iw-iw/zoom)*(on/max(d-1,1))", y: "ih/2-(ih/zoom/2)", note: "drift and push"',
        'x: "(iw-iw/zoom)*(on/max(F-1,1))", y: "ih/2-(ih/zoom/2)", note: "drift and push"', "drift")
L = rep(L, """  const name = MOVES[o.move] ? o.move : moveFor(o.move || o.prompt);
  const m = MOVES[name];
  const frames = Math.max(2, Math.round(seconds * fps));""",
        """  const name = MOVES[o.move] ? o.move : moveFor(o.move || o.prompt);
  const m = MOVES[name];
  const frames = Math.max(2, Math.round(seconds * fps));
  /* The move expressions need the frame count, and zoompan will not give it to
     them. Write it in. */
  const at = function (e) { return String(e).replace(/\\bF\\b/g, String(frames)); };""", "motion F")
L = rep(L, """    "zoompan=z='" + m.z + "':x='" + m.x + "':y='" + m.y + "':d=" + frames + ":s=" + w + "x" + h + ":fps=" + fps,""",
        """    "zoompan=z='" + at(m.z) + "':x='" + at(m.x) + "':y='" + at(m.y) + "':d=" + frames + ":s=" + w + "x" + h + ":fps=" + fps,""", "zoompan line")
save("server/local.js", L)

# ------------------------------------------------------- 2. the film always assembles
A = load("server/assemble.js")
A = rep(A, """    } else {
      if (!seg.videoPath || !fs.existsSync(seg.videoPath)) {
        throw new Error("shot " + seg.id + " has no video file to assemble");
      }
      await run("ffmpeg", normalizeArgs(seg.videoPath, vOut, seg, plan));
    }""",
        """    } else if (!seg.videoPath || !fs.existsSync(seg.videoPath)) {
      /* No footage for this cut. Do not refuse to make the film: put a labelled
         card where the shot goes, say so in the report, and let the rest of it
         come together. A film with a gap you can see is more useful than an
         error, and it is how you find out which shots are still missing. */
      missing.push(seg.id);
      seg.cardText = "no footage yet\\n" + seg.id;
      await run("ffmpeg", cardArgs(seg, vOut, plan, project));
    } else {
      await run("ffmpeg", normalizeArgs(seg.videoPath, vOut, seg, plan));
    }""", "assemble fallback")
A = rep(A, """  const text = L.escapeDrawtext(seg.text || (seg.kind === "title" ? (project.title || "") : ""));""",
        """  const text = L.escapeDrawtext(seg.cardText || seg.text || (seg.kind === "title" ? (project.title || "") : ""));""", "cardArgs text")
A = rep(A, """    await run("ffmpeg", audioArgs(seg, aOut, plan));
    videoFiles.push(vOut);
    audioFiles.push(aOut);
  }""",
        """    await run("ffmpeg", audioArgs(seg, aOut, plan));
    videoFiles.push(vOut);
    audioFiles.push(aOut);
  }
  if (missing.length) log("Cuts with no footage, filled with a card: " + missing.join(", "));""", "missing log")
save("server/assemble.js", A)

# ------------------------------------------------------- 3. read any audio
V = load("server/voiceconv.py")
V = rep(V, """import argparse
import json
import sys

import numpy as np
import pyworld
import soundfile as sf""",
        """import argparse
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import pyworld
import soundfile as sf""", "imports")
V = rep(V, '''def load_mono(path, sr=SR):
    x, file_sr = sf.read(path, dtype="float64", always_2d=True)
    x = x.mean(axis=1)
    if file_sr != sr:
        # Linear resample. Good enough here: WORLD re-estimates everything anyway.
        n = int(round(len(x) * sr / file_sr))
        x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x)
    x = np.ascontiguousarray(x, dtype=np.float64)
    peak = np.max(np.abs(x)) or 1.0
    return x / peak * 0.9''',
        '''_TMP_N = [0]


def load_mono(path, sr=SR):
    """Read any audio the machine has, by asking ffmpeg for a WAV first.

    soundfile cannot read m4a or aac, and a producer's voice sample is at least
    as likely to be a phone recording as it is a WAV. The first version of this
    read the file directly and worked on the sample that happened to be a WAV,
    then failed on the next one, which was an m4a. Everything goes through
    ffmpeg, which reads everything, and comes out as the mono 22050 the rest of
    this expects.
    """
    _TMP_N[0] += 1
    tmp = os.path.join(tempfile.gettempdir(), "wazobia_conv_%d_%d.wav" % (os.getpid(), _TMP_N[0]))
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", path,
                        "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", tmp],
                       capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(tmp):
        raise SystemExit("could not read the audio at %s: %s" % (path, (r.stderr or "")[-200:]))
    x, _ = sf.read(tmp, dtype="float64", always_2d=True)
    try:
        os.remove(tmp)
    except OSError:
        pass
    x = x.mean(axis=1)
    x = np.ascontiguousarray(x, dtype=np.float64)
    peak = np.max(np.abs(x)) or 1.0
    return x / peak * 0.9''', "load_mono")
save("server/voiceconv.py", V)

print("all three fixes applied")
