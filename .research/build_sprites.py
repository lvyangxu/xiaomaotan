"""用「橘色眼睛 + 长胡须」的新底图重做贴图。

- 身体一律取新底图，保证眼睛与胡须都是新版；
- 尾巴动画只从变体图里取尾巴区域（左右下角），不碰脸和胡须。
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
OUT = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\sprites")
OUT.mkdir(parents=True, exist_ok=True)

# 尾巴区域只取身体下半部，避开脸和胡须
TAIL_RIGHT = (1480, 860, 2048, 1980)
TAIL_LEFT = (0, 860, 900, 1980)

TARGET_HEIGHT = 680
PAD = 14


def zone(shape, box):
    mask = np.zeros(shape, dtype=bool)
    x0, y0, x1, y1 = box
    mask[y0:y1, x0:x1] = True
    return mask


def content(image: Image.Image) -> np.ndarray:
    return np.array(image.convert("RGB")).astype(int).min(axis=2) < 235


def variant_frame(base: Image.Image, variant_path: Path) -> Image.Image:
    variant = Image.open(variant_path).convert("RGB")
    if variant.size != base.size:
        variant = variant.resize(base.size, Image.LANCZOS)

    shape = (base.size[1], base.size[0])
    base_m = content(base)
    body = base_m & (~zone(shape, TAIL_RIGHT)) & (~zone(shape, TAIL_LEFT))

    mask = Image.fromarray((body * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(4))
    out = variant.copy()
    out.paste(base, (0, 0), mask)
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


def write_frames(prefix: str, images) -> None:
    matted = [matte(image) for image in images]
    union = None
    for frame in matted:
        box = frame.getbbox()
        union = box if union is None else (
            min(union[0], box[0]), min(union[1], box[1]),
            max(union[2], box[2]), max(union[3], box[3]),
        )
    left = max(0, union[0] - PAD)
    top = max(0, union[1] - PAD)
    right = min(matted[0].width, union[2] + PAD)
    bottom = min(matted[0].height, union[3] + PAD)

    scale = TARGET_HEIGHT / (bottom - top)
    size = (max(1, round((right - left) * scale)), TARGET_HEIGHT)
    for index, frame in enumerate(matted):
        frame.crop((left, top, right, bottom)).resize(size, Image.LANCZOS).save(OUT / f"{prefix}_{index}.png")
    print(prefix, size, len(matted), "frames")


def main() -> None:
    # 优先用「橘色眼睛 + 强化胡须」的 _amber 版本，缺的时候回退到 _eyes-whiskers
    def pick(name: str) -> Path:
        amber = RAW / f"{name}_amber.png"
        if amber.exists():
            return amber
        return RAW / f"{name}_eyes-whiskers.png"

    idle = Image.open(pick("idle")).convert("RGB")
    working = Image.open(pick("working_clean")).convert("RGB")

    order = ["idle_tail_right_down", "idle_tail_left_down", "idle_tail_left_gptfull"]
    for prefix, base in (("idle", idle), ("working", working)):
        frames = [base] + [variant_frame(base, RAW / (name + ".png")) for name in order]
        write_frames(prefix, frames)

    for prefix in ("waiting", "done"):
        write_frames(prefix, [Image.open(pick(prefix)).convert("RGB")])


if __name__ == "__main__":
    main()
