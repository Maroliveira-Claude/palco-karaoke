#!/usr/bin/env bash
# Gera o APK do Palco Karaokê sem Gradle: aapt + javac + dx + zipalign + apksigner.
set -euo pipefail
cd "$(dirname "$0")"
SDK=/usr/lib/android-sdk/platforms/android-23/android.jar
OUT=build
rm -rf "$OUT" && mkdir -p "$OUT/classes" "$OUT/gen"
cp tools/package/qrcode.js app/assets/web/qrcode.js 2>/dev/null || true

aapt package -f -m -J "$OUT/gen" -M app/AndroidManifest.xml -S app/res -A app/assets -I "$SDK" -F "$OUT/unsigned.apk"
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$SDK" -d "$OUT/classes" \
  $(find app/src "$OUT/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=21 --output="$OUT/classes.dex" "$OUT/classes"
(cd "$OUT" && aapt add -f unsigned.apk classes.dex >/dev/null)
zipalign -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

KS=keystore/palco.jks
if [ ! -f "$KS" ]; then
  mkdir -p keystore
  keytool -genkeypair -keystore "$KS" -storepass palco123 -keypass palco123 -alias palco \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Palco Karaoke, O=Uso pessoal, C=BR" >/dev/null 2>&1
fi
apksigner sign --ks "$KS" --ks-pass pass:palco123 --key-pass pass:palco123 --ks-key-alias palco \
  --min-sdk-version 21 --out "$OUT/PalcoKaraoke.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/PalcoKaraoke.apk"
ls -la "$OUT/PalcoKaraoke.apk"
