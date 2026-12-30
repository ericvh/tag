#!/bin/sh
# The version an app carries, from a tag: v1.2.3 gives NAME=1.2.3 and CODE=10203 (the number a headset compares
# to tell newer from older). Anything after the three numbers stays in the name only: v1.2.3-rc1 is 1.2.3-rc1.
#   eval "$(sh native/tools/version.sh v1.2.3)"
set -eu
name="${1#v}"
nums="${name%%[-+]*}"
case "$nums" in
  *[!0-9.]*|""|.*|*.|*..*) echo "not a version: $1" >&2; exit 1 ;;
esac
IFS=. read -r a b c rest <<EOT
$nums
EOT
[ -z "${rest:-}" ] || { echo "not a version: $1" >&2; exit 1; }
b="${b:-0}"; c="${c:-0}"
[ "$b" -lt 100 ] && [ "$c" -lt 100 ] || { echo "the second and third numbers must be under 100: $1" >&2; exit 1; }
echo "NAME=$name"
echo "CODE=$((a * 10000 + b * 100 + c))"
