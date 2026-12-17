# OpenJarvis community package candidate

This includes Jarvis v0.5.10, a dedicated local Ollama service and a dashboard
tile. The tile is not a proxy for the voice app. The backend requires its
own LAN HTTPS, matching certificate and login. Keep Umbrel login enabled.

The Yoyo catalog and its app build source are public. The separate local
store alternative can stay on the NAS. Never put live data or credentials
in either catalog or upload a private image. When building this
candidate, the Umbrel needs network access to fetch the pinned public base
images and build dependencies. Actual build and install on umbrelOS 2.0.1
still need an authorized host check. v0.5.10's standalone private ZIP is the
working fallback; do not uninstall it to prepare this package.

Before enabling the package on a host, confirm ports 8197 (dashboard tile),
8196 (Jarvis HTTPS unless changed) and 11435 (dedicated local Ollama) are
free. Family Hub uses its own port. Do not run the packaged and standalone
Jarvis services together with the same ports. Do not remove existing app data
or model volumes. This app has its own Ollama volume.

The admin prepares these files in this app's **actual** Umbrel data root,
not in the catalog. Do not put them in Git:

- `config/jarvis.env`: start from `runtime/.env.lan.example`; set your home
  private IPv4 address, trusted subnet, exact HTTPS origin and a unique
  Jarvis login. Keep the file readable only by the intended runtime account.
- `tls/fullchain.pem` and `tls/privkey.pem`: matching for that origin,
  readable by the container's non-root Node user without making the key
  available to other users. Use the trusted certificate process from the
  main Jarvis install guide, never dismiss certificate warnings.
- `models/`: put the checksum-verified Whisper and Piper files here. Use the
  pinned `runtime/speech/download-models.sh` with this directory as argument.
- `launcher/lan-url.txt`: put only that exact HTTPS origin on one line. Do
  not put the LAN login, Google secrets or TLS key here.

Without `config/jarvis.env`, the voice server does not listen. The dashboard
tile shows setup instructions. Once the app is built and the files are ready,
restart the app and pull the exact `qwen3:0.6b` tag in this app's `ollama`
service using the host's app administration route. Open the tile and select
**Open Jarvis**. The real phone must trust the certificate and be on the
same permitted LAN. Confirm version, real voice reply and playback before
relying on it. Do not forward router ports or disable auth.
