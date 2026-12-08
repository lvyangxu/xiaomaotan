"""以「尾巴在左」的整图为底，把底图的身体贴回去（排除右侧尾巴），得到身体一致、尾巴在左的帧。"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
OUT = Path(r"D:\git\ai\xiaomaotan\.research\work\left")
OUT.mkdir(parents=True, exist_ok=True)


def build(base_path: Path, left_path: Path, name: str) -> Path:
    base = Image.open(base_path).convert("RGB")
    left = Image.open(left_path).convert("RGB")
    if left.size != base.size:
        left = left.resize(base.size, Image.LANCZOS)

    base_arr = np.array(base).astype(int)
    base_m = base_arr.min(axis=2) < 235
    h, w = base_m.shape
    xs = np.arange(w)[None, :]
    ys = np.arange(h)[:, None]
    # 底图身体（排除右侧尾巴区域）
    tail_zone = (xs >= 1540) & (ys >= 800)
    paste = base_m & (~tail_zone)

    mask = Image.fromarray((paste * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(4))
    out = left.copy()
    out.paste(base, (0, 0), mask)
    target = OUT / f"{name}_left_body.png"
    out.save(target)
    print("saved", target, "paste px", int(paste.sum()))
    return target


cmd_base = RAW / "idle.png"
cmd_left = RAW / "idle_tail_left_gptfull.png"
target = build(cmd_base, cmd_left, "idle_gpt")

import sys
sys.path.insert(0, r"D:\git\ai\xiaomaotan\.research")
from matte import matte

h = 340
def small(im):
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)

base = small(matte(cmd_base))
comp = small(matte(target))
src = small(matte(cmd_left))
sheet = Image.new("RGBA", (base.width + comp.width + src.width + 80, 400), (34, 37, 43, 255))
sheet.alpha_composite(base, (20, 30))
sheet.alpha_composite(comp, (40 + base.width, 30))
sheet.alpha_composite(src, (60 + base.width + comp.width, 30))
sheet.convert("RGB").save(r"D:\git\ai\xiaomaotan\.research\gpt_body_preview.png")
print("preview ok")
