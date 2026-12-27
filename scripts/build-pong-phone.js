// Bản tĩnh tùy chọn. Chỉ lấy mã SDK từ commit đã chọn, không chạy script của SDK.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const sdk = process.argv[2];
if (!sdk) throw new Error("node scripts/build-pong-phone.js <thư mục Git của SDK>");
const revision = "08ad2c496161f45fec3d245393fb7943b12c342d";
const git = (...args) => execFileSync("git", ["-C", sdk, ...args], { encoding: "utf8" });
if (git("rev-parse", "HEAD").trim() !== revision) throw new Error("Cần Controller+ SDK v0.41.6");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist");
fs.mkdirSync(out); // Không ghi đè bản đã tạo.
fs.mkdirSync(path.join(out, "sdk/src"), { recursive: true });
for (const file of git("ls-tree", "--name-only", "-r", revision, "src").trim().split("\n")) {
  if (/^src\/[a-z0-9-]+\.mjs$/.test(file)) {
    fs.writeFileSync(path.join(out, "sdk", file), git("show", revision + ":" + file));
  }
}
fs.writeFileSync(path.join(out, "sdk/LICENSE.md"), git("show", revision + ":LICENSE.md"));

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script defer src="(js\/[a-z0-9/-]+\.js)"/g)].map((m) => m[1]);
const main = '<script defer src="js/main.js"></script>';
if (!html.includes(main)) throw new Error("Không tìm thấy js/main.js");
for (const file of [...scripts, "js/vi-dict.js", "js/pong-phone.js", "styles.css", "sw.js",
  "offline.html", "icon.svg", "og-image.png", "og-image.svg", "manifest.webmanifest", "LICENSE"]) {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}
fs.writeFileSync(path.join(out, "index.html"), html.replace(main, '<script defer src="js/pong-phone.js"></script>\n  ' + main));
