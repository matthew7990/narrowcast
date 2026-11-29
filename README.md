<div align="center">
  <img src="assets/cover.png" alt="tvcast — enviá streams, videos y archivos a tu TV" width="100%">
  <h1>tvcast</h1>
  <p><strong>Enviá streams, videos y archivos a tu TV.</strong><br>Rápido, local y open source.</p>
</div>

`tvcast` es una herramienta local-first para enviar contenido del navegador o de tu computadora a una TV de la red. Incluye:

- relay MPEG-TS rápido para HLS en vivo;
- extensión de Chrome/Chromium que detecta videos por pestaña;
- priorización visual de streams HD/FHD/UHD cuando el playlist publica resolución;
- reconexión automática de streams vivos;
- control de reproducción, volumen y estado;
- fallback robusto con `ffmpeg` para formatos no compatibles;
- puente nativo para Chrome mediante Native Messaging.

## Por qué es rápido

El camino tradicional abría `ffmpeg` por cada conexión de la TV. El fast path:

1. precalienta el playlist mientras la TV negocia DLNA;
2. comparte un relay MPEG-TS entre reconexiones;
3. conserva un ring buffer local;
4. evita transcoding cuando el stream ya es H.264 + AAC MPEG-TS;
5. valida codecs directamente desde el PMT MPEG-TS.

Mediciones en una Samsung AU7 real, con un stream HLS en vivo:

- reconexión caliente: **1–2 ms** mediana;
- probe de extensión: **7.27 s → 0.12 s** cuando está cacheado;
- botón “Enviar”: de bloqueado por segundos a habilitado casi instantáneamente;
- reproducción verificada en TV real sin `ffmpeg` en el fast path.

Las mediciones dependen de la red y del CDN; una primera descarga fría siempre está limitada por los RTTs remotos.

## Requisitos

- Linux
- Python 3.10+ recomendado
- `ffmpeg` para fallback/transcoding
- `yt-dlp` para URLs de páginas compatibles
- Chrome o Chromium para la extensión
- TV compatible con DLNA/UPnP; funciones de remote control pensadas para Samsung Tizen

## Instalación

```bash
git clone https://github.com/matthew7990/tvcast.git
cd tvcast
./install.sh
```

Luego cargá la extensión:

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

# Enviar archivo local
tvcast play ~/Videos/pelicula.mp4

# Enviar URL de página/video compatible
tvcast play 'https://example.com/video'

# Enviar un stream directo con headers del navegador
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

Desde Chrome, abrí el popup de **Enviar a TV** en una pestaña con video y elegí el stream detectado.

## Estructura

```text
bin/
  tvcast              CLI, servidor local, relay HLS y controles
  tvcast-host         puente Native Messaging para Chrome
chrome-extension/     extensión Manifest V3
native-messaging/     manifiesto del puente nativo
assets/               carátula y recursos visuales
tests/                pruebas de humo/regresión
```

## Seguridad y privacidad

- Todo el relay corre localmente.
- Las credenciales/cookies solo se usan para pedir el stream al CDN correspondiente.
- El estado local no pertenece al repositorio y no debe publicarse: puede contener URLs tokenizadas.
- El puente nativo acepta únicamente acciones cerradas y URLs `http(s)`.

## Desarrollo

Verificaciones rápidas:

```bash
python3 -m py_compile bin/tvcast bin/tvcast-host
node --check chrome-extension/background.js
node --check chrome-extension/popup.js
python3 tests/test_regressions.py
```

Prueba end-to-end opcional del relay HLS local, requiere `ffmpeg`:

```bash
python3 tests/test_hls_e2e.py
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
