// Chạy riêng với bản dist và fixture của SDK. Không tạo phòng thật.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

test("Pong: chọn P2 trước, giữ chỗ khi rớt mạng và chỉ dựng một sân khi chơi lại", async (t) => {
  const { chromium } = require("@playwright/test");
  const sdk = process.env.PONG_SDK;
  assert.ok(sdk, "Cần PONG_SDK trỏ tới bản SDK dùng để build");
  const { networkRelay } = await import(pathToFileURL(path.resolve(sdk, "tests/network-relay-fixture.mjs")));
  const relay = await networkRelay();
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css" };
  const server = http.createServer((req, res) => {
    const file = req.url === "/" ? "/index.html" : req.url;
    const type = types[path.extname(file)];
    if (!type || !/^\/[a-z0-9/-]+\.[a-z]+$/.test(file)) return res.writeHead(404).end();
    fs.readFile(path.join(__dirname, "..", "dist", file), (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": type });
      res.end(data);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pong-"));
  let browser;
  t.after(async () => {
    await browser?.close();
    server.close();
    await relay.close();
    fs.rmSync(profile, { recursive: true, force: true });
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, chromiumSandbox: true, ignoreDefaultArgs: true,
    args: ["--headless", "--remote-debugging-pipe", "--user-data-dir=" + profile,
      "--no-first-run", "--disable-background-networking", "--mute-audio", "about:blank"],
  });
  const host = await browser.newPage({ serviceWorkers: "block" });
  let requests = 0;
  await host.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.href === "https://controller.plus/relay/api/rooms") {
      requests++;
      assert.deepEqual(route.request().postDataJSON(), { game: { id: "pong", name: "Pong" }, maxPlayers: 2 });
      return route.fulfill({ headers: { "Access-Control-Allow-Origin": origin },
        json: { ...relay.created, joinCode: "SAMPLE" } });
    }
    return url.origin === origin ? route.continue() : route.abort();
  });
  await host.goto(origin + "/#play/pong");
  await host.click("#helpOk");
  await host.click(".pong-controls button");
  assert.equal(requests, 0);
  await host.click(".pong-pair .primary");
  await host.waitForSelector(".pong-pair strong:visible");
  async function phone() {
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 844, height: 390 } });
    await page.route("**/*", (route) => new URL(route.request().url()).origin === relay.origin ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem("tap-player-name", "Sky"));
    await page.goto(relay.created.joinURL.replace("#", "?test#"));
    await page.waitForFunction(() => globalThis.controllerPlusTest?.snapshot().viewKind === "surface");
    return page;
  }
  async function tap(page, id) {
    const [x, y] = await page.evaluate((key) => globalThis.controllerPlusTest.controls().find((c) => c.id === key).center, id);
    await page.touchscreen.tap(x, y);
  }
  const a = await phone();
  await tap(a, "p2");
  await a.waitForFunction(() => globalThis.controllerPlusTest.snapshot().view.playerLabel === "P2");
  const id = await a.evaluate(() => globalThis.controllerPlusTest.snapshot().playerId);
  await a.evaluate(() => globalThis.controllerPlusTest.disconnect());
  const b = await phone();
  assert.ok(await b.evaluate(() => globalThis.controllerPlusTest.controls().find((c) => c.id === "p2").disabled));
  await tap(b, "p1");
  await a.evaluate(() => globalThis.controllerPlusTest.reconnect());
  await a.waitForFunction(() => globalThis.controllerPlusTest.snapshot().view.playerLabel === "P2");
  assert.equal(await a.evaluate(() => globalThis.controllerPlusTest.snapshot().playerId), id);
  await tap(a, "pause");
  await b.waitForFunction(() => globalThis.controllerPlusTest.controls().some((c) => c.id === "resume"));
  await tap(b, "resume");
  await host.click("#restartBtn");
  assert.equal(await host.locator(".pong-canvas").count(), 1);
  assert.equal(requests, 1);
  await host.click("#backBtn");
  assert.equal(await host.locator(".pong-local").count(), 0);
});

test("Pong: hủy sau hello phải đóng socket trước khi thử lại, không chờ welcome", { timeout: 6000 }, async (t) => {
  const { once } = require("node:events");
  const { WebSocketServer } = require("ws");
  const { mkEl } = require("./helpers");
  const relay = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  let controls, requests = 0;
  t.after(() => {
    controls?.destroy();
    for (const socket of relay.clients) socket.terminate();
    relay.close();
    delete global.GameRegistry;
    delete global.document;
    delete global.window;
    delete navigator.onLine;
  });
  await once(relay, "listening");
  const endpoint = "ws://127.0.0.1:" + relay.address().port;
  t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(url, "https://controller.plus/relay/api/rooms");
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    const room = "TEST0" + ++requests;
    return Response.json({ room, joinCode: room, endpoint });
  });

  // Chỉ mô phỏng DOM và phản hồi HTTP. Dùng bộ điều khiển và SDK thật trong dist.
  const pong = {};
  global.GameRegistry = { get: () => pong };
  global.window = mkEl("window");
  global.document = mkEl("document");
  navigator.onLine = true;
  const buttons = [];
  let code;
  global.document.createElement = (tag) => {
    const el = mkEl(tag);
    if (tag === "button") buttons.push(el);
    if (tag === "strong") code = el;
    el.replaceChildren = () => {};
    el.removeAttribute = () => {};
    el.hasAttribute = () => false;
    el.showModal = () => { el.open = true; };
    el.close = () => { el.open = false; el.onclose?.(); };
    return el;
  };
  require("../dist/js/pong-phone.js");
  controls = pong.createLocalControls((vi) => vi);
  controls.attach({ replaceWith() {} }, () => {}, () => {});
  const [open, , cancel, connect, disconnect] = buttons;
  async function start() {
    open.onclick();
    const socketReady = once(relay, "connection");
    const done = connect.onclick();
    const [socket] = await socketReady;
    const [data] = await once(socket, "message");
    const hello = JSON.parse(data);
    assert.equal(hello.type, "hello");
    assert.equal(hello.role, "host");
    assert.ok(code.hidden);
    const closed = once(socket, "close");
    function welcome() {
      if (socket.readyState === socket.OPEN) {
        socket.send(JSON.stringify({ v: 1, type: "welcome", role: "host", room: hello.room }));
      }
    }
    return { welcome, done, closed };
  }
  const first = await start();
  cancel.onclick();
  const next = await start();
  const active = [...relay.clients].filter((s) => s.readyState === s.OPEN).length;
  first.welcome();
  await Promise.all([first.done, first.closed]);
  assert.equal(active, 1, "Socket cũ vẫn mở khi thử lại");
  assert.ok(code.hidden);
  next.welcome();
  await next.done;
  assert.equal(code.hidden, false);
  assert.equal(code.textContent, "TEST02");
  disconnect.onclick();
  await next.closed;
  assert.equal(relay.clients.size, 0);
  for (const leave of [() => global.window.fire("pagehide"), () => controls.destroy()]) {
    const pending = await start();
    leave();
    await pending.closed;
    await pending.done;
    assert.equal(relay.clients.size, 0);
    assert.ok(code.hidden);
  }
  assert.equal(requests, 4);
});
