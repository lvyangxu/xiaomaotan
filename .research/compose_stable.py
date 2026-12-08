"""生成身体与底图完全一致、只有尾巴换边的帧。

底图逐像素保留，只在「右侧尾巴区域」擦掉尾巴、在「左侧区域」补上新尾巴。
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
OUT = Path(r"D:\git\ai\xiaomaotan\.research\work\left")
OUT.mkdir(parents=True, exist_ok=True)

TAIL_BOX = (1500, 820, 2020, 1800)  # 右侧尾巴区域 left, top, right, bottom
LEFT_BOX = (0, 700, 820, 1800)      # 左侧新尾巴区域


def build(base_path: Path, left_path: Path, name: str) -> Path:
    base = Image.open(base_path).convert("RGB")
    left = Image.open(left_path).convert("RGB")
    if left.size != base.size:
        left = left.resize(base.size, Image.LANCZOS)

    base_arr = np.array(base).astype(int)
    left_arr = np.array(left).astype(int)
    base_m = base_arr.min(axis=2) < 235
    left_m = left_arr.min(axis=2) < 235

    out = base.copy()

    # 1) 擦掉右侧尾巴：区域内底图有内容、左尾图是白底的地方
    erase = np.zeros_like(base_m)
    x0, y0, x1, y1 = TAIL_BOX
    erase[y0:y1, x0:x1] = base_m[y0:y1, x0:x1] & (~left_m[y0:y1, x0:x1])
    erase_img = Image.fromarray((erase * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(2))
    out.paste(Image.new("RGB", base.size, (255, 255, 255)), (0, 0), erase_img)

    # 2) 补左侧尾巴：区域内左尾图有内容、底图是白底的地方
    add = np.zeros_like(base_m)
    x0, y0, x1, y1 = LEFT_BOX
    add[y0:y1, x0:x1] = left_m[y0:y1, x0:x1] & (~base_m[y0:y1, x0:x1])
    add_img = Image.fromarray((add * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(2))
    out.paste(left, (0, 0), add_img)

    target = OUT / f"{name}_stable_left.png"
    out.save(target)
    print("saved", target, "erase", int(erase.sum()), "add", int(add.sum()))
    return target


build(RAW / "idle.png", RAW / "idle_tail_left_gptfull.png", "idle")
build(RAW / "working_clean.png", RAW / "idle_tail_left_gptfull.png", "working")
