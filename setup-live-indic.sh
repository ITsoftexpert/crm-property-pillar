#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
test "$(uname -sm)" = 'Darwin arm64' || { echo 'Requires an Apple Silicon Mac with Metal'; exit 1; }
py=.private/indic-env/bin/python
if ! test -s .private/indic/dac.onnx || ! test -x "$py"; then sh setup-indic.sh; fi
if ! "$py" -I -c 'from importlib.metadata import version; assert version("mlx")=="0.33.0" and version("onnx")=="1.24.0"' 2>/dev/null; then
  "$py" -m pip install mlx==0.33.0 onnx==1.24.0
fi
"$py" -I -B live_indic.py --check
touch .private/indic/.live-mlx-ready
