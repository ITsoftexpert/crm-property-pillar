#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
mkdir -p .private/whisper
if command -v swiftc >/dev/null; then swiftc -O ocr36.swift -o .private/ocr36; fi
python3.14 -m venv .private/media18
.private/media18/bin/python -m pip install --only-binary=:all: -r requirements.txt
for file in config.json vocabulary.txt tokenizer.json model.bin; do
 if [[ ! -s ".private/whisper/$file" ]]; then
  curl -fsSL --retry 2 "https://huggingface.co/Systran/faster-whisper-tiny/resolve/main/$file" -o ".private/whisper/$file.part"
  mv ".private/whisper/$file.part" ".private/whisper/$file"
 fi
done
(cd .private/whisper && shasum -a 256 -c ../../whisper.sha256)
