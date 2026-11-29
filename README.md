<div align="center">

# Zip2Drop

**Private peer-to-peer file sharing in your browser.**

Transfer files directly between browsers with WebRTC. The lightweight Node.js server handles signaling; file contents are not uploaded to it.

[Features](#features) | [Quick start](#quick-start-on-windows) | [Privacy](#privacy-and-network-behaviour) | [Security](SECURITY.md) | [License](LICENSE)

![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933)
![WebRTC](https://img.shields.io/badge/Transport-WebRTC-5B6CFF)
![MIT](https://img.shields.io/badge/License-MIT-20A464)

</div>

---

## At a glance

| Component | Details |
|---|---|
| Transfer | Browser-to-browser WebRTC data channels |
| Signaling | Lightweight Node.js server |
| Runtime dependencies | None for the signaling server |
| Connection modes | Local, LAN, and public HTTPS |
| Large files | Direct-to-disk streaming in supported browsers |
| Launcher | Windows 10 and Windows 11 |

## Features

- Direct peer-to-peer transfers using WebRTC data channels.
- Private, short-lived rooms with separate sender and receiver credentials.
- Explicit receiver approval before a transfer begins.
- Live progress, acknowledgements, back-pressure, and reconnection attempts.
- Local-only, same-network, and public HTTPS sharing modes.
- Large-file streaming to disk in supported browsers through the File System Access API.
- No third-party runtime dependencies for the signaling server.

## Privacy and network behaviour

The signaling server exchanges connection setup messages and temporary room state. **It does not receive or store file contents.** WebRTC data channels use DTLS encryption.

A direct connection is preferred when the network allows it. If a TURN relay is selected, that service forwards encrypted WebRTC traffic and can observe connection metadata such as IP addresses; it cannot read the encrypted file payload. The bundled public TURN service is best-effort and is not an availability guarantee. For production use, configure a TURN service you control.

The share secret is placed after `#` in the URL. URL fragments are not included in ordinary HTTP requests. Treat the complete share link as a password: anyone who obtains it may attempt to join the room. The receiver must still accept the transfer.

Zip2Drop is a transport tool, not an antivirus. Only accept files from people you trust.

## Requirements

- Windows 10 or 11 for the one-click launcher.
- Node.js 18 or newer for manual use. The launcher can download a portable Node.js runtime on first use.
- A current browser with WebRTC support. Chrome or Edge is recommended, especially for large files.
- Internet access for Cloudflare Tunnel mode.

## Quick start on Windows

1. Download the repository and extract it to a normal folder.
2. Run `Start ZipDrop.bat`.
3. On first launch, allow the launcher to download its portable runtime tools if needed.
4. Choose a connection mode. Pressing Enter selects Local:
   - **Local:** open Zip2Drop on this computer at `http://localhost:3000`.
   - **LAN:** connect from another device on the same Wi-Fi or wired network using the local address printed by the launcher.
   - **Internet:** create a temporary HTTPS address using a Cloudflare Quick Tunnel. Anyone with the link can reach the app while the tunnel is running.
5. Select or drop a file, then send the generated private link to the recipient.
6. Keep the launcher and both browser tabs open until the transfer is complete.

The launcher stores downloaded tools in `.runtime/`. This folder is generated locally and is excluded from Git.

## Run manually

Install Node.js 18 or newer, then run this command from the repository folder:

```bash
node server.js
```

Open `http://localhost:3000` in your browser. The server also prints a LAN address when one is available.

### Configuration

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP port. If it is occupied, the server tries subsequent ports. |
| `HOST` | `0.0.0.0` | Bind address. Use `127.0.0.1` to keep the server local to this computer. |
| `OPEN_URL` | unset | Set to `1` to open the localhost URL, or `LAN` to open the LAN URL, on Windows. |

PowerShell:

```powershell
$env:PORT = "8080"
$env:HOST = "127.0.0.1"
node server.js
```

macOS or Linux:

```bash
PORT=8080 node server.js
```

Stop the server with `Ctrl+C`.

## Share over the internet

The Windows launcher can expose the local server with a Cloudflare Quick Tunnel. Quick Tunnel URLs are temporary and change when the tunnel is restarted.

For a stable hostname, configure a named Cloudflare Tunnel in your own Cloudflare account:

1. Install `cloudflared` using the [official Cloudflare instructions](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
2. Authenticate with `cloudflared tunnel login`.
3. Create a tunnel with `cloudflared tunnel create zipdrop`.
4. Configure a hostname and route it to `http://127.0.0.1:3000` using Cloudflare's named-tunnel instructions.
5. Set `CLOUDFLARE_TUNNEL_NAME=zipdrop` in the configuration section near the top of `Start ZipDrop.bat`.
6. Run the launcher and choose Internet mode.

Keep Cloudflare credentials, certificates, account identifiers, and tunnel files outside the repository. Never commit them.

## How a transfer works

1. The sender creates a temporary room on the signaling server.
2. Zip2Drop creates a share link with a random secret in its URL fragment.
3. The receiver presents that secret and receives a separate, short-lived signaling credential.
4. The browsers exchange WebRTC offer/answer messages and ICE candidates through the signaling server.
5. The browsers establish a WebRTC data channel. File bytes travel directly between peers when possible, or through a TURN relay as encrypted traffic when required.

Room and signaling state is held in server memory. Inactive rooms and disconnected receivers expire automatically. Rooms are lost when the server restarts. The current implementation allows up to eight active receivers in one room.

## Large files and browser support

For large transfers, use a current Chrome or Edge browser over HTTPS so the receiving browser can stream data directly to disk. Modern browsers treat `localhost` as a secure context. Browsers without the File System Access API use an in-memory fallback, which is limited to 512 MiB by the client.

Keep both devices awake and both browser tabs open during a transfer. Network restrictions, strict NAT, VPNs, or firewalls can prevent a direct connection; a TURN relay may be needed.

## Project layout

```text
Zip2Drop/
|-- public/
|   |-- app.js          Browser transfer client
|   |-- app.css         Main interface
|   |-- arcade.js       Optional reception mini-games
|   |-- arcade.css
|   `-- index.html
|-- server.js           HTTP server and WebRTC signaling
|-- Start ZipDrop.bat   Windows launcher
|-- package.json        Project metadata and test command
|-- test/
|   `-- server.test.mjs Server API tests
|-- SECURITY.md
`-- LICENSE
```

## Development and tests

No third-party packages are required. Run the built-in Node.js test suite with:

```bash
npm test
```

Check JavaScript syntax with:

```bash
node --check server.js
node --check public/app.js
node --check public/arcade.js
```

## Troubleshooting

- **Port already in use:** set `PORT` to a free port before running manually, or stop the process using the default port.
- **LAN device cannot connect:** confirm both devices are on the same network and allow Node.js through Windows Firewall on private networks.
- **Quick Tunnel URL does not appear:** check the launcher output and internet connection, then restart the tunnel.
- **Transfer cannot connect:** try without a VPN, check firewall/NAT restrictions, or configure a TURN relay you control.
- **Large transfer runs out of memory:** use a current Chrome or Edge release over HTTPS so the receiver can stream directly to disk.

## License

Zip2Drop is released under the [MIT License](LICENSE).
