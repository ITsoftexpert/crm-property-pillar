#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p .private/kokoro
if [ ! -x .private/kokoro-env/bin/python ]; then
  "${PYTHON:-python3.12}" -m venv .private/kokoro-env
fi
if ! .private/kokoro-env/bin/python -c 'import importlib.metadata as m; assert m.version("kokoro-onnx") == "0.6.1"' 2>/dev/null; then
  .private/kokoro-env/bin/python -m pip install kokoro-onnx==0.6.1
fi
cd .private/kokoro
for f in voices-v1.0.bin kokoro-v1.0.onnx; do
  if [ ! -s "$f" ]; then
    curl -fsSL --retry 3 "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$f" -o "$f.part"
    mv "$f.part" "$f"
  fi
done
verify() {
  if command -v sha256sum >/dev/null; then sha256sum -c -
  else shasum -a 256 -c -
  fi
}
verify <<'SUM'
bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d  voices-v1.0.bin
7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5  kokoro-v1.0.onnx
SUM
cd ../..
echo '{"text":"Welcome to your tour.","lang":"en","voice":"af_heart"}' | .private/kokoro-env/bin/python kokoro_worker.py | grep -q '^UklG'
echo "Kokoro ready"
