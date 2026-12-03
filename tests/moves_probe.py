"""Every camera move, and a clone from an m4a. Both were broken."""
import json
import os
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8790"
STILL = "C:/Users/elled/wazobia/out/assets/f2-image.png"
M4A = "C:/Users/elled/OneDrive/Transcribed Files/Interview with BD00009.m4a"


def post(path, body, timeout=900):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                headers={"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=timeout))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode("utf-8", "replace"))


print("=== every camera move ===")
moves = ["push", "pull", "panRight", "panLeft", "tilt", "drift", "hold"]
good = 0
for m in moves:
    r = post("/motion", {"shotId": "mv_" + m, "imagePath": STILL, "seconds": 3, "fps": 25,
                         "width": 1280, "height": 720, "move": m})
    ok = bool(r.get("ok")) and os.path.exists(r.get("path", ""))
    size = os.path.getsize(r["path"]) if ok else 0
    print("  %-9s %-5s %s" % (m, "ok" if ok else "FAIL", ("%d bytes" % size) if ok else r.get("error", "")[:90]))
    good += 1 if ok else 0
print("  %d of %d moves produced footage" % (good, len(moves)))

print("\n=== a clone from an m4a phone recording ===")
print("  sample:", M4A)
print("  exists:", os.path.exists(M4A))
r = post("/clone", {"shotId": "m4a", "sourcePath": "C:/Users/elled/wazobia/out/assets/f2-voice.wav",
                    "targetPath": M4A})
print("  ok:", r.get("ok"))
if r.get("ok"):
    print("  %s" % r.get("summary"))
    print("  output:", r.get("path"))
else:
    print("  error:", str(r.get("error"))[:300])
