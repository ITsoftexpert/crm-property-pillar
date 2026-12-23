"""Normalize uploaded photos and validate vertical video before direct delivery."""
# Isolated worker policy. Disable unused Pillow image arithmetic in every entry point.
import sys
sys.modules["PIL.ImageMath"] = None
sys.modules["PIL._imagingmath"] = None
from io import BytesIO

channel, kind = sys.argv[1:]
raw = sys.stdin.buffer.read(8388609)
if not 0 < len(raw) <= 8388608:
    raise ValueError("Invalid upload size")

if kind == "Reel":
    import av
    with av.open(BytesIO(raw), format="mp4", options={"protocol_whitelist": "none"}) as clip:
        video = clip.streams.video[0]
        if not (video.codec_context.name == "h264" and 0 < video.codec_context.width < video.codec_context.height <= 4096 and video.codec_context.width * video.codec_context.height <= 8294400
                and 3 <= (clip.duration or 0) / av.time_base <= (180 if channel == "YouTube" else 90)
                and 23 <= float(video.average_rate or 0) <= 60):
            raise ValueError("Expected a vertical H264 reel")
        if any(a.codec_context.name != "aac" for a in clip.streams.audio):
            raise ValueError("Expected AAC")
        next(clip.decode(video=0))
    sys.stdout.buffer.write(raw)
else:
    from PIL import Image, ImageOps
    with Image.open(BytesIO(raw), formats=["JPEG", "PNG"]) as image:
        if image.width * image.height > 16000000 or getattr(image, "is_animated", False):
            raise ValueError("Image too large")
        rgb = ImageOps.exif_transpose(image).convert("RGB")
        if channel == "Instagram" and not 0.8 <= rgb.width / rgb.height <= 1.91:
            raise ValueError("Check Instagram aspect ratio")
        rgb.thumbnail((1440, 1800))
        rgb.save(sys.stdout.buffer, format="JPEG", quality=93)
