#!/bin/sh
# Fetches the Godot OpenXR Vendors plugin (needed to export for Quest) into native/addons/.
# The version must match the Godot version: 5.2.1 is what Godot 4.8's own Android template names
# (openxrVendorsVersion in platform/android/java/app/config.gradle).   sh native/tools/get-addons.sh
set -eu
V=5.2.1-stable
SUM=feeac18cae3274b007607ddd032bdf4aaf3f1f60cba13619b7d7e02019dee2f8
N=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
curl -fsSL --retry 3 -o "$T/v.zip" "https://github.com/GodotVR/godot_openxr_vendors/releases/download/$V/godotopenxrvendorsaddon.zip"
GOT=$( (sha256sum "$T/v.zip" 2>/dev/null || shasum -a 256 "$T/v.zip") | cut -d' ' -f1)
[ "$GOT" = "$SUM" ] || { echo "checksum does not match: $GOT" >&2; exit 1; }
unzip -q "$T/v.zip" -d "$T/x"
mkdir -p "$N/addons"
rm -rf "$N/addons/godotopenxrvendors"
cp -R "$T/x/asset/addons/godotopenxrvendors" "$N/addons/"
echo "OpenXR Vendors $V is in native/addons/godotopenxrvendors"
