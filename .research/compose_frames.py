"""鍚堟垚涓ゅ抚鎽囧熬璐村浘锛氬熬宸村湪鍙筹紙搴曞浘锛夈€佸熬宸村湪宸︼紙韬綋璐村洖鍚庣殑宸﹀熬鍥撅級銆?
涓ゅ抚鍏辩敤鍚屼竴瑁佸垏妗嗕笌缂╂斁锛岄伩鍏嶆挱鏀炬椂鏁村彧鐚烦鍔紱鍐嶇粺涓€鎶犵櫧搴曘€?"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

RAW = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\raw")
LEFT = Path(r"D:\git\ai\xiaomaotan\.research\work\left")
OUT = Path(r"D:\git\ai\xiaomaotan\pet-app\assets\sprites")
OUT.mkdir(parents=True, exist_ok=True)

TARGET_HEIGHT = 680
PAD = 14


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


def build_frames(base_path: Path, left_path: Path, prefix: str) -> None:
    images = [matte(Image.open(base_path).convert("RGB")), matte(Image.open(left_path).convert("RGB"))]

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

    scale = TARGET_HEIGHT / (bottom - top)
    size = (max(1, round((right - left) * scale)), TARGET_HEIGHT)

    for index, image in enumerate(images):
        frame = image.crop((left, top, right, bottom)).resize(size, Image.LANCZOS)
        target = OUT / f"{prefix}_{index}.png"
        frame.save(target)
        print(f"{target.name}: {frame.size}")


def main() -> None:
    pairs = [
        ("idle", RAW / "idle.png", LEFT / "idle_stable_left.png"),
        ("working", RAW / "working_clean.png", LEFT / "working_stable_left.png"),
    ]
    for prefix, base, left in pairs:
        if not base.exists() or not left.exists():
            print(f"skip {prefix}: missing {base} / {left}")
            continue
        build_frames(base, left, prefix)


if __name__ == "__main__":
    main()

