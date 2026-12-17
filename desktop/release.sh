#!/bin/bash
# Bygger Mac-appen och lägger ut den som uppdatering.
# 1. Höj "version" i src-tauri/tauri.conf.json (t.ex. 0.3.0 → 0.4.0)
# 2. Kör: ./release.sh
# 3. Windows (valfritt): ./release-windows.sh – bygger på GitHub och lägger till Windows i latest.json
# 4. Commit + push – appar som redan är installerade hittar då den nya versionen själva.
#
# Signeringsnyckeln ligger i ~/.tauri/hilltop-updater.key (aldrig i git). Utan den kan inga
# uppdateringar publiceras – spara en kopia på ett säkert ställe (t.ex. 1Password).
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"

KEY="$HOME/.tauri/hilltop-updater.key"
[ -f "$KEY" ] || { echo "Signeringsnyckeln saknas: $KEY"; exit 1; }
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$KEY")"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""

VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
echo "Bygger Hilltop $VERSION …"
npx tauri build --target universal-apple-darwin

BUNDLE=src-tauri/target/universal-apple-darwin/release/bundle
OUT=../public/download
cp "$BUNDLE/dmg/Hilltop_${VERSION}_universal.dmg" "$OUT/Hilltop.dmg"
cp "$BUNDLE/macos/Hilltop.app.tar.gz" "$OUT/Hilltop.app.tar.gz"

SIG=$(cat "$BUNDLE/macos/Hilltop.app.tar.gz.sig")
URL="https://hilltop.oddhill.se/download/Hilltop.app.tar.gz?v=$VERSION"
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
node -e '
const [version, url, signature, pub_date] = process.argv.slice(1);
const p = { url, signature };
const out = { version, notes: "", pub_date, platforms: { "darwin-aarch64": p, "darwin-x86_64": p, "darwin-universal": p } };
require("fs").writeFileSync("../public/download/latest.json", JSON.stringify(out, null, 2) + "\n");
' "$VERSION" "$URL" "$SIG" "$NOW"

# Byggkopian av appen tas bort, så att Spotlight bara hittar den installerade i Program
rm -rf "$BUNDLE/macos/Hilltop.app"

# Nedladdningsknappen på inloggningssidan visar samma version
sed -i '' -E "s/version: \"[0-9.]+\"/version: \"$VERSION\"/" ../src/lib/desktop.ts

echo "Klart: Hilltop $VERSION ligger i public/download/. Commit + push för att publicera."
