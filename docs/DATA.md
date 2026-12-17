# What Libi stores, and what happens to the files you open

Libi runs entirely in your browser. It has no server, no account, no analytics and no cookies, and it never uploads your
files anywhere. Everything below lives in **your browser's storage on your device**, separately for each browser and each
address (the old and the new Libi address have separate storage — see "Moving a library").

## Where your data is kept

| Place (browser storage) | What is in it |
|---|---|
| IndexedDB `asset-library-v1` → `assets` | one record per model: name, type, size, counts (triangles, parts, materials, textures), dimensions and unit, tags, notes, favourite, collections, pins, colour palette, per-model lighting, missing-file list, import date, when and how often it was opened |
| IndexedDB `asset-library-v1` → `blobs` | the **original files exactly as you imported them** (model and its textures), unchanged |
| IndexedDB `asset-library-v1` → `thumbs` | four small pictures per model (hero, front, side, top), made when you import it |
| IndexedDB `asset-library-v1` → `extras` | edited or added textures, and the optimiser's cached results for a model |
| IndexedDB `asset-library-v1` → `collections` | your collections and their cover pictures |
| IndexedDB `libi-safety` → `snapshots` | the last 10 automatic snapshots of the library's **details** (names, tags, notes, collections, pins — not the files): daily, and before big changes |
| IndexedDB `libi-safety` → `sync` | only if you link devices: for each link, its encryption key (kept so it can't be read back out), the linked devices' names, and a fingerprint of each model's details from when they were last in step (to tell edits from deletions) |
| IndexedDB `libi-safety` → `quarantine` | records found damaged at start that could not be repaired — kept, not deleted |
| localStorage | settings and view preferences (layout, sort, panel positions, lighting favourites, display options), backup reminder dates, whether the tour was seen |
| Cache storage `app-…`, `three-…` | Libi's own program files, so it works offline (each file checked against its SHA-256) |

GitHub Pages, which serves Libi's program files, may keep ordinary web-server logs (such as IP addresses) — see
GitHub's privacy statement. Libi itself receives nothing. The full privacy statement is `privacy.html` on the site.

## What happens when you open a file

1. **Your browser reads the file on your device.** Nothing is sent anywhere.
2. **It is checked before use** (`tests/imports.py` proves each step):
   - its real type is read from its first bytes, not its name;
   - size limits by device: 2 GB (1 GB on low-memory devices), asking first above 400 MB (150 MB);
   - 3MF files (zip) are measured before unpacking: over 20,000 files, over 2 GB (1 GB) unpacked, or growing more than 200× is refused;
   - parts nested more than 1,000 levels deep, more than 200,000 parts, or more than 100 million (30 million) triangles are refused; heavy but valid models open with a warning;
   - textures larger than 8192 px (4096 px) or than the graphics card allows are scaled down for display — the stored file is unchanged;
   - a file the model mentions but you did not supply gets an empty stand-in: **a model can never make the browser contact a website**;
   - you can cancel at any time (button or Escape), and a job stops by itself after 10 minutes.
3. **Reading** happens in background workers where possible (OBJ, STL, PLY, large FBX), so the page stays responsive.
4. **If anything fails or you cancel, nothing is kept**: the model is released and nothing is saved.
5. **If it succeeds**, the original files, the record and four thumbnails are saved together in one step (all or nothing).
   If the browser's storage is full, the model stays open for this session and Libi says so.
6. **Deleting** a model removes its record, files, thumbnails, textures and optimiser results — nothing of it is left
   (`tests/storage.py` checks every storage area).

## Backups

**Settings → Library → Backup & restore** writes one `.a3dlib` file that you keep wherever you like.

- **Format:** an 8-byte marker `A3DLIB01`, the header length, a JSON header (records, collections, settings, and where each
  file sits), then the files themselves.
- **Restoring** checks the whole file before writing anything: header size (64 MB max), model count (100,000 max), every
  file position, repeated or unreadable records, image types. Problems are listed and skipped. **Replace** writes the backup
  first and removes models that are not in it only after everything succeeded; if anything fails, nothing old is removed.
- **Password protection (optional):** marker `A3DLIBE1`; AES-256-GCM; the key is made from your password with PBKDF2-SHA-256
  (600,000 rounds, random 16-byte salt); the file is encrypted in 8 MB parts, each with its own nonce and with the header and
  its position bound into its check — so a changed byte, a cut-off file, extra data or reordered parts are all refused.
  **Libi never stores the password. If it is forgotten, the backup cannot be opened by anyone.**
- **Automatic snapshots** (Backup & restore → Automatic snapshots → Put back) restore names, tags, notes, collections and
  pins on the models you still have; they do not contain model files.

## Moving a library

Libi moved to a new address in December 2026. Browser storage belongs to an address, so the old address offers
**Move my library there**: it makes a backup in memory and hands it to the new address inside your browser (only these two
exact addresses can exchange it; the new one only adds). Or use **Save it to a file instead**.

## Versions

IndexedDB `asset-library-v1` → `versions` (since v14.16): each model's earlier versions, as many as Settings → Library →
Earlier versions to keep allows (default 5). Each holds that version's original files, pictures, edited textures and file details.
They stay on this device; backups hold only the current version. Deleting a model deletes its versions.

## Linked devices

**Settings → Library → Linked devices.** One device shows a QR code. Its secret is in the part of the address after "#",
which browsers never send to a server. The other device opens it and confirms. From that secret both devices make a room
name and an encryption key. They meet on Libi's relay (a Cloudflare Worker, `relay/`) and pass each other a few short
notes about how to connect, encrypted so the relay can't read or change them. Then they connect directly (WebRTC,
encrypted) and the models go device to device. If the networks don't allow that, the models go through the relay in
frames each device encrypts with the link's key (the relay can't read them; it keeps nothing). Nothing is stored online. The relay keeps nothing, and as a web host it
sees the devices' IP addresses.

A code works for 10 minutes and can be shown again from Devices. **Scan a code** uses the camera only while its window is open; pictures are read on the device and never kept or sent. Everything received is cleaned like a restored backup, checked for
size, and still passes every import check when opened. **Unlink** stops it on both devices; models already copied stay
where they are. The sample model and models kept for one session only aren't shared. A device set to **Bring models when opened** keeps only pictures and details until a model is opened; this device's name, that setting and the device's own id are kept in the browser's local settings (`link.name`, `link.mode`, `link.device`).

## Erasing

**Settings → Data & privacy → Erase all Libi data…** (type ERASE) deletes everything above for this address in this browser —
library, files, snapshots, settings and the offline copy. Clearing the site's data in your browser's settings does the same.
