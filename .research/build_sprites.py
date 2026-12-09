"""用统一的裁切框重建全部贴图，保证状态切换时猫的位置和大小完全不变。

流程：
1. 先把所有状态的所有帧做抠图（2048 原图坐标）；
2. 取所有帧的并集外框作为唯一裁切框；
3. 每帧都用这个框裁切、再缩放到统一高度。
这样 idle / working / waiting / done 的贴图尺寸和猫的位置完全一致。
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
    """用底图覆盖变体图，只有尾巴区域保留变体。

    关键：除了尾巴区域之外**整张图**都用底图（不再按「非白像素」判断），
    否则白色/浅色胡须会被判成背景而漏掉，变体图里的旧胡须透出来，
    播放动画时脸和胡须就会闪。
    """
    variant = Image.open(variant_path).convert("RGB")
    if variant.size != base.size:
        variant = variant.resize(base.size, Image.LANCZOS)

    width, height = base.size
    mask = Image.new("L", (width, height), 255)
    draw = ImageDraw.Draw(mask)
    for box in (TAIL_RIGHT, TAIL_LEFT):
        draw.rectangle((box[0], box[1], box[2], box[3]), fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(8))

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


def pick(name: str) -> Path:
    for suffix in ("_amber2", "_amber", "_eyes-whiskers"):
        candidate = RAW / f"{name}{suffix}.png"
        if candidate.exists():
            return candidate
    return RAW / f"{name}.png"


def main() -> None:
    idle = Image.open(pick("idle")).convert("RGB")
    working = Image.open(pick("working_clean")).convert("RGB")

    order = ["idle_tail_right_down", "idle_tail_left_down", "idle_tail_left_gptfull"]

    groups = {
        "idle": [idle] + [variant_frame(idle, RAW / (name + ".png")) for name in order],
        "working": [working] + [variant_frame(working, RAW / (name + ".png")) for name in order],
        "waiting": [Image.open(pick("waiting")).convert("RGB")],
        "done": [Image.open(pick("done")).convert("RGB")],
    }

    # 全部帧统一抠图，再取并集外框
    matted = {name: [matte(image) for image in frames] for name, frames in groups.items()}

    union = None
    for frames in matted.values():
        for frame in frames:
            box = frame.getbbox()
            union = box if union is None else (
                min(union[0], box[0]), min(union[1], box[1]),
                max(union[2], box[2]), max(union[3], box[3]),
            )

    left = max(0, union[0] - PAD)
    top = max(0, union[1] - PAD)
    right = min(2048, union[2] + PAD)
    bottom = min(2048, union[3] + PAD)
    scale = TARGET_HEIGHT / (bottom - top)
    size = (round((right - left) * scale), TARGET_HEIGHT)

    for name, frames in matted.items():
        for index, frame in enumerate(frames):
            target = OUT / f"{name}_{index}.png"
            frame.crop((left, top, right, bottom)).resize(size, Image.LANCZOS).save(target)
        print(name, size, len(frames), "frames")

    print("crop box", (left, top, right, bottom))


if __name__ == "__main__":
    main()
