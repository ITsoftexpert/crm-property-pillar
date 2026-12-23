"""Offline media-policy checks with synthetic images only."""
import sys,subprocess,io
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parent
for script in ("media.py","media37.py","factory_media.py","publish_media.py"):
    text=(root/script).read_text()
    for module in ("PIL.ImageMath","PIL._imagingmath"):
        assert text.index('sys.modules["'+module+'"] = None') < text.index('from PIL') if 'from PIL' in text else module in text
def convert(fmt,animated=False):
    img=Image.new("RGB",(96,96),"#284b68")
    raw=io.BytesIO()
    img.save(raw,format=fmt,**({"save_all":True,"append_images":[Image.new("RGB",(96,96),"white")]} if animated else {}))
    return subprocess.run([sys.executable,"-I","-B",str(root/"publish_media.py"),"Instagram","Photo"],input=raw.getvalue(),capture_output=True,timeout=15)
for fmt in ("JPEG","PNG"):
    result=convert(fmt)
    assert result.returncode==0 and Image.open(io.BytesIO(result.stdout)).format=="JPEG"
assert convert("TIFF").returncode!=0
assert convert("PNG",True).returncode!=0
print("PASS media worker policy, static JPEG and PNG normalization, rejection of TIFF and animated PNG")
if "--ocr" in sys.argv:
    from PIL import ImageDraw, ImageFont
    font = "/System/Library/Fonts/Supplemental/Arial.ttf" if sys.platform=="darwin" else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    image=Image.new("RGB",(1600,600),"white")
    ImageDraw.Draw(image).text((90,190),"Project Garden 2048",font=ImageFont.truetype(font,90),fill="black")
    raw=io.BytesIO()
    image.save(raw,format="PDF",resolution=144)
    result=subprocess.run([sys.executable,"-I","-B",str(root/"media.py"),"pdf"],input=raw.getvalue(),capture_output=True,timeout=40)
    assert result.returncode==0 and b"OCR - verify" in result.stdout and b"2048" in result.stdout, result.stderr[-250:]
    print("PASS scanned PDF through local OCR")
