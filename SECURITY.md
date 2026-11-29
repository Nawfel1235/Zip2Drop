# Security Policy

## Supported versions

Security fixes are applied to the latest version on the `main` branch. Because this project is distributed as a self-hosted application, operators are responsible for keeping Node.js, their browser, and any tunnel or TURN software up to date.

## Reporting a vulnerability

Please do not publish credentials, private share links, personal information, or exploit details in a public issue. If private vulnerability reporting is enabled for this repository, use the **Report a vulnerability** option on its GitHub Security page. Otherwise, contact the maintainer privately through GitHub.

Include the affected version or commit, the impact, and concise reproduction steps. Allow time for the issue to be investigated before making technical details public.

## Deployment precautions

- Treat a complete ZipDrop share URL as a secret. Anyone who obtains it can attempt to join its room.
- Use HTTPS when sharing over the public internet. The Windows Internet mode uses a Cloudflare Tunnel.
- The bundled public TURN relay is a best-effort fallback, not a production service. Prefer a TURN server you control for sensitive or business use.
- Do not commit `.env` files, API tokens, Cloudflare certificates, tunnel credentials, private keys, logs containing private URLs, or generated runtime binaries.
- A successful transfer does not mean a file is safe. Scan files independently and accept transfers only from trusted senders.
