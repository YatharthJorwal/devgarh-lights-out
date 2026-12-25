#!/bin/bash
# Copies exactly what gets published into ../dist
set -e; cd "$(dirname "$0")/.."; rm -rf ../dist; mkdir -p ../dist
cp index.html ../dist/; cp -R src assets credits ../dist/
find ../dist -type f | wc -l; du -sh ../dist; find ../dist -type f ! -regex '.*\.\(html\|js\|css\|json\|webp\|jpg\|png\|mp3\|svg\)' 
