#!/usr/bin/env bash
# Answers one question: is this NavMap .iq signed with the key on this machine, and does the store fingerprint
# you were shown refer to this key? Run it on the PC that holds the real developer key.
#
#   bash tools/check-signing-key.sh [private-key.der] [package.iq]
#
# It prints only fingerprints and public data, never the private key itself.
set -euo pipefail
KEY="${1:-$HOME/.config/navmap/developer_key.der}"
IQ="${2:-dist/NavMap-publish.iq}"
# The public key of the developer key retired on 2026-10-17 (a fingerprint once quoted as the store's). Every store
# version since 3 Nov 2026 is signed with the current key, baf1332d… (tools/verify-publish.sh).
RETIRED_FP="739d3201e585a8850bd7c42b4e926f735bc32f8d168298075c641df057e1b52a"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

hash256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256; else sha256sum; fi; }
say() { printf '%s\n' "$*"; }
fail=0

say "Private key: $KEY"
if [ ! -f "$KEY" ]; then
    say "  MISSING. The store build cannot be signed on this machine without it."
    exit 1
fi
KEY_FP=$(hash256 < "$KEY" | awk '{print $1}')
say "  file SHA-256:       $KEY_FP"

if ! openssl pkey -in "$KEY" -inform DER -pubout -outform DER -out "$TMP/pub.der" 2>/dev/null; then
    say "  Could not read the key as a PKCS#8 DER private key. Is it the .der the build script expects?"
    exit 1
fi
PUB_FP=$(hash256 < "$TMP/pub.der" | awk '{print $1}')
say "  public key SPKI SHA-256: $PUB_FP"
if [ "$PUB_FP" = "$RETIRED_FP" ]; then
    say "  ^ this is the key retired on 2026-10-17, not the one the store versions are signed with."
fi

openssl rsa -pubin -inform DER -in "$TMP/pub.der" -RSAPublicKey_out -outform DER -out "$TMP/pkcs1.der" 2>/dev/null || true
if [ -f "$TMP/pkcs1.der" ]; then
    say "  public key PKCS#1 SHA-256: $(hash256 < "$TMP/pkcs1.der" | awk '{print $1}')"
fi

say
say "Package: $IQ"
if [ ! -f "$IQ" ]; then
    say "  not found. Build it with: bash tools/build-watch.sh fr165 --publish --package"
    exit 1
fi
say "  file SHA-256:       $(hash256 < "$IQ" | awk '{print $1}')"
say "  size:               $(wc -c < "$IQ" | tr -d ' ') bytes"
if stat -c %y "$IQ" >/dev/null 2>&1; then
    say "  modified:           $(stat -c %y "$IQ")"
else
    say "  modified:           $(date -r "$IQ")"
fi

command -v bsdtar >/dev/null 2>&1 || { say "  bsdtar missing; cannot read the .iq"; exit 1; }
bsdtar -xOf "$IQ" dev_key.pub > "$TMP/iq_pub.der"
IQ_FP=$(hash256 < "$TMP/iq_pub.der" | awk '{print $1}')
say "  package public key: $IQ_FP"
if cmp -s "$TMP/pub.der" "$TMP/iq_pub.der"; then
    say "  MATCH: the package is signed with the key on this machine."
else
    say "  MISMATCH: the package is signed with a different key."
    fail=1
fi

if bsdtar -xOf "$IQ" 006-B4433-00/NavMap-publish.prg > "$TMP/app.prg" 2>/dev/null; then
    if strings -a "$TMP/app.prg" | grep -q 'Map key issue' && strings -a "$TMP/app.prg" | grep -q 'TRIAL '; then
        say "  code:               new (trial badge + map-key diagnosis)"
    else
        say "  code:               OLD 11 Nov build; rebuild from the patched code."
        fail=1
    fi
fi

echo
if [ "$fail" -eq 0 ]; then
    echo "This package matches the key on this machine and contains the new code."
    echo "If Garmin still rejects it, the store listing is bound to a different key."
else
    echo "Do not upload this package. Fix the key or rebuild, then run this again."
fi
exit "$fail"
