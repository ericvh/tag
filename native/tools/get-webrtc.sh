#!/bin/sh
# Fetches Godot's WebRTC extension (needed for voice in rooms) into native/addons/webrtc/. Without it
# the game runs and rooms work, but there is no voice.   sh native/tools/get-webrtc.sh
set -eu
V=1.2.0-stable
SUM=d52a59e684a46999508ad11ed19cf9b14bd787eb5682b28b3018c958c9b9f535
N=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
curl -fsSL --retry 3 -o "$T/w.zip" "https://github.com/godotengine/webrtc-native/releases/download/$V/godot-extension-webrtc.zip"
GOT=$( (sha256sum "$T/w.zip" 2>/dev/null || shasum -a 256 "$T/w.zip") | cut -d' ' -f1)
[ "$GOT" = "$SUM" ] || { echo "checksum does not match: $GOT" >&2; exit 1; }
unzip -q "$T/w.zip" -d "$T/x"
mkdir -p "$N/addons"
rm -rf "$N/addons/webrtc"
cp -R "$T/x/webrtc" "$N/addons/"
echo "WebRTC $V is in native/addons/webrtc"
