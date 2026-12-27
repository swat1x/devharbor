#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
case "$(uname -m)" in
  arm64) arch=arm64; name=Apple-Silicon ;;
  x86_64) arch=x64; name=Intel ;;
  *) echo "Unsupported macOS architecture"; exit 1 ;;
esac
app="${DEVHARBOR_OUT:-release}/DevHarbor-darwin-$arch/DevHarbor.app"
file="DevHarbor-macOS-$name"
mkdir -p build/artifacts
stage="$(mktemp -d "$PWD/build/dmg.XXXXXX")"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict --verbose=2 "$app"
lipo "$app/Contents/MacOS/DevHarbor" -verify_arch "$(uname -m)"
ditto "$app" "$stage/DevHarbor.app"
ln -s /Applications "$stage/Applications"
hdiutil create -quiet -ov -format UDZO -fs HFS+ -volname DevHarbor -srcfolder "$stage" "build/artifacts/$file.dmg"
hdiutil verify "build/artifacts/$file.dmg"
ditto -c -k --sequesterRsrc --keepParent "$app" "build/artifacts/$file.zip"
unzip -tq "build/artifacts/$file.zip"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  node installer/smoke.mjs "$app/Contents/MacOS/DevHarbor"
fi
