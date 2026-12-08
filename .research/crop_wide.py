"""裁出身体下半部（左右两侧都在内）供尾巴换边重绘。"""
import sys
from pathlib import Path
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
CROP = (1000, 600, 1000 + 1024, 600 + 1104)

image = Image.open(SRC).convert("RGBA")
crop = image.crop(CROP)
crop.save(DST)
print("crop", crop.size)
