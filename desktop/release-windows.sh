#!/bin/bash
# Bygger Windows-versionen på GitHub och lägger ut den bredvid Mac-versionen.
# Kör ./release.sh (Mac) först – samma version – och sedan detta. Commit + push efteråt.
set -euo pipefail
cd "$(dirname "$0")"

VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
LATEST=$(node -p "require('../public/download/latest.json').version")
[ "$VERSION" = "$LATEST" ] || { echo "Kör ./release.sh först (latest.json har $LATEST, appen är $VERSION)"; exit 1; }

echo "Bygger Hilltop $VERSION för Windows på GitHub (tar ca 10–15 min) …"
gh workflow run desktop-windows.yml --ref "$(git rev-parse --abbrev-ref HEAD)"
sleep 10
RUN=$(gh run list --workflow desktop-windows.yml --limit 1 --json databaseId -q '.[0].databaseId')
gh run watch "$RUN" --exit-status

TMP=$(mktemp -d)
gh run download "$RUN" --name hilltop-windows --dir "$TMP"
EXE=$(ls "$TMP"/*-setup.exe | head -1)
cp "$EXE" ../public/download/Hilltop-Setup.exe

node -e '
const fs = require("fs");
const [version, signature] = process.argv.slice(1);
const file = "../public/download/latest.json";
const latest = JSON.parse(fs.readFileSync(file, "utf8"));
latest.platforms["windows-x86_64"] = { url: `https://hilltop.oddhill.se/download/Hilltop-Setup.exe?v=${version}`, signature };
fs.writeFileSync(file, JSON.stringify(latest, null, 2) + "\n");
' "$VERSION" "$(cat "$EXE.sig")"

# Nedladdningsknappen för Windows på inloggningssidan
sed -i '' -E "s/WINDOWS_DOWNLOAD: \{ version: string; href: string \} \| null = [^;]*;/WINDOWS_DOWNLOAD: { version: string; href: string } | null = { version: \"$VERSION\", href: \"\/download\/Hilltop-Setup.exe\" };/" ../src/lib/desktop.ts
rm -rf "$TMP"
echo "Klart: Hilltop $VERSION för Windows ligger i public/download/. Commit + push för att publicera."
