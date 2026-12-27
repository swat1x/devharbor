#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
machine="$(uname -m)"
case "$machine" in
  arm64) arch=arm64; name=Apple-Silicon ;;
  x86_64) arch=x64; name=Intel ;;
  *) echo "Unsupported macOS architecture"; exit 1 ;;
esac
app="${DEVHARBOR_OUT:-release}/DevHarbor-darwin-$arch/DevHarbor.app"
file="DevHarbor-macOS-$name"
mkdir -p build/artifacts
plutil -lint "$app/Contents/Info.plist"
test ! -d "$app/Contents/Frameworks"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict --verbose=2 "$app"
lipo "$app/Contents/MacOS/DevHarbor" -verify_arch "$machine"
node installer/dmg-artwork.mjs
python3 -m venv build/dmg-env
python=build/dmg-env/bin/python
"$python" -m pip install --disable-pip-version-check --only-binary=:all: --require-hashes -r installer/dmg-requirements.txt
"$python" installer/dmg.py "$app" "build/artifacts/$file.dmg" "$machine"
ditto -c -k --sequesterRsrc --keepParent "$app" "build/artifacts/$file.zip"
unzip -tq "build/artifacts/$file.zip"
