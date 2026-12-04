#!/usr/bin/env python3
"""同框对比图：与 result/compare 既有 7 张同版式——定版照打头（原背景），
后接 6 帧（leave-line/approach/kneel/crawl/rise/return）人物同高、底对齐、白底。
用法：make_compare.py <定版照路径> <帧目录> <人物slug> <输出路径>
"""
import sys
from pathlib import Path
from PIL import Image

ref_path, frames_dir, slug, out_path = sys.argv[1:5]
H = 416
FRAME_H = 400

def person_crop(im):
    a = im.getchannel("A").point(lambda v: 255 if v >= 24 else 0)
    box = a.getbbox()
    return im.crop(box) if box else im

ref = Image.open(ref_path).convert("RGB")
ref = ref.resize((round(ref.width * H / ref.height), H), Image.Resampling.LANCZOS)

cells = [ref]
for action in ["leave-line", "approach", "kneel", "crawl", "rise", "return"]:
    im = Image.open(Path(frames_dir) / f"court-model-{slug}-{action}.png").convert("RGBA")
    cut = person_crop(im)
    cut = cut.resize((round(cut.width * FRAME_H / cut.height), FRAME_H), Image.Resampling.LANCZOS)
    cells.append(cut)

gap = 60
width = sum(c.width for c in cells) + gap * (len(cells) - 1)
sheet = Image.new("RGB", (width, H), (255, 255, 255))
x = 0
sheet.paste(cells[0], (0, 0)); x += cells[0].width + gap
for c in cells[1:]:
    sheet.alpha_composite(c, (x, H - c.height)) if False else sheet.paste(c, (x, H - c.height), c)
    x += c.width + gap
sheet.save(out_path)
print(out_path, sheet.size)
