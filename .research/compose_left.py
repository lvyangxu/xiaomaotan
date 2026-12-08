"""用「尾巴在左」的整图给底图换尾巴：只动尾巴像素，身体保持 base。"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
OUT = Path(r"D:\git\ai\xiaomaotan\.research\work\left")
OUT.mkdir(parents=True, exist_ok=True)


def content_mask(image: Image.Image) -> np.ndarray:
    arr = np.array(image.convert("RGB")).astype(int)
    return arr.min(axis=2) < 235


def work(base_path: Path, left_path: Path, name: str) -> Path:
    base = Image.open(base_path).convert("RGB")
    left = Image.open(left_path).convert("RGB")

    # 两图内容框对齐：把 left 缩放到 base 的内容框上
    bm, lm = content_mask(base), content_mask(left)
    by, bx = np.where(bm)
    ly, lx = np.where(lm)
    base_box = (bx.min(), by.min(), bx.max() + 1, by.max() + 1)
    left_box = (lx.min(), ly.min(), lx.max() + 1, ly.max() + 1)

    left_crop = left.crop(left_box)
    left_aligned = Image.new("RGB", base.size, (255, 255, 255))
    left_crop = left_crop.resize((base_box[2] - base_box[0], base_box[3] - base_box[1]), Image.LANCZOS)
    left_aligned.paste(left_crop, (base_box[0], base_box[1]))

    base_arr = np.array(base).astype(int)
    left_arr = np.array(left_aligned).astype(int)
    base_m = base_arr.min(axis=2) < 235
    left_m = left_arr.min(axis=2) < 235

    h, w = base_m.shape
    xs = np.arange(w)[None, :]

    # 1) 去掉底图右侧的尾巴：新图那里是白底
    erase = base_m & (~left_m) & (xs >= 1460)
    # 2) 补上左侧的尾巴：新图那里有内容、底图是白底
    add = left_m & (~base_m) & (xs <= 720)

    erase_mask = Image.fromarray((erase * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(6))
    add_mask = Image.fromarray((add * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(6))

    out = base.copy()
    # 擦除：用白色覆盖
    out.paste(Image.new("RGB", base.size, (255, 255, 255)), (0, 0), erase_mask)
    # 添加：把新图左侧内容贴回
    out.paste(left_aligned, (0, 0), add_mask)

    target = OUT / f"{name}_left_composite.png"
    out.save(target)
    print("saved", target, "erase px", int(erase.sum()), "add px", int(add.sum()))
    return target


compose = work(RAW / "idle.png", RAW / "idle_tail_left_full.png", "idle")

# 预览（裁到内容框）
import sys
sys.path.insert(0, r"D:\git\ai\xiaomaotan\.research")
from matte import matte

sheet = Image.new("RGBA", (1400, 420), (34, 37, 43, 255))
base_m = matte(RAW / "idle.png")
left_m = matte(compose)
h = 360
def small(im):
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
a, b, c = small(base_m), small(left_m), small(matte(RAW / "idle_tail_left_full.png"))
sheet.alpha_composite(a, (20, 30))
sheet.alpha_composite(b, (20 + a.width + 30, 30))
sheet.alpha_composite(c, (20 + a.width + b.width + 60, 30))
sheet.convert("RGB").save(r"D:\git\ai\xiaomaotan\.research\left_composite_preview.png")
print("preview ok")
