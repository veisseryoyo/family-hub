# OpenJarvis community package

This includes Jarvis v0.5.17, a dedicated local Ollama service and a dashboard
tile. The tile is not a proxy for the voice app. The backend requires its
own LAN HTTPS, matching certificate and login. Keep Umbrel login enabled.

The Yoyo catalog and its app build source are public. The separate local
store alternative can stay on the NAS. Never put live data or credentials
in either catalog or upload a private image. When building this
candidate, the Umbrel needs network access to fetch the pinned public base
images and build dependencies. The original 0.5.10 user installation reached a real voice turn. In-place
0.5.17 update is checked in a fixture and still needs on-device validation.
Do not uninstall or delete an existing install to update it.

Before enabling the package on a host, confirm ports 8197 (dashboard tile),
8196 (Jarvis HTTPS unless changed) and 11435 (dedicated local Ollama) are
free. Family Hub uses its own port. Do not run the packaged and standalone
Jarvis services together with the same ports. Do not remove existing app data
or model volumes. This app has its own Ollama volume.

The admin prepares these files in this app's **actual** Umbrel data root,
not in the catalog. Do not put them in Git:

- `config/jarvis.env`: start from `hooks/runtime-0.5.17/.env.lan.example`; set your home
  private IPv4 address, trusted subnet, exact HTTPS origin and a unique
  Jarvis login. Keep the file readable only by the intended runtime account.
- `tls/fullchain.pem` and `tls/privkey.pem`: matching for that origin,
  readable by the container's non-root Node user without making the key
  available to other users. Use the trusted certificate process from the
  main Jarvis install guide, never dismiss certificate warnings.
- `models/`: put the checksum-verified Whisper and Piper files here. Use the
  pinned `hooks/runtime-0.5.17/speech/download-models.sh` with this directory as argument.
- `launcher/lan-url.txt`: put only that exact HTTPS origin on one line. Do
  not put the LAN login, Google secrets or TLS key here.

Without `config/jarvis.env`, the voice server does not listen. The dashboard
tile shows setup instructions. Once the app is built and the files are ready,
restart the app and pull the exact `qwen3:0.6b` tag in this app's `ollama`
service using the host's app administration route. Open the tile and select
**Open Jarvis**. The real phone must trust the certificate and be on the
same permitted LAN. Confirm version, real voice reply and playback before
relying on it. Do not forward router ports or disable auth.


## Updating an existing OpenJarvis install

Use **Update** for OpenJarvis in Umbrel when 0.5.17 is offered. Do not
uninstall or run first-time setup again. Check that expanded OpenJarvis
status says `Home app version: 0.5.17` before changing settings. Use the
existing application data root and edit `config/jarvis.env` privately.
Keep its current address, TLS files, model files, and login. Never upload it.

- `PIPER_LENGTH_SCALE=1.20` slows speech. The default is `1.00` and maximum
  is `1.35`. It affects only spoken replies. For Joe at normal speed use
  `PIPER_LENGTH_SCALE=1.00` or leave it unset.
- `PIPER_VOICE=british` selects Northern English (CC BY-SA 4.0); `ryan`
  selects Ryan (American English, CC BY-NC-SA 4.0, non-commercial use);
  `joe` selects Joe (American English, CC0); `default`
  keeps the old voice. Before switching, run the installed
  `hooks/runtime-0.5.17/speech/download-models.sh --voice british` or
  `--voice ryan` or `--voice joe`, passing the existing `models` directory as the final
  argument. Restart after editing and check the selected voice in status.
  [Voice attributions and links](https://github.com/veisseryoyo/openjarvis-voice/blob/f0fe9aafda0a10d16c04e94f4ad458b370e836cb/README.md).
- `LAN_HOUSEHOLD_GUEST=1` is optional. Every device on your configured
  trusted private subnet can use Jarvis without a separate Jarvis password.
  Only direct local HTTPS on a `/24` to `/30` subnet is allowed. Do not use
  it with other accounts, guest networks, port forwarding or a tunnel.
  Google/Firebase are not available in this mode; the Umbrel login is
  unchanged. You still trust the existing TLS cert and allow the mic in
  each browser. Keep the current username/password in the private config so
  setting `LAN_HOUSEHOLD_GUEST=0` and restarting restores login immediately.

Confirm a real voice reply after applying each change. Wake word and cloud
providers are not included.
