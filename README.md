# Family Hub 🏠

A small self-hosted app for your household: **shared calendar, tasks, a shopping list and a one-tap "dinner is ready" button** that alerts every phone. English and Hebrew (switch on every device), themes and colors, optional Home Assistant buttons.

It is a PWA (add it to the home screen), one Node.js server with SQLite. No accounts, no cloud, no analytics. One household per install: every family runs its own copy and owns its own data.

![Home](docs/screenshots/en-home.png) ![Calendar](docs/screenshots/en-calendar.png) ![Settings](docs/screenshots/en-settings.png)

Hebrew version of this guide: [README.he.md](README.he.md). Privacy: [PRIVACY.md](PRIVACY.md). Security: [SECURITY.md](SECURITY.md). License: MIT.

## Features
- Pick "who am I" on each phone (no password, for a trusted home network).
- Calendar, tasks (assign to a person), shopping list. Changes show up live for everyone.
- "Dinner is ready" alert to the whole family, with a full-screen alarm when the app is open and a push notification when it is closed (needs HTTPS, see below).
- Admin area: family name, theme, background color or your own wallpaper photo, accent color, family members, Home Assistant, calendar import. There is one owner (chosen at setup, with their own code). Everyone else is a regular member, and the owner can make other people admins (each with their own code) or take it back. This is enforced on the server.
- Read-only Google Calendar import (see below).
- English and Hebrew (right-to-left). The language is chosen per device with the button at the top; notifications arrive in that device's language. Adding a language: copy the `en` block in `public/i18n.js`.
- Optional Home Assistant: connect it in Settings (address, token, test button) and switch lights or run scenes from the app.

## Install on umbrelOS (easiest)
Not yet tested on every Umbrel version (written for umbrelOS 2.x).

1. In Umbrel open the App Store, tap the three dots at the top, **Community App Stores**, paste the URL of this repository, and add it.
2. Open the "Yoyo" store, then **Family Hub**, then Install.
3. Open the app. Umbrel asks to open it over HTTPS: accept.
4. Everyone in the household picks their name. The first person to open Settings creates the admin code.

**Notifications on Android (once per phone):** Umbrel serves apps over HTTPS with its own certificate, so the browser warns until you trust it. Open Umbrel, Settings, Advanced settings, Network, HTTPS access, Advanced certificate settings, choose Android and download the certificate. Then on the phone: Settings, Security, Encryption and credentials, Install a certificate, **CA certificate**. Reopen Chrome, go to `https://umbrel.local:8187`, pick your name, tap Enable notifications, and use the menu, "Add to Home screen".
On iPhone, notifications work only after "Add to Home Screen" (iOS 16.4 or newer).

**Security on Umbrel:** the Umbrel login stays on, so only people who can sign in to your Umbrel reach the app. Do not turn it off, and do not expose the app to the internet. For remote access use Tailscale (notifications will not work there, because the Umbrel certificate does not cover Tailscale addresses).

**Updating:** Umbrel shows updates when the store's `version` changes.

## Install with Docker (any server or NAS)
1. Get the code (`git clone` or copy the folder) onto the server.
2. Edit `docker-compose.yml`: set `HOST_NAMES` to the server's IP address on your home network (give it a fixed IP in the router).
3. Run `docker compose up -d --build`.
4. On a phone on the same Wi-Fi open `http://IP:8080` for a quick start, or `https://IP:8443` for notifications.

Data (database, notification keys, certificates) is stored in `./data`. Back it up and never commit it.

### Notifications with the built-in HTTPS
Android only allows web push over HTTPS, even on a home network. On first start the server creates its own certificate authority and a certificate for `HOST_NAMES`. Once per phone:
1. In Chrome open `http://IP:8080/ca.crt` and download it.
2. Settings, Security, Encryption and credentials, Install a certificate, **CA certificate**, pick the file.
3. Open `https://IP:8443`, pick your name, tap Enable notifications.

Honest trade-offs:
- Push goes through Google (FCM), Mozilla or Apple servers. It is free and needs no account, the content is encrypted, but the phone needs internet access.
- Whoever installs the home CA trusts it. Keep `data/certs/ca.key` private.
- If the server's IP changes the certificate no longer matches, so use a fixed IP.
- Without HTTPS, an open app shows a full-screen red alert with sound. A closed app gets nothing (an Android limit).

## Google Calendar (read-only import)
No Google account login or cloud project is needed. In Google Calendar open Settings, pick the calendar, Integrate calendar, copy **Secret address in iCal format**. In Family Hub: Settings, Calendar import, paste it and give it a name. Events refresh every 20 minutes or with "Sync now". Notes:
- It is one-way and read-only: nothing is written back to Google.
- Anyone with that address can read the calendar. Keep it private; you can reset it in Google.
- Choose the time zone in the same section if times look off. Only https links to public addresses are accepted.
- Google can take a while to update its iCal feed.

## Notifications on Android (works on any address)
1. Settings, Notifications with ntfy, Save (default server is the public ntfy.sh; enter your own ntfy address to keep it at home).
2. On each phone: Home, Set up notifications. Install the ntfy app, add the shown server and topic (or tap Open in ntfy), press "I subscribed", then "Send test notification".
3. Android: set battery for ntfy to Unrestricted, otherwise alerts can be late.
With ntfy.sh the public service sees the topic name and the text "Name: dinner is ready" (see PRIVACY.md). The topic is private per person and cannot be guessed from the member list. Optional: trusted HTTPS through Tailscale for normal web notifications, see docs/TAILSCALE-HTTPS.he.md.

## Notifications not working?
Open Home, then "Check notifications". It checks, on that phone: HTTPS with a trusted certificate, service worker, permission, subscription, whether the server knows the phone and whether the server can reach the push service, and has a "send test" button. The usual cause on Android is that the page is not on a trusted HTTPS address: install your server's certificate on the phone and open the HTTPS address (on umbrelOS: `https://umbrel.local:8187` or the local IP, not a Tailscale address, which the Umbrel certificate does not cover). On iPhone, add the app to the Home Screen first (iOS 16.4 or newer). Set `VAPID_SUBJECT` to a real `mailto:` address because Apple can reject the placeholder.

## Home Assistant (optional)
The easy way: Settings, Home Assistant. The app looks for Home Assistant by itself (same machine, the umbrelOS Home Assistant app, the address you opened the app with) and fills in the address; if not, enter the address and a long-lived access token, press **Test connection**, load devices and tick the ones to show. The token is stored in the app's data folder on your server and is never sent back to the browser. The environment variables below also work, as a fallback.

Add to `environment` in the compose file (or a `.env` file that is not committed):
```
HA_URL: "http://192.168.1.60:8123"
HA_TOKEN: "<long-lived access token>"      # or HA_TOKEN_FILE with a path to a secret file
HA_ENTITIES: "light.living_room,switch.boiler,scene.movie,script.goodnight"
```
Create the token in Home Assistant: your profile, Security, Long-lived access tokens. The Smart home tab appears only when a URL and token are set. The token stays on the server. Only the entities in `HA_ENTITIES` can be controlled, and every family member can use them. Do not add locks or garage doors.

## Configuration
| Variable | Meaning |
| --- | --- |
| `PORT` | HTTP port inside the container (default 8080) |
| `DATA_DIR` | where data is stored (default `./data`, `/data` in Docker) |
| `HOST_NAMES` | enables the built-in HTTPS for these addresses (plain Docker only) |
| `ADMIN_PIN`, `ADMIN_NAME` | optional: create the owner at first start (default name Admin) instead of in the app |
| `VAPID_SUBJECT` | contact for web push, e.g. `mailto:you@example.com` |
| `ALLOW_FRAMING` | `true` lets another site frame the app (needed by umbrelOS, off by default) |
| `TRUST_PROXY` | `true` to trust `X-Forwarded-For` behind your own reverse proxy |
| `HA_URL`, `HA_TOKEN`, `HA_ENTITIES` | Home Assistant, see above |

## Development
```
npm install
node --no-warnings server.js     # http://localhost:8080
node test.js                     # flow, security and translation tests
```
Needs Node 22.5 or newer (uses the built-in `node:sqlite`). Layout: `server.js` (API, live updates, push, optional HTTPS, Home Assistant), `public/` (UI, `i18n.js`, `sw.js`), `yoyo-family-hub/` (Umbrel package), `.github/workflows/docker.yml` (multi-arch image build).

Inspired by [The Burrow](https://github.com/theNetworkChuck/the-burrow) (MIT). Written from scratch.
