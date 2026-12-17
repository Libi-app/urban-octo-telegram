# Libi relay

Introduces two of a person's own devices so they can connect directly (Linked devices, Settings → Library).

- It passes short notes between devices in the same "room", and (since v14.15) their data when they can't connect directly. The devices encrypt those notes with a key from the QR code,
  so the relay can't read or change them. **Models never pass through it, and it stores nothing.**
- Limits: 8 devices per room; notes 64 KB, 120 a minute per device; data frames 1 MiB, 3,000 a minute per device; 3 GB of data per room per day; only Libi's own web addresses may use it.
- Runs on Cloudflare Workers (free plan) with one Durable Object per room, which sleeps when nobody is connected.

## Setting it up (owner, once, about 10 minutes)

1. Sign in at **dash.cloudflare.com**.
2. Go to **Workers & Pages** (under Compute) → **Create** → **Import a repository** (or "Connect to Git").
3. Connect **GitHub**, allow Cloudflare to see **Libi-app/urban-octo-telegram**, and pick that repository.
4. Fill in:
   - Project name: `libi-relay`
   - Production branch: `main`
   - **Root directory (path): `relay`**
   - Build command: leave empty. Deploy command: `npx wrangler deploy` (the default).
5. Press **Deploy** and wait for "Success".
6. Open the address it shows (`https://libi-relay.<your-name>.workers.dev`). It should say
   "Libi relay: introduces your own linked devices…". Send that address to Claude. It goes into `relay/RELAY_URL`
   as `wss://…` and is sealed into the app's security policy.

From then on, Cloudflare redeploys the relay by itself whenever `relay/` changes on `main`.

## Cost

Free-plan limits (100,000 Durable Object requests a day) cover a very large number of linkings: each one takes a few
dozen notes. If the limit is ever reached, linking pauses until the next day. Devices that are already connected keep
working, because they talk directly.
