"""Private local phone renderer, one JSON request per line."""
import sys
import io
import json
import base64
import wave
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import indic_worker as w
from indic_mlx import Decoder, Vocoder, mx

mx.set_cache_limit(128 * 1024**2)
speakers = {}
for name in ("Divya", "Rohit"):
    path = w.folder / (name + ".npy")
    if not path.exists():
        w.np.save(path, w.description(name)[0])
    speakers[name] = w.np.load(path, allow_pickle=False)
decoder = Decoder(w.folder, 8)
dac = Vocoder(w.folder)


def phone(voice, text):
    if not 0 < len(text) <= 160:
        raise ValueError("Invalid length")
    codes = decoder.codes(w.tokenizer.encode(text).ids, speakers[voice], 42,
                          min(1300, max(460, len(text)*13+100)))
    audio = w.resample_poly(dac.decode(codes), 80, 441)
    if not w.np.isfinite(audio).all():
        raise ValueError("Invalid audio")
    active = w.np.flatnonzero(abs(audio) > 0.011)
    audio = audio[max(0, active[0]-440):active[-1]+1200]
    if len(audio) < 8000 * len(text)/26:
        raise ValueError("Incomplete audio")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as out:
        out.setparams((1, 2, 8000, 0, "NONE", ""))
        out.writeframes((w.np.clip(audio, -1, 1)*32767).astype("<i2").tobytes())
    return base64.b64encode(buf.getvalue()).decode("ascii")


if __name__ == "__main__":
    if "--check" in sys.argv:
        for voice in speakers:
            assert phone(voice, "आपका बजट क्या है?")
            print(voice, "ready", flush=True)
        sys.exit()
    for line in sys.stdin:
        try:
            print(phone(**json.loads(line)), flush=True)
        except Exception:
            print("error", flush=True)
