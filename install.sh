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
Señal instalado. El comando disponible es tvcast.

Extensión de Chrome:
1. Abrí chrome://extensions
2. Activá "Modo desarrollador"
3. "Cargar extensión sin empaquetar" y elegí:
   $HOME/.local/share/tvcast/chrome-extension

La extensión conserva su ID estable para que el puente nativo funcione.
MSG
