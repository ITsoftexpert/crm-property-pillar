# Isolated worker policy. Disable unused Pillow image arithmetic in every entry point.
import sys
sys.modules["PIL.ImageMath"] = None
sys.modules["PIL._imagingmath"] = None
from io import BytesIO
from pathlib import Path
import os
import shutil
import subprocess

def scan(blob, page):
    def invoke(args, data):
        return subprocess.run(args, input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              timeout=10, check=True).stdout
    binary = Path(__file__).parent / ".private" / "ocr36"
    if sys.platform=="darwin" and binary.is_file():
        return invoke([str(binary), str(page)],blob.getvalue()).decode().strip()
    if not shutil.which("pdftoppm") or not shutil.which("tesseract"):
        return ""
    image=invoke(["pdftoppm","-scale-to","1850","-f",str(page),"-l",str(page),"-singlefile","-gray","-"],blob.getvalue())
    return invoke(["tesseract","stdin","stdout","-l",os.environ.get("PILLAR_OCR_LANG","eng")],image).decode().strip()

blob = BytesIO(sys.stdin.buffer.read(8*1024*1024+1))
if not 0 < blob.getbuffer().nbytes <= 8*1024*1024:
    raise ValueError("Invalid media size")
if sys.argv[1] == 'pdf':
    if sys.platform == "linux":
        import resource
        resource.setrlimit(resource.RLIMIT_AS,(1536*1024*1024,1536*1024*1024))
        resource.setrlimit(resource.RLIMIT_CPU,(45,45))
    from pypdf import PdfReader
    reader = PdfReader(blob)
    if reader.is_encrypted or len(reader.pages)>60:
        raise ValueError("Encrypted or over 60 pages")
    chunks = []
    scanned=0
    for i,page in enumerate(reader.pages):
        text = (page.extract_text() or '').strip()
        if not text:
            scanned+=1
            if scanned>10:
                raise ValueError("Split scanned documents into ten-page sections")
            text=scan(blob,i+1)
            if text:
                text="OCR - verify against original\n"+text
        if text:
            chunks.append('[Page %s]\n%s'%(i+1,text))
        if sum(map(len,chunks))>60000:
            raise ValueError('Split large document')
    print('\n'.join(chunks))
else:
    import av
    import numpy as np
    from faster_whisper import WhisperModel
    parts=[]
    resample=av.AudioResampler(format='s16', layout='mono', rate=16000)
    count=0
    with av.open(blob,mode='r',format=None,options={'protocol_whitelist':'file_disabled'}) as audio:
        for frame in audio.decode(audio=0):
            for segment in resample.resample(frame):
                count+=segment.samples
                if count>16000*(600 if sys.argv[1]=='call' else 32 if sys.argv[1]=='helpvoice' else 120):
                    raise ValueError('Audio exceeds duration limit')
                parts.append(segment.to_ndarray().flatten())
    interactive=sys.argv[1] in ('helpvoice','voice')
    mode=sys.argv[2] if interactive and len(sys.argv)>2 else 'auto'
    language='hi' if mode in ('hi','hindi') else 'en' if mode=='en' else None
    private=Path(__file__).parent/'.private'
    custom=os.environ.get('PILLAR_HELP_WHISPER_DIR') if interactive else None
    small=private/'speech-small'
    selected=small if interactive and (small/'.verified').is_file() else private/'whisper'
    model=WhisperModel(custom or str(selected),device='cpu',compute_type='int8',cpu_threads=4,local_files_only=True)
    samples=np.concatenate(parts).astype(np.float32)/32768
    enhanced=interactive and (custom or selected==small)
    if enhanced:
        # Preserve language detection for other languages. Bias Hindi recognition
        # towards common business vocabulary without rewriting the transcript.
        opts=dict(beam_size=5,temperature=0,condition_on_previous_text=False)
        if language is None:
            segments,info=model.transcribe(samples,**opts)
            if info.language=='hi':
                language='hi'
        if language is not None:
            hints='लीड, ग्राहक, प्रोजेक्ट, इन्वेंटरी, साइट विज़िट, शेड्यूल, बुकिंग, भुगतान, रसीद, ब्रोकर, रिपोर्ट, व्हाट्सऐप, फॉलो अप।' if language=='hi' else None
            segments,_=model.transcribe(samples,language=language,initial_prompt=hints,**opts)
    else:
        segments,_=model.transcribe(samples,beam_size=3,language=language)
    print(' '.join(s.text.strip() for s in segments if s.no_speech_prob<0.7))
