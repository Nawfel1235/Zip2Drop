import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverFile = path.join(projectRoot, "server.js");
let serverProcess;
let baseUrl;

async function getFreePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function waitForServer(url) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`ZipDrop server exited with code ${serverProcess.exitCode}`);
    }
    try {
      const response = await fetch(`${url}/api/config`);
      if (response.ok) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("ZipDrop server did not become ready within 10 seconds");
}

async function createRoom() {
  const response = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
  assert.equal(response.status, 200);
  return response.json();
}

before(async () => {
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, [serverFile], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  await waitForServer(baseUrl);
});

after(() => {
  if (serverProcess && serverProcess.exitCode === null) serverProcess.kill();
});

test("serves the application shell and client scripts", async () => {
  const [page, app, arcade] = await Promise.all([
    fetch(`${baseUrl}/`),
    fetch(`${baseUrl}/app.js`),
    fetch(`${baseUrl}/arcade.js`),
  ]);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /ZipDrop/);
  assert.equal(app.status, 200);
  assert.match(await app.text(), /class SenderApp/);
  assert.equal(arcade.status, 200);
});

test("publishes the WebRTC ICE configuration", async () => {
  const response = await fetch(`${baseUrl}/api/config`);
  assert.equal(response.status, 200);
  const config = await response.json();
  assert.ok(Array.isArray(config.iceServers));
  assert.ok(config.iceServers.some((server) => String(server.urls).includes("stun:")));
});

test("creates private rooms and rejects invalid credentials", async () => {
  const room = await createRoom();
  assert.match(room.code, /^[A-HJ-NP-Z2-9]{10}$/);
  assert.ok(room.hostToken);
  assert.ok(room.accessToken);

  const invalidJoin = await fetch(`${baseUrl}/api/rooms/${room.code}/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accessToken: "not-the-room-secret" }),
  });
  assert.equal(invalidJoin.status, 403);

  const invalidPoll = await fetch(`${baseUrl}/api/rooms/${room.code}/poll?as=host&token=wrong`);
  assert.equal(invalidPoll.status, 403);
});

test("allows a valid receiver to join and notifies the sender", async () => {
  const room = await createRoom();
  const joinedResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      accessToken: room.accessToken,
      device: { name: "ZipDrop test client", deviceType: "Test" },
    }),
  });
  assert.equal(joinedResponse.status, 200);
  const receiver = await joinedResponse.json();
  assert.ok(receiver.receiverId);
  assert.ok(receiver.receiverToken);

  const poll = await fetch(`${baseUrl}/api/rooms/${room.code}/poll?as=host&token=${encodeURIComponent(room.hostToken)}`);
  assert.equal(poll.status, 200);
  const messages = await poll.json();
  assert.equal(messages.messages[0]?.type, "join");
  assert.equal(messages.messages[0]?.from, receiver.receiverId);
});
