"""把白底状态图抠成透明 PNG，并裁切/缩放成桌宠贴图。

用法：python .research/matte.py
输入：pet-app/assets/raw/*.png（白底、2048x2048）
输出：pet-app/assets/sprites/*.png（透明、高度约 680px）
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(r"D:\git\ai\xiaomaotan\pet-app\assets")
RAW = ROOT / "raw"
OUT = ROOT / "sprites"
OUT.mkdir(parents=True, exist_ok=True)

TARGET_HEIGHT = 680
FEATHER = 1.4


def matte(path: Path) -> Image.Image:
    image = Image.open(path).convert("RGB")
    width, height = image.size

    # 1) 从四角洪水填充：把与画面连通的近白背景标成洋红
    mask_image = image.copy()
    fill = (255, 0, 255)
    for seed in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1)):
        try:
            ImageDraw.floodfill(mask_image, seed, fill, thresh=30)
        except Exception:
            pass

    # 2) 洋红 = 背景；其余 = 主体
    alpha = Image.new("L", (width, height), 255)
    alpha_pixels = alpha.load()
    mask_pixels = mask_image.load()
    for y in range(height):
        for x in range(width):
            r, g, b = mask_pixels[x, y]
            if r > 180 and b > 180 and g < 110:
                alpha_pixels[x, y] = 0

    # 3) 羽化边缘
    alpha = alpha.filter(ImageFilter.GaussianBlur(FEATHER))

    result = image.convert("RGBA")
    result.putalpha(alpha)

    # 4) 按 alpha 裁掉空白，留一点边距
    bbox = result.getbbox()
    if bbox:
        left, top, right, bottom = bbox
        pad = 12
        box = (
            max(0, left - pad),
            max(0, top - pad),
            min(width, right + pad),
            min(height, bottom + pad),
        )
        result = result.crop(box)

    # 5) 统一高度
    scale = TARGET_HEIGHT / result.height
    result = result.resize((max(1, round(result.width * scale)), TARGET_HEIGHT), Image.LANCZOS)
    return result


def main() -> None:
    sources = sorted(RAW.glob("*.png"))
    if not sources:
        raise SystemExit("no raw images")
    for source in sources:
        target = OUT / source.name
        sprite = matte(source)
        sprite.save(target)
        print(f"{source.name}: {sprite.size} -> {target}")

    # 托盘/应用图标：取 idle 的头部区域
    idle_path = OUT / "idle.png"
    if idle_path.exists():
        idle = Image.open(idle_path).convert("RGBA")
        head_h = int(idle.height * 0.52)
        head = idle.crop((0, 0, idle.width, head_h))
        side = min(head.width, head.height)
        left = (head.width - side) // 2
        head = head.crop((left, 0, left + side, side)).resize((256, 256), Image.LANCZOS)
        head.save(ROOT / "icon.png")
        head.save(OUT.parent / "icon.png")
        print("icon.png written")


if __name__ == "__main__":
    main()
