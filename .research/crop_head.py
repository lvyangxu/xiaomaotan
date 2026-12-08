"""裁出猫的头部（含眼睛与胡须）供局部重绘。"""
import sys
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
CROP = (560, 380, 560 + 960, 380 + 960)

image = Image.open(SRC).convert("RGBA")
image.crop(CROP).save(DST)
print("crop ok")
