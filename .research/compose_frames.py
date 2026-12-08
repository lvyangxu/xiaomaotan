"""把局部重绘的尾巴帧合成为「只有尾巴动」的三帧动画贴图。

- 以 base 为底，只把变体图在选区内的像素贴回来（羽化 10px），保证身体像素完全一致；
- 三帧共用同一个裁切框与缩放，避免播放时整只猫跳动；
- 再统一抠白底。
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(r"D:\git\ai\xiaomaotan\pet-app\assets")
RAW = ROOT / "raw"
OUT = ROOT / "sprites"
OUT.mkdir(parents=True, exist_ok=True)

REGION = (1500, 920, 2020, 1560)  # left, top, right, bottom
FEATHER = 10
TARGET_HEIGHT = 680
PAD = 16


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


def compose(base: Image.Image, variant: Image.Image) -> Image.Image:
    left, top, right, bottom = REGION
    patch = variant.crop((left, top, right, bottom))
    mask = Image.new("L", patch.size, 0)
    draw = ImageDraw.Draw(mask)
    draw.rectangle((FEATHER, FEATHER, patch.width - FEATHER, patch.height - FEATHER), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(FEATHER / 2))
    result = base.copy()
    result.paste(patch, (left, top), mask)
    return result


def frames_for(base_path: Path, variant_paths, prefix: str) -> None:
    base = Image.open(base_path).convert("RGB")
    images = [matte(base)]
    for path in variant_paths:
        images.append(matte(compose(base, Image.open(path).convert("RGB"))))

    union = None
    for image in images:
        box = image.getbbox()
        if box is None:
            continue
        union = box if union is None else (
            min(union[0], box[0]), min(union[1], box[1]),
            max(union[2], box[2]), max(union[3], box[3]),
        )
    if union is None:
        raise SystemExit("empty frames")

    left = max(0, union[0] - PAD)
    top = max(0, union[1] - PAD)
    right = min(images[0].width, union[2] + PAD)
    bottom = min(images[0].height, union[3] + PAD)

    target_w = right - left
    target_h = bottom - top
    scale = TARGET_HEIGHT / target_h
    size = (max(1, round(target_w * scale)), TARGET_HEIGHT)

    for index, image in enumerate(images):
        cropped = image.crop((left, top, right, bottom)).resize(size, Image.LANCZOS)
        target = OUT / f"{prefix}_{index}.png"
        cropped.save(target)
        print(f"{target.name}: {cropped.size}")


def main() -> None:
    jobs = [
        ("idle", RAW / "idle.png", [RAW / "idle_tail_hl.png", RAW / "idle_tail_hr.png"]),
        ("working", RAW / "working_clean.png", [RAW / "idle_tail_hl.png", RAW / "idle_tail_hr.png"]),
    ]
    for prefix, base, variants in jobs:
        if not base.exists() or any(not path.exists() for path in variants):
            print(f"skip {prefix}: missing files")
            continue
        frames_for(base, variants, prefix)


if __name__ == "__main__":
    main()
