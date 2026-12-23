#!/bin/sh
# AI4Bharat Indic Parler-TTS and Hugging Face Parler-TTS authors.
# Apache 2.0 ONNX conversion by naklitechie. See downloaded NOTICE.md.
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p .private/indic
if [ ! -x .private/indic-env/bin/python ]; then
  "${PYTHON:-python3.12}" -m venv .private/indic-env
fi
py=.private/indic-env/bin/python
if ! "$py" -c 'from importlib.metadata import version; assert [version(x) for x in ["numpy","scipy","onnxruntime","tokenizers"]]==["2.5.5","1.18.1","1.32.0","0.22.2"]' 2>/dev/null; then
  "$py" -m pip install numpy==2.5.5 scipy==1.18.1 onnxruntime==1.32.0 tokenizers==0.22.2
fi
get(){
  path=".private/indic/$1"
  if [ ! -s "$path" ]; then
    curl -fsSL --retry 3 "https://huggingface.co/$2" -o "$path.part"
    mv "$path.part" "$path"
  fi
  "$py" -I -c 'import hashlib,sys; sys.exit(0 if hashlib.file_digest(open(sys.argv[1],"rb"),"sha256").hexdigest()==sys.argv[2] else "Checksum error for "+sys.argv[1])' "$path" "$3"
}
get NOTICE.md naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/NOTICE.md 86ad5d19790f16203616d32942eb1d2d2686813bbd30f9ab5ccf250012b4db8a
get config.json naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/config.json 14b8b2352e854758fc2c6ad8bf72fb8330a8361cdcf79d7eb52a3f665e904cd2
get decoder_model_fp16.onnx naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/decoder_model_fp16.onnx af3eeab450dbb84eb8ca1d78ab4006222c9b00e63f63dd0b5cd1c87d78d9f3f4
get decoder_model_fp16.onnx.data naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/decoder_model_fp16.onnx.data b35d68816484da65dced7637b2231b4211be9a4f11ed575bbd31d023e8c777da
get decoder_with_past_model_fp16.onnx naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/decoder_with_past_model_fp16.onnx e732f286771a4d99bc0f5073ec3ebfe899dcfb8446540c904d515c878c86e0b8
get decoder_with_past_model_fp16.onnx.data naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/decoder_with_past_model_fp16.onnx.data cc50846744bf415c0991729c3daff9d318ddf14beb9caf97662034ebac1b16e5
get generation_config.json naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/generation_config.json 86d035c0fd9589d60fb763aad1feafeee2040fb9cf51515a0144816cec4d029d
get text_encoder_fp16.onnx naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/text_encoder_fp16.onnx 8ad2e2005e5246089ca7c053f616ac1eee34976f72028bc15ce171d39c10afe9
get text_encoder_fp16.onnx.data naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/text_encoder_fp16.onnx.data 88fd6c22d25e3d4110004797103f5245bb24fe422bb22420ecd04064b3403983
get tokenizer.json naklitechie/indic-parler-tts-ONNX/resolve/d4598da15f7085dc41f697e26e2bc6e944bb1a22/tokenizer.json 8b5f3a5080f95e5333930b57181cd2a9bf387632bd7b277af5d4fea59acb58de
get dac.onnx onnx-community/dac_44khz-ONNX/resolve/c831ed0363c5e97ab0026399fe0ecb01f7a392bd/onnx/decoder_model.onnx df9d3700d34b96223fe6b985ce3a0219409c4677e54300a697a1246a9504af44
get description.json google/flan-t5-large/resolve/0613663d0d48ea86ba8cb3d7a44f0f65dc596a2a/tokenizer.json fe2ebbbbde2985be723e0ce18217853e4020c5e9d35bd07be2c27ab9d3ead57a
echo "Indic Parler files verified"
