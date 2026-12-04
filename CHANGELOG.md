# Changelog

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
