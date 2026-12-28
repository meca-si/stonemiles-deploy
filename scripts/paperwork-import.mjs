#!/usr/bin/env node
// File one paperwork file into a STONEMILES profile via the admin
// import door (importPaperworkAdmin). Token: env PAPERWORK_IMPORT_TOKEN
// or ~/.config/stonemiles/paperwork-import-token.txt (never in repo).
// Usage:
//   node scripts/paperwork-import.mjs --unit 8669 --kind bol \
//     --load-number 4937158-1 --file ~/path/bol.jpg [--note "..."]
//   node scripts/paperwork-import.mjs --profile-id 1 --kind statement --file week4.pdf
// Kinds: rate_con | bol | pod | statement | fuel_receipt | other
// Match: --load-id N | --load-number X | --pickup City --delivery City [--date "Dec 24"]
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : null;
};
const file = arg("file");
const kind = arg("kind");
if (!file || !kind) {
  console.error("need --file and --kind (see header)");
  process.exit(2);
}
let token = process.env.PAPERWORK_IMPORT_TOKEN?.trim();
if (!token) {
  const p = path.join(homedir(), ".config/stonemiles/paperwork-import-token.txt");
  if (existsSync(p)) token = readFileSync(p, "utf8").trim();
}
if (!token) {
  console.error("no import token (env PAPERWORK_IMPORT_TOKEN or ~/.config/stonemiles/paperwork-import-token.txt)");
  process.exit(2);
}
const bytes = readFileSync(file.replace(/^~/, homedir()));
const body = {
  action: "importPaperworkAdmin",
  args: {
    token,
    profileId: arg("profile-id") ? Number(arg("profile-id")) : null,
    unit: arg("unit"),
    loadId: arg("load-id") ? Number(arg("load-id")) : null,
    loadNumber: arg("load-number"),
    pickupCity: arg("pickup"),
    deliveryCity: arg("delivery"),
    dateText: arg("date"),
    docKind: kind,
    fileName: path.basename(file),
    note: arg("note"),
    dataBase64: bytes.toString("base64"),
  },
};
const base = process.env.STONEMILES_APP_URL ?? "https://app.stonervision.io";
const res = await fetch(`${base}/actions`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const json = await res.json().catch(() => ({}));
console.log(JSON.stringify({ status: res.status, ...json }, null, 2));
process.exit(res.ok && json?.data?.ok ? 0 : 1);
