"""Speech for the languages the local Yoruba voice does not cover.

This wraps edge-tts, which needs no key and no account. It has no Yoruba, no
Hausa and no Igbo, so it is offered only for what it actually has: Nigerian
English, Swahili, Amharic and the big international languages. The studio says
which voice speaks which language rather than offering one that cannot.

Output is always a mono WAV at 22050 Hz, so the rest of the pipeline does not
have to care that edge-tts hands back MP3.

    python edge_say.py --text "Good morning" --voice en-NG-EzinneNeural --out a.wav
"""

import argparse
import asyncio
import os
import subprocess
import sys
import tempfile

import edge_tts


async def synth(text, voice, rate, out_wav):
    tmp = os.path.join(tempfile.gettempdir(), "wazobia_edge_%d.mp3" % os.getpid())
    kwargs = {}
    if rate:
        kwargs["rate"] = rate
    await edge_tts.Communicate(text, voice, **kwargs).save(tmp)
    if not os.path.exists(tmp) or os.path.getsize(tmp) < 400:
        raise SystemExit("edge-tts returned nothing for voice " + voice)
    r = subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", tmp, "-ar", "22050", "-ac", "1", "-c:a", "pcm_s16le", out_wav],
        capture_output=True, text=True)
    try:
        os.remove(tmp)
    except OSError:
        pass
    if r.returncode != 0:
        raise SystemExit("ffmpeg could not convert the speech: " + r.stderr[-300:])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--text", required=True)
    ap.add_argument("--voice", default="en-NG-EzinneNeural")
    ap.add_argument("--out", required=True)
    ap.add_argument("--rate", default=None, help="for example +10% or -15%")
    args = ap.parse_args()
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    try:
        asyncio.run(synth(args.text, args.voice, args.rate, args.out))
    except Exception as e:
        print("edge-tts failed: %s" % e, file=sys.stderr)
        raise SystemExit(1)
    print(args.out)


if __name__ == "__main__":
    main()
