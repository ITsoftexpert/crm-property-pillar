from media37 import clip,archive,review
import av, tempfile, time, sys, subprocess
from pathlib import Path
from PIL import Image

with tempfile.TemporaryDirectory() as folder:
    root=Path(folder)
    source=root/"sample.mp4"
    with av.open(str(source),"w") as out:
        stream=out.add_stream("libx264",rate=25)
        stream.cctx.width,stream.cctx.height=320,240
        for n in range(110):
            frame=av.VideoFrame.from_image(Image.new("RGB",(320,240),(n,54,60)))
            out.mux(stream.encode(frame))
        out.mux(stream.encode())
    data=clip(source,1,3)
    cut=subprocess.check_output([sys.executable,"-I","-B","media37.py","--stream","1","3"],input=source.read_bytes())
    assert subprocess.check_output([sys.executable,"publish_media.py","Instagram","Reel"],input=cut)==cut
    assert subprocess.check_output([sys.executable,"publish_media.py","Instagram","Reel"],input=data)==data
    key=archive(root,7,data,1)
    now=time.time()
    assert not list(review(root,7,now,key))
    assert not list(review(root,8,now+90000,key))
    assert list(review(root,7,now+90000))==[key]
    assert list(review(root,7,now+90000,key))==[key]
    assert source.exists() and not list((root/"7").iterdir())
    print("Portrait cut, publisher validation, archive retention and scoped purge passed")
