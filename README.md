<div align="center">
  <img src="assets/cover.png" alt="Señal — del navegador a la pantalla grande" width="100%">
  <h1>Señal</h1>
  <p><strong>El camino más corto entre tu navegador y la pantalla grande.</strong></p>
</div>

Señal es un relay local de video para TVs. Captura streams desde Chrome, archivos locales o URLs directas y los entrega a la TV por DLNA/UPnP. Si el HLS ya es compatible, lo retransmite como MPEG-TS sin abrir `ffmpeg`; si no, usa el fallback clásico.

> El comando de esta primera versión sigue siendo `tvcast` para no romper instalaciones ni el puente nativo existente. **Señal** es el nombre del proyecto.

## Cómo funciona

```mermaid
flowchart LR
    A[Chrome / página de video] --> B[Extensión]
    B --> C[tvcast-host<br>Native Messaging]
    C --> D[tvcast CLI]
    D --> E{¿HLS compatible?}
    E -- sí --> F[Live HLS relay]
    F --> G[TsRing<br>buffer compartido]
    G --> H[Servidor local :8765]
    E -- no --> I[ffmpeg fallback]
    I --> H
    H --> J[TV DLNA/UPnP]
```

El fast path hace cuatro cosas distintas del camino tradicional:

1. **Precalienta** el playlist mientras la TV todavía está negociando DLNA.
2. **Comparte un relay** entre la TV y las reconexiones; no arranca un proceso por cliente.
3. **Guarda MPEG-TS alineado por paquetes** en un ring buffer de 8 MiB.
4. **Valida codecs directo del PMT**: H.264 + AAC pasan sin transcodificar; lo desconocido cae a `ffmpeg`.

El resultado no es “magia”: una descarga fría sigue limitada por la red del CDN. Lo que se elimina es trabajo serial local y reinicios innecesarios.

## Datos medidos

Medido en una Samsung AU7 55 real, stream HLS en vivo, Ubuntu/Linux. Los números no son una promesa universal; son el resultado de los artefactos de benchmark incluidos durante el desarrollo.

| Superficie | Antes | Después | Lectura honesta |
|---|---:|---:|---|
| Primer byte del relay, frío | **6.007 s** mediana | **2.883 s** mediana | **2.08×**; queda limitada por HTTPS/CDN |
| Reconexión caliente al ring buffer | dependía de reinicio/ffmpeg | **1–2 ms** típica | bytes ya están locales; no es arranque frío |
| Probe HLS de la extensión, frío | **7.268 s** | **2.721 s** | **2.67×**, sin `ffprobe` en el camino rápido |
| Probe cacheado | **7.268 s** | **0.118 s** | **61.8×**; incluye proceso Python/native host |
| Botón “Enviar” habilitado | **7269 ms** | **~2 ms** | la verificación quedó en segundo plano |
| Reconexión real hasta `PLAYING` | — | **7.79 s** total | incluye DLNA + buffering interno de la TV |
| `ffmpeg` en fast path | 1 por conexión | **0 procesos** | solo se usa fallback cuando corresponde |

### Qué mejora y qué no

- **Sí mejora:** reconexiones, probes repetidos, arranque del relay, uso de CPU/procesos, tiempo hasta que la UI permite enviar.
- **No puede mejorar infinitamente:** el primer viaje al CDN, redirects HTTPS y espera del segmento vivo.
- **Fallback conservado:** subtítulos quemados, audio separado, resume/seek, HLS cifrado/fMP4/byte-range y codecs desconocidos siguen usando ffmpeg.

## Funciones

- Detección de HLS/DASH/video por pestaña en Chrome/Chromium.
- Priorización visual de **HD/FHD/UHD** cuando el master playlist expone `RESOLUTION`.
- Nombre contextual real de la pestaña/player en vez de inventar títulos desde URLs.
- Verificación de streams en segundo plano; la UI no queda bloqueada.
- Reconexión de streams vivos con watchdog.
- Resume para VOD, sin reanudar lives desde posiciones inválidas.
- Control de pause/resume/stop/volumen/mute.
- Soporte para subtítulos externos o quemados cuando corresponde.
- Sin dependencias Python externas: stdlib.

## Requisitos

- Linux
- Python 3.10+ recomendado
- `ffmpeg` para fallback/transcoding
- `yt-dlp` para URLs de páginas compatibles
- Chrome o Chromium
- TV DLNA/UPnP; remote control pensado para Samsung Tizen

## Instalación

```bash
git clone https://github.com/matthew7990/senal.git
cd senal
./install.sh
```

Cargar la extensión:

1. Abrí `chrome://extensions`.
2. Activá **Modo desarrollador**.
3. Elegí **Cargar extensión sin empaquetar**.
4. Seleccioná `~/.local/share/tvcast/chrome-extension`.

## Uso

```bash
# Buscar TVs
tvcast scan

# Estado
tvcast status

# Archivo local
tvcast play ~/Videos/pelicula.mp4

# Página compatible vía yt-dlp
tvcast play 'https://example.com/video'

# Stream directo con headers del navegador
tvcast play 'https://cdn.example/live.m3u8' --stream \
  --header 'Referer: https://player.example/' \
  --title 'Mi stream'

# Controles
tvcast pause
tvcast resume
tvcast stop
tvcast volume +5
tvcast mute
```

## Estructura

```text
bin/
  tvcast              CLI, servidor local, relay HLS y controles
  tvcast-host         puente Native Messaging para Chrome
chrome-extension/     extensión Manifest V3
native-messaging/     manifiesto del puente nativo
assets/               carátula y recursos visuales
tests/                regresiones y end-to-end local
```

## Seguridad y privacidad

- El relay corre localmente.
- Las cookies/headers solo se usan para pedir media al CDN correspondiente.
- El estado local (`media.json`, logs, probes) no forma parte del repo.
- No publiques `media.json`: puede contener URLs tokenizadas.
- El puente nativo acepta acciones cerradas y solo URLs `http(s)`.

## Desarrollo

```bash
python3 -m py_compile bin/tvcast bin/tvcast-host
node --check chrome-extension/background.js
node --check chrome-extension/popup.js
python3 tests/test_regressions.py
```

End-to-end local del relay HLS; requiere `ffmpeg`:

```bash
python3 tests/test_hls_e2e.py
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
