"""Voice conversion for Wa-Zo-Bia: put one person's timbre onto another's words.

The idea, and why it is the right one for Yoruba.

Cloning transfers WHO is speaking, not WHICH TONE they said. Identity and
intonation are separate layers of speech. A hosted clone reads Yoruba with the
wrong tones because it has learned the timbre but not the tone system. This
script does the opposite: it takes the intonation from a source that already has
the tone right, and swaps in the timbre from a sample of the person you want.

    source  = Ohùn speaking Yoruba, tone correct, wrong voice
    target  = five seconds of the person you want
    output  = that person speaking that line, tone contour untouched

How it works, in the classic pre-neural way, using WORLD:

    analyse both sides into F0, spectral envelope and aperiodicity
    take the source's F0 contour and keep it, scaled into the target's register
    replace the source's spectral envelope with the target's, frame by frame,
      choosing the target frame whose envelope shape is closest
    synthesise

That is a vector-quantisation voice conversion. It is not a neural clone and it
does not pretend to be one. What it does have is tone that survives, because
nothing in the pipeline touches the F0 contour except a single register shift.

    python voiceconv.py --source in.wav --target them.wav --out out.wav
    python voiceconv.py --source in.wav --target them.wav --out out.wav --report r.json
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import pyworld
import soundfile as sf

SR = 22050
FRAME_PERIOD = 5.0


_TMP_N = [0]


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
    return x / peak * 0.9


def aperiodicity(x, f0, t, sr=SR):
    """The aperiodicity, whatever this build of pyworld calls it.

    WORLD's aperiodicity estimator has been named several things across versions
    and bindings: diatrack in the original toolkit, d4c here, and
    code_aperiodicity underneath. Ask for what is actually there rather than
    assuming, because the failure is an AttributeError at run time on a machine
    that otherwise looks fine.
    """
    for name in ("d4c", "diatrack", "code_aperiodicity"):
        fn = getattr(pyworld, name, None)
        if fn is not None:
            try:
                return fn(x, f0, t, sr)
            except TypeError:
                return fn(x, f0, t, sr, None)
    raise SystemExit("this build of pyworld has no aperiodicity estimator I know of")


def analyse(x, sr=SR):
    f0, t = pyworld.dio(x, sr, frame_period=FRAME_PERIOD)
    f0 = pyworld.stonemask(x, f0, t, sr)
    sp = pyworld.cheaptrick(x, f0, t, sr)
    ap = aperiodicity(x, f0, t, sr)
    return f0, t, sp, ap


def log_envelope(sp):
    """Log magnitude, with the per frame level removed, so what is left is shape.

    The level is the mean across frequency. Keeping it separate means the output
    can take the target's formant shape while keeping the source's frame energy,
    which is what stops the result from sounding re-levelled and pumping.
    """
    lg = np.log(np.maximum(sp, 1e-10))
    level = lg.mean(axis=1, keepdims=True)
    return lg - level, level


def voiced_mask(f0):
    return f0 > 0


def trim_long(x, sr=SR, max_seconds=240.0, chunks=8):
    """Keep a long recording from being analysed in full.

    A nine minute sample of speech is not better than a four minute one for
    timbre, and it is far worse for memory: the first version of this tried to
    build a distance matrix against every voiced frame of a nine minute file and
    asked for 83 GB. Take evenly spaced chunks rather than the opening, so a long
    recording with several moods or several speakers still contributes variety.
    """
    maxn = int(max_seconds * sr)
    if len(x) <= maxn:
        return x, False
    chunk = maxn // chunks
    step = max(1, (len(x) - chunk) // (chunks - 1))
    parts = [x[i * step:i * step + chunk] for i in range(chunks)]
    return np.concatenate(parts), True


def codebook(frames, most=512):
    """The target's envelope repertoire, capped.

    A few hundred representative frames is plenty to describe a voice, and the
    cap is what keeps the matching step small. Evenly spaced rather than random,
    so the same sample always gives the same result.
    """
    if len(frames) <= most:
        return frames
    idx = np.linspace(0, len(frames) - 1, most).astype(int)
    return frames[idx]


def nearest(source_frames, book):
    """Index of the closest book entry for each source frame.

    Looped over the source frames rather than done as one broadcast, because the
    broadcast is the thing that allocates the 83 GB. This way the largest array
    that exists is one frame against the book, which is nothing, and the whole
    thing is a few tens of millions of float32 operations either way.
    """
    sf = source_frames.astype(np.float32)
    bk = book.astype(np.float32)
    pick = np.empty(len(sf), dtype=np.int64)
    for i in range(len(sf)):
        d = ((bk - sf[i]) ** 2).sum(axis=1)
        pick[i] = int(d.argmin())
    return pick


def convert(source, target, pitch=1.0, timbre=1.0):
    target, trimmed = trim_long(target)
    f0_s, t_s, sp_s, ap_s = analyse(source)
    f0_t, t_t, sp_t, ap_t = analyse(target)

    n_s, _ = log_envelope(sp_s)
    n_t, level_t = log_envelope(sp_t)

    v_s, v_t = voiced_mask(f0_s), voiced_mask(f0_t)
    if not v_t.any():
        raise SystemExit("the target sample has no voiced speech in it; give me somebody talking")
    if not v_s.any():
        raise SystemExit("the source has no voiced speech in it")

    # The target's envelope codebook, capped, then the closest entry per source
    # frame. A plain nearest neighbour over log spectral distance.
    book = codebook(n_t[v_t])
    pick = nearest(n_s, book)
    shape_out = book[pick]

    # Blend the target's shape in, keeping the source's own where asked.
    shape = (1.0 - timbre) * n_s + timbre * shape_out

    _, level_s = log_envelope(sp_s)
    sp_out = np.exp(shape + level_s)

    # The tone contour. This is the part that must not be invented: only a single
    # register shift, so the shape of the contour, which is what carries Yoruba
    # tone, comes through untouched.
    med_s = np.median(f0_s[v_s])
    med_t = np.median(f0_t[v_t])
    ratio = 1.0 + pitch * ((med_t / med_s) - 1.0)
    f0_out = f0_s * ratio
    f0_out[~v_s] = 0.0

    y = pyworld.synthesize(f0_out, np.ascontiguousarray(sp_out), ap_s, SR, frame_period=FRAME_PERIOD)
    y = np.asarray(y, dtype=np.float64)
    peak = np.max(np.abs(y)) or 1.0
    y = y / peak * 0.92

    report = {
        "source_seconds": round(len(source) / SR, 3),
        "target_seconds": round(len(target) / SR, 3),
        "target_was_trimmed": bool(trimmed),
        "codebook_frames": int(len(book)),
        "frames_source": int(len(f0_s)),
        "frames_target": int(len(f0_t)),
        "voiced_source": int(v_s.sum()),
        "voiced_target": int(v_t.sum()),
        "source_median_f0": round(float(med_s), 2),
        "target_median_f0": round(float(med_t), 2),
        "register_ratio": round(float(ratio), 4),
        "pitch_shift_semitones": round(float(12 * np.log2(ratio)), 2),
        "timbre_blend": timbre,
    }

    # Did it actually move? Measure the average envelope of the output against
    # the target's and the source's. Closer to the target means the swap landed.
    sp_y = pyworld.cheaptrick(y, f0_out, t_s, SR)
    ny, _ = log_envelope(sp_y)
    avg = lambda a: a.mean(axis=0)
    lsd = lambda a, b: float(np.sqrt(((avg(a) - avg(b)) ** 2).mean()))
    d_source = lsd(n_s[v_s], n_t[v_t])
    d_output = lsd(ny[v_s], n_t[v_t])
    report["distance_source_to_target"] = round(d_source, 4)
    report["distance_output_to_target"] = round(d_output, 4)
    report["closer_to_target"] = bool(d_output < d_source)
    report["improvement_percent"] = round(float((1 - d_output / d_source) * 100), 1) if d_source else 0.0
    return y, report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="the speech with the right intonation")
    ap.add_argument("--target", required=True, help="a sample of the person to sound like")
    ap.add_argument("--out", required=True)
    ap.add_argument("--pitch", type=float, default=1.0, help="1 moves the register fully to the target, 0 leaves it")
    ap.add_argument("--timbre", type=float, default=1.0, help="1 takes the target's timbre fully, 0 leaves it")
    ap.add_argument("--report", default=None)
    args = ap.parse_args()

    src = load_mono(args.source)
    tgt = load_mono(args.target)
    if len(tgt) < SR // 2:
        raise SystemExit("the target sample is under half a second; give me at least five")

    y, report = convert(src, tgt, pitch=args.pitch, timbre=args.timbre)
    sf.write(args.out, y, SR, subtype="PCM_16")
    report["out"] = args.out
    report["out_seconds"] = round(len(y) / SR, 3)

    if args.report:
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
