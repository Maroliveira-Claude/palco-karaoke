#!/usr/bin/env bash
# Gera o pacote do Palco Karaokê para Linux em dist/ (tar.gz + PKGBUILD para o pacman).
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(grep -o 'VERSION = "[^"]*"' app/src/com/palco/karaoke/BuildInfo.java | cut -d'"' -f2)
NAME=palco-karaoke-linux-$VERSION
OUT=build/linux; DIST=dist
rm -rf "$OUT" && mkdir -p "$OUT/classes" "$OUT/$NAME/assets" "$DIST"
cp tools/package/qrcode.js app/assets/web/qrcode.js
javac -nowarn --release 17 -encoding UTF-8 -d "$OUT/classes" \
  app/src/com/palco/karaoke/PalcoServer.java app/src/com/palco/karaoke/BuildInfo.java desktop/src/com/palco/karaoke/LinuxMain.java
printf 'Main-Class: com.palco.karaoke.LinuxMain\n' > "$OUT/manifest.txt"
jar cfm "$OUT/$NAME/palco-karaoke.jar" "$OUT/manifest.txt" -C "$OUT/classes" .
cp -r app/assets/web "$OUT/$NAME/assets/"
cp app/assets/web/icon.png "$OUT/$NAME/palco-karaoke.png"
cp desktop/linux/palco-karaoke desktop/linux/palco-karaoke.desktop desktop/linux/instalar.sh desktop/linux/desinstalar.sh "$OUT/$NAME/"
chmod +x "$OUT/$NAME/palco-karaoke" "$OUT/$NAME/instalar.sh" "$OUT/$NAME/desinstalar.sh"
tar -C "$OUT" --owner=0 --group=0 -czf "$DIST/$NAME.tar.gz" "$NAME"
SHA=$(sha256sum "$DIST/$NAME.tar.gz" | cut -d' ' -f1)
sed -e "s/@VERSION@/$VERSION/" -e "s/@SHA256@/$SHA/" desktop/linux/PKGBUILD.in > "$DIST/PKGBUILD"
ls -la "$DIST"
