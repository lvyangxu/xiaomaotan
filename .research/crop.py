"""按固定矩形裁出尾巴区域（带上下文），供局部重绘使用。"""
import sys
from pathlib import Path
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
CROP = (1280, 544, 1280 + 768, 544 + 1024)

image = Image.open(SRC).convert("RGBA")
crop = image.crop(CROP)
crop.save(DST)
print("crop", crop.size)
