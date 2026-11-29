#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install -m 755 "$ROOT/bin/tvcast" "$HOME/.local/bin/tvcast"
install -m 755 "$ROOT/bin/tvcast-host" "$HOME/.local/bin/tvcast-host"
mkdir -p "$HOME/.local/share/tvcast/chrome-extension"
cp -R "$ROOT/chrome-extension/." "$HOME/.local/share/tvcast/chrome-extension/"
for browser in google-chrome chromium; do
  dir="$HOME/.config/$browser/NativeMessagingHosts"
  mkdir -p "$dir"
  sed "s|~/.local/bin/tvcast-host|$HOME/.local/bin/tvcast-host|" \
    "$ROOT/native-messaging/com.matthew.tvcast.json" > "$dir/com.matthew.tvcast.json"
done
cat <<MSG
Narrowcast installed. The available command is tvcast.

Chrome extension:
1. Open chrome://extensions
2. Enable "Developer mode"
3. Choose "Load unpacked" and select:
   $HOME/.local/share/tvcast/chrome-extension

The extension keeps its stable ID so the native bridge keeps working.
MSG
