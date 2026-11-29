/**
 * ZipDrop P2P — standalone server (zero npm dependencies, Node.js 18+).
 *
 * Serves the static frontend from ./public and brokers WebRTC handshakes
 * via /api/rooms. File bytes NEVER pass through this server — they stream
 * directly between browsers over an encrypted WebRTC DataChannel.
 *
 * Env: PORT (default 3000), OPEN_URL (if set, opened in the browser on start)
 */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const { exec } = require("node:child_process");

const PUBLIC_DIR = path.join(__dirname, "public");
const BIND_HOST = process.env.HOST || "0.0.0.0";
// Keep this below common reverse-proxy idle limits. A normal timeout returns
// an empty response and the browser immediately opens the next poll.
const LONG_POLL_MS = 12000;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const IDLE_TTL_MS = 30 * 60 * 1000;
const RECEIVER_TTL_MS = 2 * 60 * 1000;
const MAX_RECEIVERS = 8;
const MAX_BODY = 1024 * 1024; // signaling payloads are tiny
const RATE_WINDOW_MS = 60 * 1000;
// Signaling includes frequent progress acknowledgements during a transfer.
const RATE_LIMIT = 1200;
const requestBuckets = new Map();

// Public ICE config served to browsers via GET /api/config.
// STUN alone fails behind symmetric NAT / CGNAT (the classic
// "works on my wifi, dies over the internet" symptom), so we ship
// free TURN relays as fallback. Browsers try host/srflx first and
// only relay when direct P2P is impossible.
const ICE_SERVERS = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  {
    urls: [
      "stun:openrelay.metered.ca:80",
      "turn:openrelay.metered.ca:80",
      "turn:openrelay.metered.ca:443",
      "turn:openrelay.metered.ca:443?transport=tcp",
    ],
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

function getClientIp(req) {
  const fwd = (req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (fwd) return fwd.slice(0, 64);
  const raw = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "";
  return String(raw).replace(/^::ffff:/, "").slice(0, 64);
}

function sanitizeDevice(d) {
  if (!d || typeof d !== "object") return null;
  const pick = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  return {
    label: pick(d.label, 80),
    name: pick(d.name || d.label, 80),
    os: pick(d.os, 60),
    osVersion: pick(d.osVersion, 40),
    browser: pick(d.browser, 60),
    browserVersion: pick(d.browserVersion, 40),
    deviceType: pick(d.deviceType, 30),
    platform: pick(d.platform, 60),
    language: pick(d.language, 20),
    screen: pick(d.screen, 30),
    cores: num(d.cores),
    memoryGb: num(d.memoryGb),
    touch: !!d.touch,
    ua: pick(d.ua, 300),
  };
}

/** roomCode -> room */
const rooms = new Map();

function makeCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(10);
  let code = "";
  for (let i = 0; i < 10; i++) code += alphabet[bytes[i] % alphabet.length];
  return code;
}

function tokenHash(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest();
}

function safeToken(value, expectedHash) {
  const actual = tokenHash(value);
  return Buffer.isBuffer(expectedHash) && actual.length === expectedHash.length && crypto.timingSafeEqual(actual, expectedHash);
}

function sweep() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const idle = now - Math.max(room.hostLastSeen, room.createdAt);
    if (room.closed || now - room.createdAt > ROOM_TTL_MS || idle > IDLE_TTL_MS) {
      rooms.delete(code);
      continue;
    }
    for (const [id, r] of room.receivers) {
      if (now - r.lastSeen > RECEIVER_TTL_MS) room.receivers.delete(id);
    }
  }
}
setInterval(sweep, 60000).unref();

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  });
  res.end(body);
}

function securityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*");
}

function allowedRequest(req) {
  const key = getClientIp(req);
  const now = Date.now();
  let bucket = requestBuckets.get(key);
  if (!bucket || now - bucket.started > RATE_WINDOW_MS) bucket = { started: now, count: 0 };
  bucket.count++;
  requestBuckets.set(key, bucket);
  if (requestBuckets.size > 2000) {
    for (const [k, v] of requestBuckets) if (now - v.started > RATE_WINDOW_MS) requestBuckets.delete(k);
  }
  return bucket.count <= RATE_LIMIT;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve({});
      }
    });
    req.on("error", reject);
  });
}

async function collectMessages(getQueue, drain, isAlive, isAborted) {
  if (getQueue().length > 0) return { messages: drain(), alive: isAlive() };
  const deadline = Date.now() + LONG_POLL_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    if (isAborted && isAborted()) return { messages: [], alive: true, aborted: true };
    if (!isAlive()) return { messages: drain(), alive: false };
    if (getQueue().length > 0) return { messages: drain(), alive: true };
  }
  return { messages: [], alive: isAlive() };
}

function peerPublic(r) {
  return {
    id: r.id,
    device: r.device || null,
    ip: r.ip || "",
    ua: (r.ua || "").slice(0, 160),
    joinedAt: r.joinedAt || Date.now(),
    connectedAt: r.connectedAt || r.joinedAt || Date.now(),
    lastSeen: r.lastSeen || Date.now(),
    progress: r.progress || { received: 0, total: 0, pct: 0 },
  };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  let target = filePath;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // SPA fallback — unknown non-API paths render the app
    target = path.join(PUBLIC_DIR, "index.html");
  }
  const ext = path.extname(target).toLowerCase();
  securityHeaders(res);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=31536000, immutable",
  });
  fs.createReadStream(target).pipe(res);
}

async function handleApi(req, res, pathname, query) {
  securityHeaders(res);
  if (!allowedRequest(req)) return sendJson(res, 429, { error: "Too many requests. Please retry shortly." });
  // No CORS header on purpose: signaling is restricted to this origin.

  // GET /api/config — public ICE (STUN+TURN) for browsers
  if (pathname === "/api/config" && req.method === "GET") {
    return sendJson(res, 200, { iceServers: ICE_SERVERS });
  }

  const parts = pathname.split("/").filter(Boolean); // ["api","rooms",...]
  const code = (parts[2] || "").toUpperCase();
  const action = parts[3] || "";

  // POST /api/rooms — create
  if (parts.length === 2 && req.method === "POST") {
    let roomCode = makeCode();
    while (rooms.has(roomCode)) roomCode = makeCode();
    const accessToken = crypto.randomBytes(24).toString("base64url");
    const room = {
      code: roomCode,
      hostToken: crypto.randomBytes(16).toString("hex"),
      accessHash: tokenHash(accessToken),
      hostQueue: [],
      hostLastSeen: Date.now(),
      receivers: new Map(),
      createdAt: Date.now(),
      closed: false,
    };
    rooms.set(roomCode, room);
    return sendJson(res, 200, { code: roomCode, hostToken: room.hostToken, accessToken, iceServers: ICE_SERVERS });
  }

  const room = rooms.get(code);

  // POST /api/rooms/:code/join  { device?: {...} }
  if (action === "join" && req.method === "POST") {
    if (!room || room.closed)
      return sendJson(res, 404, {
        error: "Room not found or expired. Ask the sender for a fresh link.",
      });
    if (room.receivers.size >= MAX_RECEIVERS)
      return sendJson(res, 429, { error: "This link already has too many active receivers." });
    const body = await readBody(req).catch(() => ({}));
    if (!safeToken(body.accessToken, room.accessHash))
      return sendJson(res, 403, { error: "Invalid or incomplete private share link." });
    const id = crypto.randomBytes(6).toString("hex");
    const receiverToken = crypto.randomBytes(24).toString("base64url");
    const now = Date.now();
    const device = sanitizeDevice(body.device);
    const ip = getClientIp(req);
    const ua = String(req.headers["user-agent"] || "").slice(0, 300);
    room.receivers.set(id, {
      id,
      tokenHash: tokenHash(receiverToken),
      queue: [],
      lastSeen: now,
      joinedAt: now,
      connectedAt: now,
      device,
      ip,
      ua,
      progress: { received: 0, total: 0, pct: 0 },
    });
    room.hostQueue.push({
      from: id,
      to: "host",
      type: "join",
      payload: device ? { device } : null,
      ip,
      ua,
      ts: now,
    });
    return sendJson(res, 200, { receiverId: id, receiverToken, iceServers: ICE_SERVERS });
  }

  // POST /api/rooms/:code/signal
  if (action === "signal" && req.method === "POST") {
    if (!room || room.closed) return sendJson(res, 404, { error: "Room gone" });
    const body = await readBody(req);
    const msg = {
      from: body.from,
      to: body.to,
      type: body.type,
      payload: body.payload,
      ts: Date.now(),
    };
    if (body.from === "host") {
      if (body.token !== room.hostToken) return sendJson(res, 403, { error: "Forbidden" });
      room.hostLastSeen = Date.now();
      const receiver = room.receivers.get(body.to);
      if (!receiver) return sendJson(res, 404, { error: "Receiver gone" });
      receiver.queue.push(msg);
    } else {
      const receiver = room.receivers.get(body.from);
      if (!receiver) return sendJson(res, 403, { error: "Unknown receiver" });
      if (!safeToken(body.receiverToken, receiver.tokenHash)) return sendJson(res, 403, { error: "Forbidden" });
      receiver.lastSeen = Date.now();
      // Track device-info / download progress server-side so the sender
      // keeps a live view even if the WebRTC channel flaps.
      if (body.type === "device-info" && body.payload) {
        const d = sanitizeDevice(body.payload.device || body.payload);
        if (d) receiver.device = d;
      } else if (body.type === "progress" && body.payload) {
        const p = body.payload || {};
        const received = Math.max(0, Number(p.received) || 0);
        const total = Math.max(0, Number(p.total) || 0);
        receiver.progress = {
          received,
          total,
          pct: total > 0 ? Math.min(100, (received / total) * 100) : 0,
          state: String(p.state || "").slice(0, 20),
          ts: Date.now(),
        };
      }
      room.hostQueue.push(msg);
    }
    return sendJson(res, 200, { ok: true });
  }

  // GET /api/rooms/:code/poll
  if (action === "poll" && req.method === "GET") {
    if (!room || room.closed) return sendJson(res, 200, { messages: [], closed: true });
    let aborted = false;
    req.on("aborted", () => { aborted = true; });
    res.on("close", () => { if (!res.writableEnded) aborted = true; });
    if (query.get("as") === "host") {
      if (query.get("token") !== room.hostToken) return sendJson(res, 403, { error: "Forbidden" });
      room.hostLastSeen = Date.now();
      const result = await collectMessages(
        () => room.hostQueue,
        () => room.hostQueue.splice(0, room.hostQueue.length),
        () => !room.closed && rooms.has(room.code),
        () => aborted || res.writableEnded,
      );
      if (result.aborted || res.writableEnded) return;
      const peers = [...room.receivers.values()].map(peerPublic);
      return sendJson(res, 200, {
        messages: result.messages,
        closed: !result.alive,
        receivers: [...room.receivers.keys()],
        peers,
      });
    }
    const receiver = room.receivers.get(query.get("id") || "");
    if (!receiver) return sendJson(res, 200, { messages: [], closed: true });
    if (!safeToken(query.get("token"), receiver.tokenHash)) return sendJson(res, 403, { error: "Forbidden" });
    receiver.lastSeen = Date.now();
    const result = await collectMessages(
      () => receiver.queue,
      () => receiver.queue.splice(0, receiver.queue.length),
      () => !room.closed && rooms.has(room.code),
      () => aborted || res.writableEnded,
    );
    if (result.aborted || res.writableEnded) return;
    return sendJson(res, 200, {
      messages: result.messages,
      closed: !result.alive,
      iceServers: ICE_SERVERS,
    });
  }

  // GET /api/rooms/:code/peers?as=host&token=... — detailed downloader list
  if (action === "peers" && req.method === "GET") {
    if (!room || room.closed) return sendJson(res, 200, { peers: [], closed: true });
    if (query.get("as") !== "host" || query.get("token") !== room.hostToken)
      return sendJson(res, 403, { error: "Forbidden" });
    room.hostLastSeen = Date.now();
    return sendJson(res, 200, { peers: [...room.receivers.values()].map(peerPublic), closed: false });
  }

  // POST /api/rooms/:code/close
  if (action === "close" && req.method === "POST") {
    if (!room) return sendJson(res, 200, { ok: true });
    let token = query.get("token") || "";
    if (!token) {
      const body = await readBody(req).catch(() => ({}));
      token = body.token || "";
    }
    if (token !== room.hostToken) return sendJson(res, 403, { error: "Forbidden" });
    room.closed = true;
    rooms.delete(room.code);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: "Not Found" });
}

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return null;
}

function start(port, attempt) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;
    if (pathname.startsWith("/api/")) {
      handleApi(req, res, pathname, url.searchParams).catch(() => {
        if (!res.headersSent) sendJson(res, 500, { error: "Internal error" });
        else res.end();
      });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      return res.end();
    }
    serveStatic(req, res, pathname);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE" && attempt < 10) {
      start(port + 1, attempt + 1);
    } else {
      console.error("Could not start server:", err.message);
      process.exit(1);
    }
  });

  server.listen(port, BIND_HOST, () => {
    const lan = BIND_HOST === "0.0.0.0" || BIND_HOST === "::" ? lanAddress() : null;
    console.log("");
    console.log("  ZIPDROP P2P is running");
    console.log("  ----------------------");
    console.log(`  On this PC :  http://localhost:${port}`);
    if (lan) console.log(`  On your LAN:  http://${lan}:${port}`);
    console.log("");
    console.log("  Open one of these addresses, drop a file, and share the link it gives you.");
    console.log("  Keep this window open while transferring. Press Ctrl+C to stop.");
    console.log("");
    const openUrl = process.env.OPEN_URL;
    if (openUrl) {
      const target = openUrl === "LAN" && lan ? `http://${lan}:${port}` : `http://localhost:${port}`;
      exec(`start "" "${target}"`);
    }
  });
}

const basePort = parseInt(process.env.PORT || "3000", 10);
start(basePort, 0);
