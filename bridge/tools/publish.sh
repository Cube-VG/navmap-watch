#!/usr/bin/env bash
# Puts the cloud bridge live at navmap.download/iphone and checks it. Needs CLOUDFLARE_API_TOKEN (the "Edit Cloudflare
# Workers" template, for the navmap.download zone) or `wrangler login`. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.."
W=(npx --yes wrangler@4)
node --test > /dev/null || { echo "publish: the tests fail, nothing was published" >&2; exit 1; }
"${W[@]}" deploy
# Locks the users' Google keys. Made once: a new one would make every iPhone user pair again.
SECRETS=$("${W[@]}" secret list) # on its own line: if the look-up fails, stop here instead of making a new key
if [[ $SECRETS != *KEY_SECRET* ]]; then
    openssl rand -hex 32 | "${W[@]}" secret put KEY_SECRET
fi
SITE=https://navmap.download
code() { curl -s -o /dev/null -m 15 -w '%{http_code}' "$1"; }
for _ in $(seq 1 20); do [ "$(code "$SITE/iphone")" = 200 ] && break; sleep 3; done
[ "$(code "$SITE/iphone")" = 200 ] || { echo "publish: $SITE/iphone doesn't answer" >&2; exit 1; }
curl -s -m 15 "$SITE/iphone/nav?rv=0&k=$(openssl rand -hex 16)" | grep -q '"t":"pair"' || { echo "publish: the watch's address doesn't answer" >&2; exit 1; }
# The rest of the site must be as it was.
for page in "" setup.html privacy.html navmap-on-wrist.jpg; do
    [ "$(code "$SITE/$page")" = 200 ] || { echo "publish: $SITE/$page broke" >&2; exit 1; }
done
[ "$(code "$SITE/api/status?rid=publish-check")" = 404 ] || echo "publish: the payment service answers differently than before, look at it" >&2
echo "Live: $SITE/iphone"
