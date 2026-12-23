"""Local, sequential speech worker. No transcript or generated audio is stored."""
import base64
import io
import json
import os
import re
import sys
import wave
from pathlib import Path

import numpy as np
import onnxruntime as ort
ort.disable_telemetry_events()
from kokoro_onnx import Kokoro

root = Path(os.environ.get("PILLAR_KOKORO_ROOT", Path(__file__).resolve().parent)) / ".private" / "kokoro"
engine = Kokoro(str(root / "kokoro-v1.0.onnx"), str(root / "voices-v1.0.bin"))

# Tour scripts use Devanagari. Normalize frequent Roman Hindi assistant terms
# before eSpeak language switching so English CRM labels stay intelligible.
words = dict(pair.split(":") for pair in """
aap:आप aapko:आपको aapka:आपका apna:अपना apni:अपनी apne:अपने
aaj:आज kal:कल ab:अब yeh:यह hai:है hain:हैं ka:का ki:की ke:के
liye:लिए ko:को se:से par:पर mein:में mai:मैं nahi:नहीं aur:और
ya:या kare:करें karen:करें karein:करें karo:करो kar:कर sakte:सकते
karke:करके kijiye:कीजिए pehle:पहले phir:फिर fir:फिर bhi:भी
baad:बाद kaise:कैसे kya:क्या naya:नया nayi:नई nai:नई ek:एक
dekhein:देखें kholen:खोलें kholein:खोलें yahan:यहाँ yahaan:यहाँ
upar:ऊपर neeche:नीचे jaayein:जाएँ jayein:जाएँ hoga:होगा
chunein:चुनें daalein:डालें banayein:बनाएँ jodein:जोड़ें
crm:सीआरएम ai:एआई leads:लीड्स lead:लीड site:साइट visit:विज़िट
schedule:शेड्यूल button:बटन click:क्लिक save:सेव add:ऐड
kitna:कितना kitne:कितने kitni:कितनी chahiye:चाहिए batayein:बताइए
bataiye:बताइए batayen:बताइए bata:बता sakta:सकता sakti:सकती hoon:हूँ
main:मैं kaunsa:कौनसा dusra:दूसरा doosra:दूसरा doosri:दूसरी hua:हुआ hui:हुई
karegi:करेगी karun:करूँ poochhein:पूछें bhejein:भेजें paas:पास ghar:घर
kal:कल baje:बजे kab:कब theek:ठीक mujhe:मुझे namaste:नमस्ते ji:जी
achha:अच्छा achhi:अच्छी dekhna:देखना humein:हमें chahein:चाहें
aapki:आपकी aapke:आपके liye:लिए confirm:कन्फर्म time:टाइम
budget:बजट project:प्रोजेक्ट flat:फ्लैट booking:बुकिंग unit:यूनिट
lakh:लाख lakhs:लाख crore:करोड़ crores:करोड़ whatsapp:वॉट्सऐप
floor:फ्लोर plan:प्लान price:प्राइस payment:पेमेंट call:कॉल
bhk:बीएचके rera:रेरा emi:ईएमआई available:अवेलेबल details:डिटेल्स
""".split())


def amount(match, english):
    value = match[1].replace(",", "")
    n = int(value)
    units = ["crore", "lakh", "thousand"] if english else ["करोड़", "लाख", "हज़ार"]
    parts = []
    for unit, label in zip((10000000, 100000, 1000), units):
        count, n = divmod(n, unit)
        if count:
            parts.extend([str(count), label])
    if n or not parts:
        parts.append(str(n))
    parts.append("rupees" if english else "रुपये")
    if match[2]:
        paise = int(match[2].ljust(2, "0"))
        if paise:
            parts.extend([str(paise), "paise" if english else "पैसे"])
    return " ".join(parts)


def prepare(text, mode, female):
    text = text.replace("।", ". ").replace("→", ", ").replace(" · ", ", ")
    text = re.sub(r"₹\s*(\d+(?:,\d+)*)(?:\.(\d{1,2}))?(?![\d]|\.\d)", lambda m: amount(m, mode == "en"), text)
    if mode == "en":
        return re.sub(r"(?i)BHK", " B H K", text).replace("₹", "rupees ")
    # Only rewrite speech, never modify persisted sales answers or amounts.
    text = re.sub(r"(?i)\b(?:aapko )?kitne bhk(?: ka flat)? chahiye", "आपको कितने बेडरूम वाला घर चाहिए", text)
    text = re.sub(r"(?i)\bmain (.*?) sakta hoon", r"मैं \1 " + ("सकती हूँ" if female else "सकता हूँ"), text)
    text = re.sub(r"(?i)\bsite visit schedule (?:karein|karen|kare)\b", "साइट देखने का टाइम तय करें", text)
    text = re.sub(r"(?i)\b(\d+)\s*bhk\b", r"\1 बी, एच, के", text)
    return re.sub(r"[a-zA-Z]+", lambda m: words.get(m[0].lower(), m[0]), text)


def render(data):
    indian = data["voice"].startswith("h")
    text = prepare(data["text"], data["lang"], data["voice"].startswith("hf"))
    text = text.replace("फ्लैट","फ़्लैट").replace("फ्लोर","फ़्लोर")
    phones = engine.tokenizer.phonemize(text, "hi" if indian else "en-us")
    phones = re.sub(r"\((?:en|hi|en-us|en-gb)\)", "", phones)
    phones = phones.replace("sˈaːɪʈ ʋˈɪzɪʈ", "sˈaɪt vˈɪzɪt")
    if not 1 <= len(phones) <= 500:
        raise ValueError()
    audio, hz = engine.create(phones, data["voice"], is_phonemes=True, speed=0.96 if indian else 1)
    if data.get("phone"):
        # Band-limit before downsampling for narrowband telephone playback.
        kernel = np.sinc(np.arange(-36, 37)*.29)*np.hamming(73)
        audio = np.convolve(audio, kernel/kernel.sum(), mode="same")[::3]
        hz //= 3
    audio = np.pad(audio, (0, hz//5))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 2, hz, 0, "NONE", ""))
        wav.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
    return base64.b64encode(buf.getvalue()).decode("ascii")


if __name__ == "__main__":
    for line in sys.stdin:
        try:
            print(render(json.loads(line)), flush=True)
        except Exception:
            print("error", flush=True)
