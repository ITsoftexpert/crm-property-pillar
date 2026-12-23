"""Run from the project root with the chosen engine's private Python environment."""
import argparse
import base64
import io
import json
from pathlib import Path
import time
import wave

scripts = {
    "hindi": "नमस्ते। क्या आप कल घर देखने आना चाहेंगे?",
    "hi": "आपको फ्लैट पसंद आया? चलिए, साइट विज़िट प्लान करते हैं।",
    "en": "Hello! Would you like to visit the property tomorrow?",
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("Kokoro", "Indic"))
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if args.engine == "Kokoro":
        from kokoro_worker import render
    else:
        from indic_worker import render
    dest = Path(__file__).resolve().parent / ".private" / "benchmark" / args.engine
    dest.mkdir(parents=True, exist_ok=True)
    results = []
    for lang, text in scripts.items():
        for gender in ("male", "female"):
            if args.engine == "Kokoro":
                speaker = "hf_beta" if gender == "female" else "hm_omega"
            elif lang == "en":
                speaker = "Mary" if gender == "female" else "Thoma"
            else:
                speaker = "Divya" if gender == "female" else "Rohit"
            start = time.perf_counter()
            record = {"voice":speaker,"language":lang,"script":text,"seed":args.seed}
            try:
                clip = base64.b64decode(render(dict(text=text,lang=lang,voice=speaker,seed=args.seed)))
                with wave.open(io.BytesIO(clip)) as raw:
                    record["seconds"] = round(raw.getnframes()/raw.getframerate(),2)
                filename = f"{lang}-{gender}-{args.engine}-{args.seed}.wav"
                (dest/filename).write_bytes(clip)
                record["sample"] = filename
            except Exception as error:
                record["error"] = str(error)
            record["renderSeconds"] = round(time.perf_counter()-start,2)
            results.append(record)
            print(record, flush=True)
            (dest/f"results-{args.seed}.json").write_text(json.dumps(results, ensure_ascii=False, indent=2))
    if any("error" in row for row in results):
        raise SystemExit(1)


if __name__=="__main__":
    main()
