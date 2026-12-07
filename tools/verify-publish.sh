#!/usr/bin/env bash
# Verifies a NavMap .iq is signed with the live app's key and carries the trial/unlock settings.
# Run this on the signing server immediately after building, before uploading.
set -euo pipefail
IQ="${1:-dist/NavMap-publish.iq}"
EXPECTED_PUB="baf1332d41172f4994b0432dd9085f42adaf113e510de2ce9dba87825c568ac4"
FAIL=0

command -v bsdtar >/dev/null 2>&1 || {
    echo "STOP: bsdtar is required (macOS has it; on Linux install libarchive-tools)." >&2
    exit 1
}
hash256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256; else sha256sum; fi; }

say() { printf '%s\n' "$*"; }
bad() { printf 'STOP: %s\n' "$*" >&2; FAIL=1; }

[ -f "$IQ" ] || { echo "STOP: $IQ not found" >&2; exit 1; }
say "Package: $IQ ($(du -h "$IQ" | cut -f1))"

PUB=$(bsdtar -xOf "$IQ" dev_key.pub | hash256 | awk '{print $1}')
if [ "$PUB" = "$EXPECTED_PUB" ]; then
    say "Signing key: OK ($PUB)"
else
    bad "this package is NOT signed with the live NavMap key."
    say "  expected: $EXPECTED_PUB"
    say "  got:      $PUB"
    say "  Build with ~/.config/navmap/developer_key.der, not a throwaway key."
fi

MAN=$(bsdtar -xOf "$IQ" manifest.xml)
if printf '%s' "$MAN" | grep -q '<iq:trialMode enable="true">'; then
    say "Trial mode: OK"
else
    bad "trialMode is not enabled in the packaged manifest."
fi
if printf '%s' "$MAN" | grep -q '<iq:unlockURL>https://navmap.download/unlock</iq:unlockURL>'; then
    say "Unlock URL: OK"
else
    bad "the packaged manifest does not point at https://navmap.download/unlock."
fi

PRGS=$(bsdtar -tf "$IQ" | grep -c '/NavMap-publish.prg$' || true)
if [ "$PRGS" -ge 31 ]; then
    say "Device builds: OK ($PRGS .prg files)"
else
    bad "only $PRGS device builds; the live package had 31. All 19 models' profiles must be installed."
fi

# The 11 Nov package is correctly signed but predates the trial/map-error work. Make that impossible to miss.
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
if bsdtar -xOf "$IQ" 006-B4433-00/NavMap-publish.prg > "$TMP/a.prg" 2>/dev/null; then
    if strings -a "$TMP/a.prg" | grep -q 'Map key issue' && strings -a "$TMP/a.prg" | grep -q 'TRIAL '; then
        say "Code version: new (trial badge + map-key diagnosis found)"
    else
        bad "this is the old 11 Nov build (no trial badge / map-key diagnosis). Rebuild from the current code."
    fi
else
    bad "could not read the FR165 binary from the package."
fi

if [ "$FAIL" -ne 0 ]; then
    echo
    echo "DO NOT UPLOAD THIS PACKAGE."
    exit 1
fi
echo
echo "OK to upload to the Connect IQ Developer Dashboard."
