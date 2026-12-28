# Paperwork auto-upload (admin import door)

Built 2026-12-27 on x's order: when x sends paperwork in chat
(BOL / POD / rate con / statement), Meca files it straight into
his STONEMILES profile the same turn.

## The door

Action `importPaperworkAdmin` (server/src/actions.ts), in
PUBLIC_ACTIONS because the credential is the server env secret
`PAPERWORK_IMPORT_TOKEN` (checked inside the action before any
data is read; unset or <32 chars = door closed). The token never
ships in the client and is never committed.

- Matched `rate_con` / `bol` / `pod` enter the same intake as
  in-app filings (`filePaperworkDocument`: blob + load_paperwork
  row + paperwork_filed seal + extraction read). A second page of
  the same kind inserts an additional row; identical bytes are a
  duplicate no-op.
- No match, or `statement` / `fuel_receipt` / `other`, lands
  unattached in the profile document vault (`personal_docs`,
  visible in the app) — never filed to a wrong load.
- File type is sniffed from bytes (PDF/JPG/PNG, 32B–8MB).
- Every import seals a `paperwork_imported` audit entry.
- Profile is named by `profileId` or truck `unit`; load match by
  `loadId`, `loadNumber` (reference number), or lane + date text.
  Ambiguous match = unattached.

## Use it (Meca)

Token lives at `~/.config/stonemiles/paperwork-import-token.txt`
on Meca's machine and as `PAPERWORK_IMPORT_TOKEN` on Render.

```sh
cd ~/workspace/stonemiles-git
node scripts/paperwork-import.mjs --unit 8669 --kind bol \
  --load-number 4937158-1 --file ~/workspace/receipts/bol.jpg
node scripts/paperwork-import.mjs --unit 8669 --kind statement \
  --file ~/workspace/receipts/2026-12-18-gast-statement-week3.pdf \
  --note "Week 3 statement"
```

Response: `{ ok, docId, attached, loadId, lane, duplicate }`.
`attached:false` means it is in the vault waiting to be matched —
tell x, don't guess a load.

Raw shape (if the script is unavailable): `POST
https://app.stonervision.io/actions` with
`{"action":"importPaperworkAdmin","args":{...}}` — see
scripts/paperwork-import.mjs for the exact args.

## Rotate / revoke

Change `PAPERWORK_IMPORT_TOKEN` on Render and in
`~/.config/stonemiles/paperwork-import-token.txt` together.
Unsetting it on Render closes the door immediately.
