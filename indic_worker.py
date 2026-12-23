"""Offline AI4Bharat Indic Parler-TTS. FP16 ONNX export, FLAN-T5 caption and DAC."""
import base64
import io
import json
import os
import sys
import wave
from pathlib import Path
from functools import lru_cache

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
from scipy.signal import resample_poly

ort.disable_telemetry_events()
folder = Path(os.environ.get("PILLAR_INDIC_ROOT", Path(__file__).resolve().parent)) / ".private" / "indic"
tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
caption = Tokenizer.from_file(str(folder / "description.json"))
profiles = {"Divya":"female", "Rohit":"male", "Mary":"female", "Thoma":"male"}


def session(name):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    opts.enable_cpu_mem_arena = True
    opts.add_session_config_entry("session.intra_op.allow_spinning","0")
    return ort.InferenceSession(str(folder / (name+".onnx")), sess_options=opts, providers=["CPUExecutionProvider"])


@lru_cache(maxsize=4)
def description(voice):
    prompt = f"{voice} speaks in a natural, warm and conversational {profiles[voice]} voice with a clear Indian accent and a moderate pace. The recording is very clear, close up, with no background noise."
    ids = np.array([caption.encode(prompt).ids],dtype=np.int64)
    mask = np.ones_like(ids)
    enc = session("text_encoder_fp16")
    hidden = enc.run(None, {"input_ids":ids,"attention_mask":mask})[0]
    if not np.isfinite(hidden).all():
        raise ValueError("Description failed")
    return hidden,mask


def generate(text, voice, seed):
    hidden, mask = description(voice)
    first = session("decoder_model_fp16")
    ids = np.array([tokenizer.encode(text).ids],dtype=np.int64)
    x = np.full((1,9,1),1025,dtype=np.int64)
    result = first.run(None,dict(codec_input_ids=x,prompt_input_ids=ids,
        prompt_attention_mask=np.ones_like(ids),encoder_hidden_states=hidden,encoder_attention_mask=mask))
    del first
    step=session("decoder_with_past_model_fp16")
    rng = np.random.default_rng(seed)
    sequence=[]
    stop=None
    # Each of the nine DAC codebooks starts one frame later than the previous one.
    names=[a.name for a in step.get_inputs() if a.name.startswith("past_key_values")]
    for i in range(min(1500, max(430, len(text)*9+100))):
        scores = result[0][:,-1,:1025].astype(np.float64)
        if not np.isfinite(scores).all():
            raise ValueError("Invalid logits")
        scores[1:,1024]=-np.inf
        top=np.argpartition(scores,-50,axis=1)[:,-50:]
        pick=np.take_along_axis(scores,top,axis=1)+1.0*rng.gumbel(size=top.shape)
        tokens=top[np.arange(9),pick.argmax(axis=1)]
        if stop is None and tokens[0]==1024:
            stop=i
        tokens[i+1:]=1025
        if stop is not None:
            tokens[:i-stop+1]=1024
        sequence.append(tokens)
        if stop is not None and i>=stop+7:
            break
        n=ids.size+i+1
        feed=dict(zip(names,result[1:],strict=True))
        feed.update(codec_input_ids=tokens.reshape(1,9,1), attention_mask=np.ones((1,n+1),dtype=np.int64),
                    encoder_attention_mask=mask,cache_position=np.array([n],dtype=np.int64))
        result=step.run(None,feed)
    if stop is None or stop<20:
        raise ValueError("Speech did not finish")
    codes=np.stack([np.asarray(sequence)[j:j+stop,j] for j in range(9)])[None]
    del step
    dac=session("dac")
    audio=dac.run(None,{dac.get_inputs()[0].name:codes})[0].reshape(-1)
    if not np.isfinite(audio).all() or np.max(np.abs(audio))<.01:
        raise ValueError("No audio")
    return resample_poly(audio,80,147)


def render(data):
    text=data["text"].replace("फ्लैट","फ़्लैट").replace("फ्लोर","फ़्लोर")
    voice=data["voice"]
    audio=generate(text,voice,int(data.get("seed",17 if voice=="Divya" and data.get("lang")=="hi" else 42)))
    if len(audio)/24000 < len(text)/26:
        raise ValueError("Speech too short, review text")
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setparams((1,2,24000,0,"NONE",""))
        w.writeframes((np.clip(audio,-1,1)*32767).astype("<i2").tobytes())
    return base64.b64encode(buf.getvalue()).decode("ascii")


if __name__=="__main__":
    for line in sys.stdin:
        try:
            print(render(json.loads(line)),flush=True)
        except Exception:
            print("error",flush=True)
