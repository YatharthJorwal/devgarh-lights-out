#!/bin/sh
# Rebuild the Matron. Needs: bpy 5.3 (pip install bpy) in /tmp/bpyenv and the makehuman repo unpacked under $MH (see matron-1-body.py).
# Steps 1 and 2 (body, cloth simulation, ~10 min) only when asked: tools/matron-build.sh all
set -e; cd "$(dirname "$0")/.."; PY=${PY:-/tmp/bpyenv/bin/python}; export WORK=${WORK:-/tmp/raw/creature/work}
if [ "$1" = all ]; then $PY tools/matron-1-body.py; for p in bodice skirt apron bib veil; do $PY tools/matron-2-cloth.py $p; done; fi
$PY tools/matron-3-skin.py | grep -v px/unit; $PY tools/matron-4-dress.py
npx gltf-transform meshopt $WORK/matron.glb $WORK/matron-c.glb --level high >/dev/null; node tools/pack-glb.mjs $WORK/matron-c.glb assets/models/matron_body.json; node tools/matron-lod.mjs $WORK/matron-c.glb assets/models/matron_lod.json
ls -la assets/models/matron_* assets/tex/matron_* | awk '{s+=$5; print $5, $9} END {print s/1024 " KB total"}'
