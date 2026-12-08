#!/usr/bin/env bash
# Build Release do ReCall e gera DMG com seta → Applications.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$ROOT/../.." && pwd)"
SCHEME="ReCall"
CONFIG="Release"
DERIVED="$ROOT/build/DerivedData"
STAGE="$ROOT/build/dmg-stage"
OUT_DIR="$REPO_ROOT/dist"
VERSION="0.1.1"
DMG_NAME="ReCall-${VERSION}.dmg"
DMG_PATH="$OUT_DIR/$DMG_NAME"
RW_DMG="$ROOT/build/ReCall-rw.dmg"
BG_PNG="$ROOT/build/dmg-background.png"
VOLNAME="ReCall"
MOUNT="/Volumes/${VOLNAME}"

mkdir -p "$DERIVED" "$OUT_DIR" "$ROOT/build"
rm -rf "$STAGE"
mkdir -p "$STAGE"

echo "==> xcodebuild ($CONFIG)"
xcodebuild \
  -project "$ROOT/ReCall.xcodeproj" \
  -scheme "$SCHEME" \
  -configuration "$CONFIG" \
  -derivedDataPath "$DERIVED" \
  -destination 'platform=macOS' \
  CODE_SIGN_IDENTITY="-" \
  CODE_SIGNING_ALLOWED=YES \
  CODE_SIGNING_REQUIRED=NO \
  build

APP_PATH=$(find "$DERIVED/Build/Products/$CONFIG" -maxdepth 1 -name 'ReCall.app' -type d | head -1)
if [[ -z "$APP_PATH" || ! -d "$APP_PATH" ]]; then
  echo "ReCall.app nao encontrado em $DERIVED/Build/Products/$CONFIG" >&2
  exit 1
fi

echo "==> fundo com seta"
python3 "$ROOT/scripts/dmg-background.py" "$BG_PNG"

echo "==> staging"
ditto "$APP_PATH" "$STAGE/ReCall.app"
ln -sf /Applications "$STAGE/Applications"
mkdir -p "$STAGE/.background"
cp "$BG_PNG" "$STAGE/.background/background.png"

# volume grande o bastante; depois compactamos
rm -f "$RW_DMG" "$DMG_PATH"
SIZE_MB=$(du -sm "$STAGE" | awk '{print int($1)+20}')
hdiutil create \
  -volname "$VOLNAME" \
  -srcfolder "$STAGE" \
  -ov \
  -format UDRW \
  -size "${SIZE_MB}m" \
  "$RW_DMG"

# desmonta se já estiver montado
if [[ -d "$MOUNT" ]]; then
  hdiutil detach "$MOUNT" -force || true
fi

DEVICE=$(hdiutil attach -readwrite -noverify -noautoopen "$RW_DMG" | awk 'END{print $1}')
# espera o volume
for i in {1..30}; do
  [[ -d "$MOUNT" ]] && break
  sleep 0.2
done
if [[ ! -d "$MOUNT" ]]; then
  echo "Volume $MOUNT nao montou" >&2
  exit 1
fi

echo "==> layout Finder (app | seta | Applications)"
# bless + AppleScript para ícones e fundo
osascript <<EOF
tell application "Finder"
  tell disk "$VOLNAME"
    open
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set the bounds of container window to {200, 120, 860, 540}
    set viewOptions to the icon view options of container window
    set arrangement of viewOptions to not arranged
    set icon size of viewOptions to 96
    set background picture of viewOptions to file ".background:background.png"
    set position of item "ReCall.app" of container window to {160, 190}
    set position of item "Applications" of container window to {500, 190}
    update without registering applications
    delay 1
    close
    open
    delay 1
  end tell
end tell
EOF

sync
hdiutil detach "$DEVICE" -force
# compacta
hdiutil convert "$RW_DMG" -format UDZO -imagekey zlib-level=9 -o "$DMG_PATH"
rm -f "$RW_DMG"

echo "==> DMG pronta: $DMG_PATH"
ls -lh "$DMG_PATH"
