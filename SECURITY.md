# Security

## Threat model
Family Hub is meant for a **trusted home network**. Family members pick their name without a password, like a shared fridge note. Do not expose it to the internet directly. For remote access use a VPN such as Tailscale.

On umbrelOS the app is behind Umbrel's own login by default. Keep it that way.

## What is in place
- Admin code (6+ characters) stored as a scrypt hash, with login attempt limits and expiring sessions.
- Strict Content-Security-Policy (no inline scripts or styles, no external resources), `nosniff`, no framing, no referrer.
- All user text is rendered as text, never as HTML.
- JSON-only API: other content types are rejected, which blocks cross-site form posts.
- Request size limits, per-client rate limits, and caps on members, events, tasks, shopping items, push subscriptions and live connections.
- Push subscriptions are only accepted for the known browser push services over HTTPS, so a client cannot make the server call arbitrary addresses.
- Runs as a non-root user in the container. Data and keys are never in git.
- Home Assistant control is limited to the entities you list in `HA_ENTITIES`. Do not list locks or garage doors.

## Known limits
- No per-person passwords: anyone on the network (or behind Umbrel's login) can act as any family member. Only the admin area is protected by a code.
- If you use the built-in HTTPS mode, the local CA key in `data/certs/ca.key` must stay private.
- Behind a reverse proxy all clients share the proxy's address for rate limiting. Set `TRUST_PROXY=true` only if the proxy sets `X-Forwarded-For` correctly and clients cannot reach the app directly.

## Reporting a vulnerability
Open a private security advisory on the GitHub repository (Security tab). Please do not open a public issue for vulnerabilities.
