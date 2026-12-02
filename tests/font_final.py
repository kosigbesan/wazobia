"""The decisive test: which font renders Yoruba tone marks correctly at the
size the film actually uses, in the canonical NFC form."""
import os
import subprocess

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = "àárọ̀ káàbọ̀ ẹ̀wọ̀ ọmọ mi"
FONTS = ["Segoe UI", "Arial", "Verdana", "Tahoma", "Calibri"]
rows = []

for fam in FONTS:
    key = fam.replace(" ", "")
    srt = os.path.join(HERE, "final_%s.srt" % key)
    with open(srt, "w", encoding="utf-8") as f:
        f.write("1\n00:00:00,000 --> 00:00:05,000\n%s\n" % TEXT)
    png = os.path.join(HERE, "final_%s.png" % key)
    srt_arg = srt.replace("\\", "/").replace(":", "\\:")
    style = ("FontName=%s,FontSize=20,PrimaryColour=&H00FFFFFF,Outline=1.6,"
             "OutlineColour=&H00101010,BorderStyle=1,MarginV=30" % fam)
    subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-f", "lavfi",
        "-i", "color=c=0x101F2C:s=1280x80:r=1:d=1",
        "-vf", "subtitles='%s':force_style='%s'" % (srt_arg, style),
        "-frames:v", "1", png,
    ], check=False)
    if os.path.exists(png):
        rows.append((fam, png))

ims = [Image.open(p) for _, p in rows]
sheet = Image.new("RGB", (1280, sum(i.height for i in ims)), (8, 16, 24))
y = 0
for i in ims:
    sheet.paste(i, (0, y))
    y += i.height
sheet = sheet.resize((1920, int(sheet.height * 1.5)), Image.LANCZOS)
sheet.save(os.path.join(HERE, "final_sheet.png"))
print("order, top to bottom:", ", ".join(f for f, _ in rows))
print("sheet:", sheet.size)
