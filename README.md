<div align="center">
  <img src="assets/cover.png" alt="Narrowcast — browser video on the big screen" width="100%">
  <h1>Narrowcast</h1>
  <p><strong>The shortest local path from your browser to the big screen.</strong></p>
</div>

Narrowcast is a local-first video relay for TVs. It captures streams from Chrome, local files, or direct URLs and delivers them to a TV over DLNA/UPnP. Compatible HLS streams are relayed as packet-aligned MPEG-TS without starting `ffmpeg`; everything else falls back to the classic ffmpeg path.

The name is intentional: **narrowcasting** means sending media to a specific destination rather than broadcasting it to everyone. That is exactly what this project does — it takes a stream already playing in your browser and narrows it to your TV.

> **Compatibility note:** the executable in this first public release is still called `tvcast`, as is the native-messaging endpoint. This avoids breaking existing installations. **Narrowcast** is the project and extension name.

## How it works

```mermaid
flowchart LR
    A[Chrome / video page] --> B[Narrowcast extension]
    B --> C[tvcast-host<br>Native Messaging]
    C --> D[tvcast CLI]
    D --> E{Compatible HLS?}
    E -- yes --> F[Live HLS relay]
    F --> G[TsRing<br>shared buffer]
    G --> H[Local server :8765]
    E -- no --> I[ffmpeg fallback]
    I --> H
    H --> J[TV<br>DLNA / UPnP]
```

The fast path changes four parts of the usual casting pipeline:

1. **Pre-warm the playlist** while the TV is still negotiating DLNA.
2. **Share one relay** between the TV and later reconnections instead of starting a process per client.
3. **Store packet-aligned MPEG-TS** in an 8 MiB ring buffer.
4. **Validate codecs directly from the PMT**: H.264 + AAC can pass through without transcoding; unknown or incompatible inputs use `ffmpeg`.

This is not magic. A cold stream is still bounded by CDN redirects, HTTPS round trips, playlist fetches, and live-segment availability. Narrowcast removes serial local work and unnecessary process restarts around that network floor.

## Measured performance

Measured on a real Samsung AU7 55 with a live HLS stream. These are reproducible development measurements, not a universal promise; CDNs and home networks vary.

| Surface | Before | After | Honest interpretation |
|---|---:|---:|---|
| Relay time to first byte, cold | **6.007 s** median | **2.883 s** median | **2.08× faster**; still bounded by CDN/network latency |
| Warm reconnect to the ring buffer | restart/ffmpeg-dependent | **1–2 ms** typical | bytes are already local; this is not cold-start performance |
| Extension HLS probe, cold | **7.268 s** | **2.721 s** | **2.67× faster**, without `ffprobe` in the fast path |
| Cached probe | **7.268 s** | **0.118 s** | **61.8× faster**; includes Python/native-host overhead |
| Send button enabled | **7269 ms** | **~2 ms** | verification moved out of the UI critical path |
| Real TV reconnect to `PLAYING` | — | **7.79 s** total | includes DLNA negotiation and the TV's own buffering |
| `ffmpeg` in fast path | 1 process per connection | **0 processes** | fallback remains available when needed |

### What improves — and what cannot

- **Improves:** reconnects, repeated probes, relay startup, process overhead, CPU use, and time until the extension UI becomes usable.
- **Cannot improve indefinitely:** the first remote CDN request, redirects, live playlist timing, and the TV's internal buffer.
- **Fallback preserved:** burned subtitles, separate audio, seek/resume, encrypted HLS, fMP4, byte-range playlists, discontinuities, and unknown codecs can still use ffmpeg.

## Why not Rust?

Rust would reduce process startup and memory use, and a single static binary would simplify distribution. It would not remove the measured bottlenecks: CDN round trips, live-segment timing, DLNA negotiation, TV buffering, or the ffmpeg fallback. The warm relay path is already shared memory plus local HTTP. A rewrite would mean reimplementing DLNA SOAP, HLS parsing, MPEG-TS validation, watchdog state, and native messaging for a small local-runtime gain. If a Rust or Go core happens later, it should be justified as a packaging/robustness change and benchmarked against one-shot CLI/native-probe overhead, not presented as a large cold-stream speedup.

## Features

- Detects HLS, DASH, progressive video, and audio in Chrome/Chromium tabs.
- Extracts cleaner media titles from page metadata instead of relying only on raw tab titles.
- Mirrors a Wayland screen through `wf-recorder` as MPEG-TS.
- Streams a local webcam through v4l2/ffmpeg.
- Opens URLs and dashboards directly in the Samsung Tizen browser.
- Plays images and audio supported by the TV, converting GIF/WebP stills to PNG.
- Ranks **HD/FHD/UHD** streams when the master playlist declares `RESOLUTION`.
- Uses the real tab/player title instead of inventing names from URLs.
- Verifies streams in the background; the popup does not block on probing.
- Live-stream watchdog and automatic reconnect.
- VOD resume support without incorrectly resuming live streams.
- Pause/resume/stop/volume/mute controls.
- External or burned subtitles where appropriate.
- Local-first design using only the Python standard library.

## Requirements

- Linux
- Python 3.10+ recommended
- `ffmpeg` for fallback/transcoding
- `yt-dlp` for supported page URLs
- Chrome or Chromium
- A DLNA/UPnP TV; remote control is primarily tested against Samsung Tizen

## Install

One command:

```bash
curl -fsSL https://raw.githubusercontent.com/matthew7990/narrowcast/main/install.sh | bash
```

The installer downloads the current source archive, installs `tvcast` and `tvcast-host` in `~/.local/bin`, copies the extension to `~/.local/share/tvcast/chrome-extension`, and registers the native-messaging bridge for Chrome/Chromium.

If you prefer to inspect the script first:

```bash
curl -fsSL https://raw.githubusercontent.com/matthew7990/narrowcast/main/install.sh -o /tmp/narrowcast-install.sh
less /tmp/narrowcast-install.sh
bash /tmp/narrowcast-install.sh
```

Then check the installation:

```bash
tvcast doctor
```

Load the extension once:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select `~/.local/share/tvcast/chrome-extension`.

Chrome deliberately does not allow local extensions to be installed silently. That browser step is the one manual part of installation. The extension has a stable key, so its ID remains compatible with the native bridge.

To update later, rerun the same install command and reload the extension from `chrome://extensions`. The install path intentionally remains `tvcast` in this release so existing native-messaging registration continues to work.

### From a checkout

```bash
git clone https://github.com/matthew7990/narrowcast.git
cd narrowcast
./install.sh
```

### Uninstall

```bash
tvcast-uninstall
```

From a source checkout you can also run `./uninstall.sh`.

This removes the binaries, extension copy, and native-messaging registration. It keeps playback state, logs, subtitles, and TV registrations under `~/.local/state/tvcast` unless you remove that directory yourself.

## Usage

```bash
# Discover TVs
tvcast scan

# Check installation
tvcast doctor

# Current TV state
tvcast status

# Local file
tvcast play ~/Videos/movie.mp4

# Supported page through yt-dlp
tvcast play 'https://example.com/video'

# Direct browser stream with headers
tvcast play 'https://cdn.example/live.m3u8' --stream \
  --header 'Referer: https://player.example/' \
  --title 'My stream'

# Controls
tvcast pause
tvcast resume
tvcast stop
tvcast volume +5
tvcast mute

# Open a dashboard or page in the TV browser
tvcast open 'https://example.com/dashboard'

# Mirror the Wayland screen
tvcast mirror --fps 15

# Mirror with audio when a PipeWire monitor source exists
tvcast mirror --fps 15 --audio

# Stream the webcam
tvcast webcam --device /dev/video0 --size 1280x720 --fps 15

# Play a photo slideshow
tvcast slideshow ~/Pictures/vacation --seconds 6 --recursive

# Render a PDF or office document on the TV
tvcast present slides.pdf

# Stream internet radio or a local M3U audio playlist
tvcast radio 'https://example.com/radio-stream'
tvcast playlist music.m3u

# List or play channels from an IPTV M3U file
tvcast channels channels.m3u
tvcast channels channels.m3u --play 12

# Serve and open a local HTML dashboard
tvcast dashboard ./my-dashboard
```

## Project layout

```text
bin/
  tvcast              CLI, local server, HLS relay, and TV controls
  tvcast-host         Native Messaging bridge for Chrome
chrome-extension/     Manifest V3 extension
native-messaging/     Native host manifest
assets/               Cover and visual assets
tests/                Regression and local end-to-end tests
uninstall.sh          Remove installed binaries, extension, and registration
```

## Security and privacy

- The relay runs locally on your machine.
- Cookies and headers are used only to request media from the corresponding CDN.
- Local state (`media.json`, logs, probe cache) is excluded from the repository.
- Do not publish `media.json`; it can contain tokenized stream URLs.
- The native host accepts a closed set of actions and only `http(s)` media URLs.

## Development

```bash
python3 -m py_compile bin/tvcast bin/tvcast-host
node --check chrome-extension/background.js
node --check chrome-extension/popup.js
python3 tests/test_regressions.py
```

Local end-to-end HLS relay test; requires `ffmpeg`:

```bash
python3 tests/test_hls_e2e.py
python3 tests/test_process_e2e.py
python3 tests/test_media_generation.py
python3 tests/test_dashboard_e2e.py
```

## License

MIT. See [LICENSE](LICENSE).
