"""Create a concept poster or a narrated portrait reel. JSON in, binary out."""
# Isolated worker policy. Disable unused Pillow image arithmetic in every entry point.
import sys
sys.modules["PIL.ImageMath"] = None
sys.modules["PIL._imagingmath"] = None
import io
import json
import subprocess
import tempfile
import math
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw, ImageFont

data = json.load(sys.stdin)
reel = data['kind'] == 'Reel'
index = data['index']
w, h = (720, 1280) if reel else (1080, 1350)
mac = sys.platform == 'darwin'
fontdir = Path('/System/Library/Fonts/Supplemental' if mac else '/usr/share/fonts/truetype/dejavu')
inks = [
    ('#142d33', '#4c8179', '#ffdea2', '#f4ede1'),
    ('#26263a', '#936366', '#f8c292', '#fff0ea'),
    ('#102542', '#385487', '#ffcc76', '#e0e9f0'),
    ('#252c22', '#7d885d', '#fdd5a5', '#f3edda'),
    ('#412d2c', '#b46145', '#f3c77d', '#fff6e7')]
ink, mid, sun, paper = inks[index % len(inks)]
pad = w // 14

def font(size, bold=False):
    name = ('Arial Bold.ttf' if bold else 'Arial.ttf') if mac else ('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf')
    return ImageFont.truetype(str(fontdir / name), size)

def lines(draw, text, top, size, height, color, bold=False):
    for scale in range(size, 13, -2):
        f = font(scale, bold)
        rows = []
        for word in text.split():
            if rows and draw.textlength(rows[-1]+' '+word, font=f) <= w-pad*2:
                rows[-1] += ' '+word
            else:
                rows.append(word)
        if len(rows)*scale*1.2<=height and all(draw.textlength(r,font=f)<=w-pad*2 for r in rows):
            for i, row in enumerate(rows):
                draw.text((pad,top+i*scale*1.2),row,font=f,fill=color,anchor='lt')
            return
    raise ValueError('Copy is too long')

def scene(stage):
    img = Image.new('RGB',(w,h),ink)
    d = ImageDraw.Draw(img)
    d.rectangle((0,h*.42,w,h*.855),fill=mid)
    cx, cy, radius = w*(.2 if index%2 else .78), h*.52, w*.14
    d.ellipse((cx-radius,cy-radius,cx+radius,cy+radius),fill=sun)
    for i in range(5):
        x = int((i-.22)*w*.23)
        y = int(h*(.68-.19*math.sin((i+index*.7)*1.3)**2))
        width = int(w*.215)
        d.rectangle((x,y,x+width,h*.86),fill=ink)
        d.polygon([(x,y),(x+width*.22,y-14),(x+width*.22,h*.86),(x,h*.86)],fill=paper)
        for k in range(y+16,int(h*.84),32):
            for j in range(4):
                a=x+int(width*(.32+j*.163))
                d.rectangle((a,k,a+int(width*.09),k+16), fill=sun if (i+j+k+index)%5==0 else mid)
            d.rectangle((x+width*.22,k+19,x+width+6,k+21),fill=paper)
    d.rectangle((0,h*.84,w,h),fill=ink)
    lines(d,data['project'],pad,int(w*.036),h*.07,sun,True)
    d.rectangle((pad,h*.137,pad+86,h*.141),fill=sun)
    lines(d,[data['headline'],data['body'],data['cta']][stage],h*.18,int(w*.082),h*.21,paper,True)
    if not reel:
        lines(d, data['body'], h*.305, int(w*.033), h*.093, paper)
    lines(d,data['cta'] if not reel else data['topic'],h*.872,int(w*.045),h*.067,sun,True)
    lines(d,"CONCEPT ILLUSTRATION    /    "+str(index+1).zfill(2),h*.958,17,34,paper)
    return img

def speech():
    if data.get("speaker"):
        import base64, wave
        with wave.open(io.BytesIO(base64.b64decode(data["voiceWav"], validate=True)), "rb") as src:
            if (src.getframerate(), src.getnchannels(), src.getsampwidth()) != (24000,1,2):
                raise ValueError("Invalid AI narration")
            voice=np.frombuffer(src.readframes(src.getnframes()), dtype="<i2").astype(np.float32)/32768
            if len(voice)<12000 or np.max(np.abs(voice))<0.004:
                raise ValueError("Empty AI narration")
            return voice
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)
        hindi=data.get('voice') in ('Hindi','Hinglish')
        words = ' '.join((data.get('script') or data['body']+' '+data['cta']).replace('[','').replace(']','').split())
        script=path/'copy.txt'
        script.write_text(words)
        runtime=Path(__file__).resolve().parent/'.private'/'voice26'
        model=runtime/'models'/('hi_IN-priyamvada-medium.onnx' if hindi else 'en_US-ljspeech-medium.onnx')
        piper=runtime/'bin'/'piper'
        if piper.is_file() and model.is_file() and model.with_suffix('.onnx.json').is_file():
            audio=path/'voice.wav'
            command=[str(piper),'-m',str(model),'-i',str(script),'-f',str(audio)]
        else:
            audio=path/('voice.aiff' if mac else 'voice.wav')
            command=(['/usr/bin/say','-v','Lekha' if hindi else 'Rishi','-r','160','-o',str(audio)] if mac else
                     ['/usr/bin/espeak-ng','-v','hi' if hindi else 'en','-s','155','-w',str(audio)])
            command+=['-f',str(script)]
        subprocess.run(command,check=True,timeout=35,stdout=subprocess.DEVNULL)
        with av.open(str(audio)) as src:
            resampler=av.AudioResampler(format='fltp',layout='mono',rate=24000)
            samples=[part.to_ndarray()[0] for frame in src.decode(audio=0) for part in resampler.resample(frame)]
        voice=np.concatenate(samples)
        if len(voice)<12000 or np.max(np.abs(voice))<0.004:
            raise ValueError('Speech synthesis unavailable')
        return voice

if not reel:
    scene(0).save(sys.stdout.buffer,format='PNG')
else:
    voice=speech()
    duration=max(12,math.ceil(len(voice)/24000)+2)
    if duration>30:
        raise ValueError('Shorten narration')
    buf=io.BytesIO()
    with av.open(buf,'w',format='mp4') as container:
        fps=25
        video=container.add_stream('libx264',rate=fps)
        video.cctx.width=w
        video.cctx.height=h
        video.cctx.pix_fmt='yuv420p'
        video.cctx.options={'preset':'veryfast','crf':'23','threads':'2'}
        audio=container.add_stream('aac',rate=24000)
        audio.cctx.layout='mono'
        audio.cctx.bit_rate=64000
        pcm=np.zeros(duration*24000,dtype='float32')
        pcm[24000:24000+len(voice)]=voice
        frames=[scene(i) for i in range(3)]
        for i in range(duration*fps):
            t=i/fps
            stage=0 if t<2.5 else 1 if t<duration-3 else 2
            image=frames[stage].copy()
            transition = t - (2.5 if stage == 1 else duration-3)
            if stage and 0 <= transition < .45:
                image = Image.blend(frames[stage-1], image, transition / .45)
            # A slow camera push keeps the architectural illustration in motion.
            zoom = 1 + .035 * t / duration
            margin = int(w * (zoom-1)/2)
            if margin:
                image=image.crop((margin,margin,w-margin,h-margin)).resize((w,h),Image.Resampling.BILINEAR)
            d=ImageDraw.Draw(image)
            d.rectangle((0,h-6,w*t/duration,h),fill=sun)
            d.rectangle((pad,h*.137,pad+86+int(74*(1+math.sin(t))),h*.141),fill=sun)
            frame=av.VideoFrame.from_image(image)
            frame.pts=i
            for packet in video.encode(frame):
                container.mux(packet)
            start=i*960
            af=av.AudioFrame.from_ndarray(pcm[None,start:start+960],format='fltp',layout='mono')
            af.sample_rate=24000
            af.pts=start
            for packet in audio.encode(af):
                container.mux(packet)
        for stream in (video,audio):
            for packet in stream.encode():
                container.mux(packet)
    sys.stdout.buffer.write(buf.getvalue())
