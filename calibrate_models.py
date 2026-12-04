# -*- coding: utf-8 -*-
"""模特队单帧校准登记（2026-12-04，frames7 收尾）。

背景：仓库自带 measure-court-sprites.py 的单帧表（FRAMES_SINGLE）只登记到 47 条，
模特队只有红旗袍 6 帧在册。本脚本按与仓库脚本完全相同的逐帧校准口径
（alpha>=96 掩膜裁人、脚位取底部 12 行、底边距 4、webp quality=92 method=4），
直接读 sprites/*.png，把模特队其余 54 帧逐帧登记进 court-sprite-measurements.json，
并把名字同步进 workbench-contract.js 的 calibratedSprites。

口径：
- stand（leave-line/approach/return）：归一到该人站立高；成人 368px（红旗袍 360 已在册不动）。
- pose（kneel/crawl/rise）：只定相对比例不拉伸——面板高 = 站立高 x (本帧填充比 / 本人站立帧填充比)，
  填充比 = PNG 里人物高 / 画布高；结果须落在 100..390 带内，带外跳过并报告。
用法：py -3.11 calibrate_models.py <chitu-panel 仓库根>
"""
from pathlib import Path
from PIL import Image
import json, sys, hashlib

base = Path(sys.argv[1])
sprites = base / "sprites"
assets = base / "assets"

PEOPLE = ["black-high-slit", "burgundy-velvet", "flight-attendant", "maid", "nurse",
          "ol", "satsuki-nao", "yang-mi", "boyfriend-shirt"]  # qipao 已在册
STANDS = ["leave-line", "approach", "return"]
POSES = ["kneel", "crawl", "rise"]
TARGET = 368

def mask(im):
    return im.getchannel("A").point(lambda a: 255 if a >= 96 else 0)

def person(im):
    """返回 (裁出的人物图, 脚位中心x) —— 与仓库脚本 measure_single 同口径。"""
    a = mask(im)
    box = a.getbbox()
    if not box:
        raise ValueError("empty frame")
    cut = im.crop(box)
    am = mask(cut)
    sole = am.crop((0, cut.height - 12, cut.width, cut.height)).getbbox()
    if not sole:
        raise ValueError("no foot")
    return cut, (sole[0] + sole[2]) / 2

def fill_ratio(im):
    a = mask(im)
    box = a.getbbox()
    return (box[3] - box[1]) / im.height

registered, skipped = {}, []
measurements = json.loads((base / "court-sprite-measurements.json").read_text(encoding="utf-8"))
frames = measurements.setdefault("frames", {})

for person_name in PEOPLE:
    prefix = f"court-model-{person_name}"
    stand_im = Image.open(sprites / f"{prefix}-leave-line.png").convert("RGBA")
    stand_fill = fill_ratio(stand_im)
    for action in STANDS + POSES:
        name = f"{prefix}-{action}"
        if name in frames:
            continue
        im = Image.open(sprites / f"{name}.png").convert("RGBA")
        kind = "stand" if action in STANDS else "pose"
        if kind == "stand":
            target_h, target_field = TARGET, TARGET
        else:
            target_h = round(TARGET * fill_ratio(im) / stand_fill)
            target_field = None
            if not (100 <= target_h <= 390):
                skipped.append((name, f"pose height {target_h} out of band"))
                continue
        cut, foot = person(im)
        cut = cut.resize((round(cut.width * target_h / cut.height), target_h), Image.Resampling.LANCZOS)
        _, foot = person(cut)
        width = round(max(foot, cut.width - foot) * 2) + 16
        out = Image.new("RGBA", (width, target_h + 8))
        out.alpha_composite(cut, (round(width / 2 - foot), 4))
        target_file = assets / f"{name}-calibrated.webp"
        out.save(target_file, quality=92, method=4)
        done_im = Image.open(target_file).convert("RGBA")
        dcut, dfoot = person(done_im)
        gap = done_im.height - (4 + dcut.height)
        foot_x = round(width / 2 - foot) + dfoot
        assert abs(dcut.height - target_h) <= 1, (name, dcut.height, target_h)
        assert 3 <= gap <= 5, (name, gap)
        frames[name] = {"file": target_file.name, "kind": kind, "target": target_field,
                        "poses": [{"height": dcut.height, "bottomGap": gap, "footX": round(foot_x, 1)}],
                        "sha256": hashlib.sha256(target_file.read_bytes()).hexdigest()}
        registered[name] = (kind, target_h)

(base / "court-sprite-measurements.json").write_text(
    json.dumps(measurements, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

# contract: calibratedSprites 追加（已在册的跳过）
contract_path = base / "workbench-contract.js"
src = contract_path.read_text(encoding="utf-8")
anchor = '    "court-rest-stretch",\n'
assert anchor in src
new_names = [n for n in registered if f'"{n}"' not in src]
if new_names:
    src = src.replace(anchor, anchor + "".join(f'    "{n}",\n' for n in new_names), 1)
    contract_path.write_text(src, encoding="utf-8")

print(json.dumps({"registered": len(registered), "skipped": skipped,
                  "frames_total": len(frames)}, ensure_ascii=False))
