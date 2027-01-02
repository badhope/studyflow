#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
VERSION="${VERSION:-1.6.3}"
VERSION_CODE="${VERSION_CODE:-1603}"
SDK="${ANDROID_HOME:-/home/user/android-sdk}"
BT="${BUILD_TOOLS:-$SDK/build-tools/34.0.0}"
PLATFORM="${PLATFORM_JAR:-$SDK/platforms/android-35/android.jar}"
OUT="$ROOT/build"
rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/dex" "$OUT/res-compiled"
# 1. compile resources
"$BT/aapt2" compile --dir "$ROOT/res" -o "$OUT/res-compiled/res.zip"
# 2. link resources + manifest
"$BT/aapt2" link -o "$OUT/base-unsigned.apk" -I "$PLATFORM" --manifest "$ROOT/AndroidManifest.xml" \
  --java "$OUT/gen" --min-sdk-version 24 --target-sdk-version 35 --version-code "$VERSION_CODE" --version-name "$VERSION" \
  "$OUT/res-compiled/res.zip"
# 3. compile Java
find "$ROOT/src" -name '*.java' > "$OUT/sources.txt"
if command -v javac >/dev/null 2>&1; then
  javac -encoding UTF-8 -source 8 -target 8 -classpath "$PLATFORM" -d "$OUT/classes" @"$OUT/sources.txt" 2> "$OUT/javac.log" || { cat "$OUT/javac.log"; exit 1; }
else
  ECJ_JAR="${ECJ_JAR:-/tmp/ecj-3.33.0.jar}"
  java -jar "$ECJ_JAR" -source 8 -target 8 -encoding UTF-8 -classpath "$PLATFORM" -d "$OUT/classes" $(cat "$OUT/sources.txt") 2> "$OUT/javac.log" || { cat "$OUT/javac.log"; exit 1; }
fi
# 4. dex
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --release --lib "$PLATFORM" --min-api 24 --output "$OUT/dex" @"$OUT/classes.txt" > "$OUT/d8.log" 2>&1 || { cat "$OUT/d8.log"; exit 1; }
# 5. add classes.dex into apk
cp "$OUT/base-unsigned.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && zip -q -u "$OUT/unsigned.apk" classes.dex)
# 6. zipalign + sign
"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
: "${ANDROID_KS_PASS:?set ANDROID_KS_PASS（签名 keystore 密码，勿写入仓库）}"
export ANDROID_KEY_PASS="${ANDROID_KEY_PASS:-$ANDROID_KS_PASS}"
KEYSTORE="${ANDROID_KEYSTORE:-$ROOT/studyflow-release.keystore}"
KEY_ALIAS="${ANDROID_KEY_ALIAS:-studyflow}"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$ANDROID_KS_PASS" -keypass "$ANDROID_KEY_PASS" \
    -dname "CN=StudyFlow, OU=StudyFlow, O=StudyFlow, L=Chaozhou, S=Guangdong, C=CN" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:ANDROID_KS_PASS --key-pass env:ANDROID_KEY_PASS \
  --out "$OUT/studyflow-android-v${VERSION}.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify --verbose "$OUT/studyflow-android-v${VERSION}.apk" | head -6
ls -lh "$OUT/studyflow-android-v${VERSION}.apk"
