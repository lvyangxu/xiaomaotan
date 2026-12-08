"""把「尾巴位置变体」合成到固定身体上：只改尾巴区域，身体逐像素保留。"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
OUT = Path(r"D:\git\ai\xiaomaotan\.research\work\tailframes")
OUT.mkdir(parents=True, exist_ok=True)

TAIL_BOX = (1480, 800, 2024, 1840)
LEFT_BOX = (0, 680, 860, 1840)


def region_mask(shape, box):
    mask = np.zeros(shape, dtype=bool)
    x0, y0, x1, y1 = box
    mask[y0:y1, x0:x1] = True
    return mask


def content(image: Image.Image) -> np.ndarray:
    arr = np.array(image.convert("RGB")).astype(int)
    return arr.min(axis=2) < 235


def build_variant(base_path: Path, variant_path: Path, name: str) -> Path:
    base = Image.open(base_path).convert("RGB")
    variant = Image.open(variant_path).convert("RGB")
    if variant.size != base.size:
        variant = variant.resize(base.size, Image.LANCZOS)

    shape = (base.size[1], base.size[0])
    base_m = content(base)
    var_m = content(variant)
    tail_zone = region_mask(shape, TAIL_BOX)
    left_zone = region_mask(shape, LEFT_BOX)

    out = base.copy()

    # 1) 擦掉底图原来的尾巴（只在右尾 / 左尾区域里，且变体那里是白底）
    erase = base_m & (~var_m) & (tail_zone | left_zone)
    erase_img = Image.fromarray((erase * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(3))
    out.paste(Image.new("RGB", base.size, (255, 255, 255)), (0, 0), erase_img)

    # 2) 在擦干净的身体上补变体的尾巴
    out_m = content(out)
    add = var_m & (~out_m) & (tail_zone | left_zone)
    add_img = Image.fromarray((add * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(2))
    out.paste(variant, (0, 0), add_img)

    target = OUT / f"{name}.png"
    out.save(target)
    print("saved", target.name, "erase", int(erase.sum()), "add", int(add.sum()))
    return target


if __name__ == "__main__":
    build_variant(RAW / "idle.png", RAW / "idle_tail_left_gptfull.png", "idle_left_up")
    build_variant(RAW / "idle.png", RAW / "idle_tail_right_down.png", "idle_right_down")
    build_variant(RAW / "idle.png", RAW / "idle_tail_left_down.png", "idle_left_down")
