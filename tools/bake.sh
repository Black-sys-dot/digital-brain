#!/bin/bash
# Re-bakes the island's lighting. Run it after changing anything in src/scene/island.js.
# Needs Blender, ImageMagick and Intel Open Image Denoise (oidnDenoise).
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p public/light
node tools/bake-export.js "$T/island.json"
blender -b --factory-startup -P tools/bake.py --python-exit-code 1 -- "$T/island.json" "$PWD/public/light" | grep -E '^bak'
for n in solid floor rug; do
  magick "$T/island.json.$n.exr" -alpha off -endian LSB "$T/$n.pfm"
  oidnDenoise -hdr "$T/$n.pfm" -o "$T/$n-clean.pfm" > /dev/null
  # Quarter strength, then sRGB: keeps bright spots within an 8-bit image.
  magick "$T/$n-clean.pfm" -set colorspace RGB -evaluate multiply 0.25 -clamp -colorspace sRGB -depth 8 -quality 90 "public/light/$n.webp"
done
ls -lh public/light
