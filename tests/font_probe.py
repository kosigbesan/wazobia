"""Which font, and which Unicode form, actually puts Yoruba tone marks above
the letters when libass burns them in? Render every combination and stack the
results into one sheet to look at."""
import os
import subprocess
import unicodedata

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = "àárọ̀ káàbọ̀ ẹ̀wọ̀"
FORMS = {"nfc": unicodedata.normalize("NFC", TEXT), "nfd": unicodedata.normalize("NFD", TEXT)}
FONTS = {"SegoeUI": "Segoe UI", "Arial": "Arial", "Verdana": "Verdana", "Tahoma": "Tahoma"}

made = []
for form, text in FORMS.items():
    for key, family in FONTS.items():
        srt = os.path.join(HERE, "t_%s_%s.srt" % (form, key))
        with open(srt, "w", encoding="utf-8") as f:
            f.write("1\n00:00:00,000 --> 00:00:05,000\n%s\n" % text)
        png = os.path.join(HERE, "cmp_%s_%s.png" % (form, key))
        # ffmpeg filter graphs eat the colon in a Windows path, so it has to be
        # escaped, and the backslashes go forward.
        srt_arg = srt.replace("\\", "/").replace(":", "\\:")
        subprocess.run([
            "ffmpeg", "-y", "-v", "error", "-f", "lavfi",
            "-i", "color=c=0x101F2C:s=900x110:r=1:d=1",
            "-vf", "subtitles='%s':force_style='FontName=%s,FontSize=30,PrimaryColour=&H00FFFFFF,Outline=2,OutlineColour=&H00000000,MarginV=16'" % (srt_arg, family),
            "-frames:v", "1", png,
        ], check=False)
        if os.path.exists(png):
            made.append((form, key, png))

ims = [Image.open(p) for _, _, p in made]
w = max(i.width for i in ims)
sheet = Image.new("RGB", (w, sum(i.height for i in ims)), (8, 16, 24))
y = 0
for i in ims:
    sheet.paste(i, (0, y))
    y += i.height
sheet.save(os.path.join(HERE, "cmp_sheet.png"))
print("order, top to bottom:")
for form, key, _ in made:
    print("  %s  %s" % (form.upper(), key))
print("sheet:", sheet.size)
