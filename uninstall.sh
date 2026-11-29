#!/usr/bin/env bash
set -euo pipefail

rm -f "$HOME/.local/bin/tvcast" "$HOME/.local/bin/tvcast-host" "$HOME/.local/bin/tvcast-uninstall"
rm -rf "$HOME/.local/share/tvcast/chrome-extension"
rmdir "$HOME/.local/share/tvcast" 2>/dev/null || true
rm -f "$HOME/.config/google-chrome/NativeMessagingHosts/com.matthew.tvcast.json"
rm -f "$HOME/.config/chromium/NativeMessagingHosts/com.matthew.tvcast.json"

cat <<MSG
Narrowcast was uninstalled.

Playback state, probe cache, logs, subtitles, and TV registrations were kept in:
  $HOME/.local/state/tvcast

Remove that directory manually if you also want to erase local state.
MSG
