"""裁出脸颊与胡须区域（避开眼睛）。"""
import sys
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
CROP = (520, 620, 520 + 1024, 620 + 700)

Image.open(SRC).convert("RGBA").crop(CROP).save(DST)
print("crop ok")
