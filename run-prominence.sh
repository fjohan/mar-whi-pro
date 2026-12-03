#!/usr/bin/env bash
# Run after transcribe.py, from any directory.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

prompred="$HOME/data/dev/prompred"
repo="$prompred/ProcuMosPP"
export HF_HUB_OFFLINE=1
export OMP_NUM_THREADS=4
export MKL_NUM_THREADS=4

"$prompred/bin/python" -B analyze.py prepare
"$prompred/bin/python" -Bu "$repo/prompred_infer.py" \
  --checkpoint "$repo/models/prom_model_full_seed142857.pt" \
  --input_dir analysis/phrases
"$prompred/bin/python" -B analyze.py assemble
