"""Rebuild the no-key film from the assets already on disk, and deliver it.

The first free film was overwritten by a later test film that shared its title,
which is now fixed. This re-cuts it from the pictures, clips and voices that are
still in out/assets, so no picture has to be generated again.
"""
import json
import os
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8790"
A = "C:/Users/elled/wazobia/out/assets"


def post(path, body, timeout=900):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                headers={"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=timeout))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode("utf-8", "replace"))


def has(p):
    return os.path.exists(p.replace("/", os.sep))


FILM = {"title": "Ìtàn Ọ̀rẹ́", "slug": "itan-ore-free", "width": 1280, "height": 720,
        "fps": 25, "subtitleFont": "Arial", "subtitleSize": 20, "lufs": -14}

SHOTS = [
    {"id": "f1", "kind": "title", "seconds": 3, "prompt": "Ìtàn Ọ̀rẹ́", "motion": "",
     "line": {"text": "", "language": "yo", "english": ""}},
    {"id": "f2", "kind": "shot", "seconds": 6, "motion": "slow push in",
     "prompt": "a woman in a green wrapper at a Lagos bus stop before dawn, cinematic, shallow depth of field",
     "line": {"text": "Ẹ kú àárọ̀ ọmọ mi", "language": "yo", "english": "Good morning my child",
              "voicePriceId": "ohun-local"}},
    {"id": "f3", "kind": "shot", "seconds": 6, "motion": "pan right",
     "prompt": "hands counting naira notes at a market stall, warm morning light, close up",
     "line": {"text": "Owó tí mo fi ra ọjà", "language": "yo", "english": "The money I bought goods with",
              "voicePriceId": "ohun-local"}},
    {"id": "f4", "kind": "end", "seconds": 3, "prompt": "End card", "motion": "",
     "line": {"text": "", "language": "yo", "english": ""}},
]

missing = []
for s in SHOTS:
    img = "%s/%s-image.png" % (A, s["id"])
    clip = "%s/%s-clip.mp4" % (A, s["id"])
    voice = "%s/%s-voice.wav" % (A, s["id"])
    clone = "%s/%s-cloned.wav" % (A, s["id"])
    if has(img):
        s["image"] = {"path": img, "provider": "pollinations"}
    else:
        missing.append(img)
    if has(clip):
        s["video"] = {"path": clip, "provider": "local-motion", "seconds": s["seconds"]}
    else:
        missing.append(clip)
    if s["line"]["text"]:
        # Prefer the cloned take if the free run produced one, since that is the
        # more interesting thing to listen to.
        take = clone if has(clone) else voice
        if has(take):
            s["line"]["audioPath"] = take
        else:
            missing.append(take)

print("assets missing:", missing if missing else "none, all four cuts are on disk")

r = post("/assemble", {"project": {"film": FILM, "shots": SHOTS}})
if not r.get("ok"):
    print("FAILED:", str(r.get("error"))[:400])
    raise SystemExit(1)

print("output:      ", r["output"])
print("running time: %.2fs" % r["seconds"])
print("size:         %.2f MB" % (r["sizeBytes"] / 1048576))
print("loudness:     %.1f LUFS (target %s)" % (r["measuredLufs"], FILM["lufs"]))
print("subtitles:   ", r["srt"])
print("missing cuts:", r.get("missingShots") or "none")
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "_film_path.txt"), "w") as f:
    f.write(r["output"])
