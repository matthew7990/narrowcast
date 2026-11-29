#!/usr/bin/env bash
set -euo pipefail

REPO="https://github.com/matthew7990/narrowcast"
ARCHIVE="$REPO/archive/refs/heads/main.tar.gz"
SCRIPT_PATH="${BASH_SOURCE[0]:-}"
if [[ -n "$SCRIPT_PATH" && -f "$SCRIPT_PATH" ]]; then
  ROOT="$(cd "$(dirname "$SCRIPT_PATH")" 2>/dev/null && pwd || true)"
else
  ROOT=""
fi
TMP=""

if [[ -z "$ROOT" || ! -x "$ROOT/bin/tvcast" ]]; then
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  echo "Downloading Narrowcast..."
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$ARCHIVE" -o "$TMP/narrowcast.tar.gz"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$TMP/narrowcast.tar.gz" "$ARCHIVE"
  else
    echo "error: curl or wget is required" >&2
    exit 1
  fi
  tar -xzf "$TMP/narrowcast.tar.gz" -C "$TMP"
  for dir in "$TMP"/*; do
    if [[ -d "$dir" && -x "$dir/bin/tvcast" ]]; then
      ROOT="$dir"
      break
    fi
  done
fi

if [[ -z "$ROOT" || ! -x "$ROOT/bin/tvcast" ]]; then
  echo "error: could not find the Narrowcast source tree" >&2
  exit 1
fi

mkdir -p "$HOME/.local/bin"
install -m 755 "$ROOT/bin/tvcast" "$HOME/.local/bin/tvcast"
install -m 755 "$ROOT/bin/tvcast-host" "$HOME/.local/bin/tvcast-host"
install -m 755 "$ROOT/uninstall.sh" "$HOME/.local/bin/tvcast-uninstall"
mkdir -p "$HOME/.local/share/tvcast/chrome-extension"
cp -R "$ROOT/chrome-extension/." "$HOME/.local/share/tvcast/chrome-extension/"
for browser in google-chrome chromium; do
  dir="$HOME/.config/$browser/NativeMessagingHosts"
  mkdir -p "$dir"
  sed "s|~/.local/bin/tvcast-host|$HOME/.local/bin/tvcast-host|" \
    "$ROOT/native-messaging/com.matthew.tvcast.json" > "$dir/com.matthew.tvcast.json"
done

cat <<MSG
Narrowcast installed.

Command: tvcast
Check the installation: tvcast doctor
Uninstall: tvcast-uninstall

Load the browser extension once:
1. Open chrome://extensions
2. Enable "Developer mode"
3. Choose "Load unpacked" and select:
   $HOME/.local/share/tvcast/chrome-extension

Chrome does not allow local extensions to be installed silently. That manual
browser step is required only once. After updating, reload the extension from
chrome://extensions.
MSG

case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) echo "Note: $HOME/.local/bin is not on PATH. Add it before running tvcast." ;;
esac

for tool in ffmpeg ffprobe; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Warning: $tool is missing. Install ffmpeg before using fallback/transcoding."
  fi
done
if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "Note: yt-dlp is missing. Direct media still works; page URL resolution needs it."
fi
