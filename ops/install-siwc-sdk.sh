#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
sdk="$root/app/vendor/sign-in-with-chatgpt-devkit-main"
revision=0a36fefeb913055c8c7a1a29b63d82b96b2e841a
if [[ -e "$sdk" ]]; then
    printf 'SDK directory already exists: %s\n' "$sdk" >&2
    exit 1
fi
git clone --no-checkout https://github.com/openai/sign-in-with-chatgpt-devkit.git "$sdk"
git -C "$sdk" checkout --detach "$revision"
test "$(git -C "$sdk" rev-parse HEAD)" = "$revision"
npm --prefix "$sdk" ci
npm --prefix "$sdk" run build -w @siwc/local
