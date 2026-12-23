#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
python3.14 -m venv .private/voice26
.private/voice26/bin/python -m pip install --only-binary=:all: piper-tts==1.9.2
mkdir -p .private/voice26/models
.private/voice26/bin/python -m piper.download_voices --data-dir .private/voice26/models en_US-ljspeech-medium
.private/voice26/bin/python -m piper.download_voices --data-dir .private/voice26/models hi_IN-priyamvada-medium
cd .private/voice26/models
shasum -a 256 -c <<'CHECK'
6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22  en_US-ljspeech-medium.onnx
141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860  en_US-ljspeech-medium.onnx.json
aa63bcf2cd493b55a450f280e23cf77f03afc9af7015e6e5acd43b652f166c88  hi_IN-priyamvada-medium.onnx
5efc0ccf7529f3528996d46e0fac1f969f681d44a8e55bfa6236ff8841b5d52d  hi_IN-priyamvada-medium.onnx.json
CHECK
