// Chạy riêng với bản dist và fixture của SDK. Không tạo phòng thật.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("@playwright/test");

test("Pong: chọn P2 trước, giữ chỗ khi rớt mạng và chỉ dựng một sân khi chơi lại", async (t) => {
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
