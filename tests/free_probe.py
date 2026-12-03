"""Drive the free pipeline through the studio's own API and report what happened.

Run with the studio server up:
    python tests/free_probe.py
"""
import json
import os
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8790"
HERE = os.path.dirname(os.path.abspath(__file__))


def post(path, body, timeout=600):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                headers={"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=timeout))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode("utf-8", "replace"))


def get(path, timeout=120):
    return json.load(urllib.request.urlopen(BASE + path, timeout=timeout))


print("=== what needs no key ===")
h = get("/health")
print("images ready:", h["images"], "| video ready:", h["video"])
for k, v in h["free"].items():
    print("  %-12s %s" % (k, v))

print("\n=== voice samples already on this machine ===")
s = get("/samples")
for row in s["samples"][:8]:
    print("  %-46s %-20s ~%ss" % (row["name"], row["folder"], row["approxSeconds"]))
print("  (%d found)" % len(s["samples"]))

print("\n=== a free voice, Nigerian English ===")
v = post("/voice", {"shotId": "probe", "text": "The money I used to buy goods", "language": "en-NG"})
print("  ok:", v.get("ok"), "| provider:", v.get("provider"), "| %.2fs" % (v.get("durationSeconds") or 0))
src = v.get("path")
print("  ", src)

print("\n=== clone that onto a voice from this machine ===")
sample = None
for row in s["samples"]:
    if "Recording" in row["name"] and row["approxSeconds"] > 60:
        sample = row["path"]
        break
if not sample and s["samples"]:
    sample = s["samples"][0]["path"]
print("  sample:", sample)
c = post("/clone", {"shotId": "probe", "sourcePath": src, "targetPath": sample})
print("  ok:", c.get("ok"))
if c.get("ok"):
    rep = c.get("report") or {}
    print("  source median F0   %.1f Hz" % rep.get("source_median_f0", 0))
    print("  target median F0   %.1f Hz" % rep.get("target_median_f0", 0))
    print("  register moved     %+.2f semitones" % rep.get("pitch_shift_semitones", 0))
    print("  timbre distance    %.4f -> %.4f" % (rep.get("distance_source_to_target", 0),
                                                 rep.get("distance_output_to_target", 0)))
    print("  closer to target   %s (%.1f%% better)" % (rep.get("closer_to_target"),
                                                       rep.get("improvement_percent", 0)))
    print("  ", c.get("path"))
else:
    print("  FAILED:", c.get("error"))

print("\n=== a still becomes a moving shot ===")
img = post("/image", {"shotId": "probe", "prompt": "an empty Lagos street after rain at dusk, reflections, cinematic",
                      "width": 1280, "height": 720})
if img.get("ok"):
    print("  picture ok | %s | %d bytes" % (img.get("providerLabel"), img.get("bytes", 0)))
    m = post("/motion", {"shotId": "probe", "imagePath": img["path"], "seconds": 5, "fps": 25,
                         "width": 1280, "height": 720, "motion": "slow push in"})
    print("  motion ok:", m.get("ok"), "| move:", m.get("move"), "|", m.get("moveNote"))
    print("  ", m.get("path"))
else:
    print("  picture refused:", img.get("error"), "| retry after", img.get("retryAfterSeconds"), "seconds")
