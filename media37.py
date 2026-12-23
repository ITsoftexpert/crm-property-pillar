"""Operator-side portrait cut and managed archive for a private filesystem mount."""
# Isolated worker policy. Disable unused Pillow image arithmetic in every entry point.
import sys
sys.modules["PIL.ImageMath"] = None
sys.modules["PIL._imagingmath"] = None
import argparse
import hashlib
import json
import os
import re
import time
import uuid
from pathlib import Path
from io import BytesIO
import av
from PIL import ImageOps

def clip(source, start, seconds):
    if not (0 <= start <= 600 and 3 <= seconds <= 60 and source.stat().st_size <= 268435456):
        raise ValueError("Check cut range or file size")
    raw = BytesIO()
    with av.open(BytesIO(source.read_bytes()), format="mp4",
                 options={"protocol_whitelist":"none"}) as video, av.open(raw, "w", format="mp4") as out:
        v = video.streams.video[0].codec_context
        if v.codec.name != "h264" or not (0 < v.width <= 4096 and 0 < v.height <= 4096 and v.width*v.height <= 8294400):
            raise ValueError("Expected H264 up to 4K")
        stream = out.add_stream("libx264", rate=25)
        stream.cctx.width, stream.cctx.height, stream.cctx.pix_fmt = 720,1280,"yuv420p"
        stream.cctx.options = {"preset":"fast","crf":"24","maxrate":"850k","bufsize":"1700k"}
        n = 0
        first = None
        for frame in video.decode(video=0):
            if frame.time is None or frame.width * frame.height > 9000000:
                raise ValueError("Invalid frame")
            if first is None:
                first = frame.time
            t = frame.time - first
            if t < start + n / 25 - 0.001:
                continue
            if t > start + n / 25 + 0.25:
                raise ValueError("Discontinuous footage")
            image = ImageOps.fit(frame.to_image(), (720,1280))
            while n < seconds * 25 and start + n / 25 <= t + 0.001:
                v = av.VideoFrame.from_image(image)
                v.pts = n
                out.mux(stream.encode(v))
                n += 1
            if n == seconds * 25:
                break
        if n < seconds * 25:
            raise ValueError("Requested range exceeds footage")
        out.mux(stream.encode())
    data = raw.getvalue()
    if len(data) > 8388608:
        raise ValueError("Shorten the cut")
    return data

def archive(root, firm, data, days):
    if not (1 <= days <= 365 and firm > 0 and root.is_dir()):
        raise ValueError("Check private mount and retention")
    folder = root / str(firm)
    if folder.is_symlink():
        raise ValueError("Invalid folder")
    folder.mkdir(mode=0o700, exist_ok=True)
    key = uuid.uuid4().hex
    video = folder / (key + ".mp4")
    digest = hashlib.sha256(data).hexdigest()
    with video.open("xb") as output:
        output.write(data)
        output.flush()
        os.fsync(output.fileno())
    if hashlib.sha256(video.read_bytes()).hexdigest() != digest:
        raise ValueError("Mount checksum mismatch")
    with video.with_suffix(".json").open("x") as f:
        json.dump(dict(firm=firm, key=key, expires=int(time.time())+86400*days, digest=digest),f)
    return key

def review(root,firm,now,purge=None):
    folder=root/str(firm)
    if folder.is_symlink() or firm<=0:
        raise ValueError("Invalid workspace")
    for meta in folder.glob("*.json"):
        key=meta.stem
        if not re.fullmatch("[a-f0-9]{32}",key) or meta.is_symlink():
            continue
        row=json.loads(meta.read_text())
        if row["key"]!=key or row["firm"]!=firm or now<row["expires"]:
            continue
        video=meta.with_suffix(".mp4")
        if video.is_symlink() or not video.is_file() or hashlib.sha256(video.read_bytes()).hexdigest()!=row["digest"]:
            raise ValueError("Review missing or altered derivative")
        if purge==key:
            video.unlink()
            meta.unlink()
        yield key

if __name__ == "__main__":
    os.umask(0o077)
    import sys, tempfile, resource
    if sys.argv[1:2] == ["--stream"]:
        resource.setrlimit(resource.RLIMIT_CPU, (45,45))
        if sys.platform == "linux":
            resource.setrlimit(resource.RLIMIT_AS, (2147483648,2147483648))
        with tempfile.TemporaryDirectory() as tmp:
            source=Path(tmp)/"input.mp4"
            blob=sys.stdin.buffer.read(8388609)
            if len(blob)>8388608:
                raise ValueError("Input too large")
            source.write_bytes(blob)
            sys.stdout.buffer.write(clip(source,float(sys.argv[2]),int(sys.argv[3])))
        sys.exit(0)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mount",type=Path)
    p.add_argument("firm",type=int)
    group=p.add_mutually_exclusive_group()
    group.add_argument("--source",type=Path)
    group.add_argument("--purge")
    p.add_argument("--start",type=float,default=0)
    p.add_argument("--seconds",type=int,default=10)
    p.add_argument("--days",type=int,default=30)
    a=p.parse_args()
    if a.source:
        print(archive(a.mount,a.firm,clip(a.source,a.start,a.seconds),a.days))
    else:
        for item in review(a.mount,a.firm,time.time(),a.purge):
            print("Purged" if item==a.purge else "Due",item)
