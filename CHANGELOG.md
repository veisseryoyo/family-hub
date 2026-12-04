# Changelog

## 1.2.3
- A successful "Test connection" in Home Assistant settings now saves the connection, so the Smart home tab appears right away (before, it only appeared after pressing Save, which is easy to miss). Other phones pick it up without reloading, also when the live connection is blocked by a proxy (checked on wake-up and every 30 s). Clearer message when connected but no devices are chosen yet.
- Smart home: lights, switches and fans are now on/off switches that show the current state and toggle with one tap (scenes and scripts keep a Run button).

## 1.2.2
- Home Assistant is found automatically (the app looks on the same machine, including the umbrelOS Home Assistant app); you only paste the access token. "Find Home Assistant" button in Settings.
- Using the app by IP address keeps working as before; only notifications need a trusted certificate, and the messages now say that.
- Notification check tries to register the service worker and shows the real error. When the phone does not trust the certificate of the opened address (Chrome SecurityError) it says so plainly and suggests the address to use (umbrel.local) or Tailscale HTTPS.

## 1.2.1
- Fix: after setting up the owner or signing in as admin, the app could throw away the new admin session (a race between two state refreshes), so every admin action answered "admin permission required". Older refreshes can no longer overwrite or delete a newer sign-in, and an expired session now returns to the sign-in screen. Verified end to end in a browser behind an HTTPS reverse proxy with the app framed from another origin, including the upgrade from 1.1.x.

## 1.2.0
- Real admin roles. One owner (chosen at setup, with their own code); everyone else is a regular member. The owner can make other family members admins (each gets their own code) and remove admin rights. Settings are enforced on the server, and regular members can no longer see a sign-in or setup form. Upgrading from an older version: the first person to open Settings picks who the owner is and must enter the existing shared code.
- Custom wallpaper photo (JPG, PNG or WebP, resized on the device, stored in the data folder).
- Home Assistant is configured in Settings: address and token are entered in the app, stored on the server, with a "Test connection" button and a device picker. Environment variables still work as a fallback.
- Read-only calendar import from Google Calendar (or any iCal link) with a secret address, refreshed every 20 minutes. Imported events are marked and cannot be edited here.
- Notification check screen (Home > Check notifications) with pass/fail for HTTPS, certificate trust, service worker, permission, subscription and the server's reach to the push service, plus a "send test" button.
- New icon, including a maskable icon for Android.

## 1.1.3
- The container now starts as root only to fix the ownership of its data folder, then runs the server as uid 1000. Fixes "unable to open database file" when the host folder is owned by root.

## 1.1.2
- Fix: the Umbrel package was missing its data folder (it was git-ignored), so the container could not write its database and did not start. The server now also prints a clear message if its data folder is not writable.

## 1.1.1
- Fix: app did not load inside the umbrelOS window because framing was blocked. New `ALLOW_FRAMING=true` option (set in the Umbrel package).

## 1.1.0
- English and Hebrew with a language switch (per device). Push notifications use each device's language.
- umbrelOS community app store package.
- Security hardening: CSP and other headers, JSON-only API, rate limits, size limits, push endpoint allowlist, admin code now 6+ characters.
- MIT license, English README, privacy and security notes.

## 1.0.0
- Calendar, tasks, shopping list, dinner call, admin settings, themes, optional Home Assistant.
