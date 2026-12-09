"""裁出头部（含眼睛与胡须）供 Vertex 局部重绘。"""
import sys
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
CROP = (520, 360, 520 + 1024, 360 + 1024)

Image.open(SRC).convert("RGBA").crop(CROP).save(DST)
print("crop ok")
