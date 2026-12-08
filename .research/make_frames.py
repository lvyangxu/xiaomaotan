"""生成 4 帧摇尾动画：尾巴 右上 → 右下 → 左下 → 左上。"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
WORK = Path(r"D:\git\ai\xiaomaotan\.research\work\tailframes")
OUT = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\sprites")
WORK.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)

TAIL_BOX = (1480, 800, 2024, 1840)
LEFT_BOX = (0, 680, 860, 1840)
TARGET_HEIGHT = 680
PAD = 14


def region_mask(shape, box):
    mask = np.zeros(shape, dtype=bool)
    x0, y0, x1, y1 = box
    mask[y0:y1, x0:x1] = True
    return mask


def content(image: Image.Image) -> np.ndarray:
    arr = np.array(image.convert("RGB")).astype(int)
    return arr.min(axis=2) < 235


def variant_frame(base: Image.Image, variant_path: Path) -> Image.Image:
    variant = Image.open(variant_path).convert("RGB")
    if variant.size != base.size:
        variant = variant.resize(base.size, Image.LANCZOS)

    shape = (base.size[1], base.size[0])
    base_m = content(base)
    # 尾巴区域：右侧（含右尾）与左侧（含左尾）；区域里直接采用变体图，
    # 区域外一律用底图身体，保证身体逐像素一致。
    right_zone = region_mask(shape, (1520, 820, base.size[0], 1840))
    left_zone = region_mask(shape, (0, 680, 860, 1840))
    paste = base_m & (~right_zone) & (~left_zone)

    paste_img = Image.fromarray((paste * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(4))
    out = variant.copy()
    out.paste(base, (0, 0), paste_img)
    return out


def matte(image: Image.Image) -> Image.Image:
    width, height = image.size
    mask_image = image.copy()
    fill = (255, 0, 255)
    for seed in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1)):
        try:
            ImageDraw.floodfill(mask_image, seed, fill, thresh=30)
        except Exception:
            pass

    alpha = Image.new("L", (width, height), 255)
    alpha_pixels = alpha.load()
    mask_pixels = mask_image.load()
    for y in range(height):
        for x in range(width):
            r, g, b = mask_pixels[x, y]
            if r > 180 and b > 180 and g < 110:
                alpha_pixels[x, y] = 0
    alpha = alpha.filter(ImageFilter.GaussianBlur(1.4))

    result = image.convert("RGBA")
    result.putalpha(alpha)
    return result


def build_state(prefix: str, base_path: Path, ordered_variants: list) -> None:
    base = Image.open(base_path).convert("RGB")
    frames = [matte(base)]
    for variant_path in ordered_variants:
        frames.append(matte(variant_frame(base, variant_path)))

    union = None
    for frame in frames:
        box = frame.getbbox()
        union = box if union is None else (
            min(union[0], box[0]), min(union[1], box[1]),
            max(union[2], box[2]), max(union[3], box[3]),
        )
    left = max(0, union[0] - PAD)
    top = max(0, union[1] - PAD)
    right = min(frames[0].width, union[2] + PAD)
    bottom = min(frames[0].height, union[3] + PAD)

    scale = TARGET_HEIGHT / (bottom - top)
    size = (max(1, round((right - left) * scale)), TARGET_HEIGHT)

    for index, frame in enumerate(frames):
        target = OUT / f"{prefix}_{index}.png"
        frame.crop((left, top, right, bottom)).resize(size, Image.LANCZOS).save(target)
        print(target.name, size)


if __name__ == "__main__":
    order = [
        RAW / "idle_tail_right_down.png",
        RAW / "idle_tail_left_down.png",
        RAW / "idle_tail_left_gptfull.png",
    ]
    build_state("idle", RAW / "idle.png", order)
    build_state("working", RAW / "working_clean.png", order)
