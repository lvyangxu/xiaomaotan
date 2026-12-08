"""按 GPT 尺寸（1024x1536）裁出身体下半部，供尾巴换边局部重绘。"""
import sys
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
CROP = (1000, 512, 1000 + 1024, 512 + 1536)

image = Image.open(SRC).convert("RGBA")
image.crop(CROP).save(DST)
print("crop ok")
