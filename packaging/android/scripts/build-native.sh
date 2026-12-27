#!/bin/bash
# Builds EasyTier's own Android library, with easytier.patch, into app/src/main/jniLibs.
#
# Needs rustup, cargo-ndk, protoc and, in ANDROID_NDK_HOME, NDK 26.0.10792818.
set -euo pipefail

version=v2.7.2
commit=2d5d1c9ee8538dbed4e3111f4f19e73a279a7d3c
abi=arm64-v8a

root=$(cd "$(dirname "$0")/.." && pwd)
source="$(mktemp -d)"
trap 'rm -rf "$source"' EXIT
git -c advice.detachedHead=false -c core.autocrlf=false clone --quiet --depth 1 --branch "$version" https://github.com/EasyTier/EasyTier.git "$source"
[ "$(git -C "$source" rev-parse HEAD)" = "$commit" ] || { echo "EasyTier $version is not $commit" >&2; exit 1; }
# A new connection finds the computer in about a second, not in five.
git -C "$source" apply "$root/scripts/easytier.patch"

# The app calls the library through this file of EasyTier's.
cmp "$source/easytier-contrib/easytier-android-jni/kotlin/com/easytier/jni/EasyTierJNI.kt" "$root/app/src/main/java/com/easytier/jni/EasyTierJNI.kt"

cd "$source/easytier-contrib/easytier-android-jni"
rustup target add aarch64-linux-android
# Phones with 16 KB memory pages load only libraries aligned to them.
RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384" cargo ndk -t "$abi" --platform 29 build --release

mkdir -p "$root/app/src/main/jniLibs/$abi"
cp "$source/target/aarch64-linux-android/release/libeasytier_android_jni.so" "$root/app/src/main/jniLibs/$abi/"
