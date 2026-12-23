#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
mkdir -p .private/speech-small
cd .private/speech-small
for file in config.json vocabulary.txt tokenizer.json model.bin; do
 if [[ ! -s "$file" ]]; then
  curl -fsSL --retry 3 "https://huggingface.co/Systran/faster-whisper-small/resolve/536b0662742c02347bc0e980a01041f333bce120/$file" -o "$file.part"
  mv "$file.part" "$file"
 fi
done
shasum -a 256 -c - <<'SUM'
b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828  config.json
34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913  vocabulary.txt
fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab  tokenizer.json
3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671  model.bin
SUM
touch .verified
