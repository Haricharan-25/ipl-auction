# IPL Mega Auction — Multiplayer Fantasy Cricket Game

A complete, production-ready multiplayer **IPL Auction Web Game** for 4–8 friends (2+ supported for testing), built to be **100% free to run and host** with zero paid APIs, zero external databases, and zero cloud storage dependencies.

---

## Features

- **Server-Authoritative Real-Time Multiplayer (`/server`):** Node.js, Express, and Socket.io managing in-memory rooms, dynamic bid slabs, anti-snipe countdowns, and `reconnectToken` session recovery via `localStorage`.
- **Broadcast-Grade UI (`/client`):** React (Vite), Tailwind CSS, `socket.io-client`, and `lucide-react` with a dark stadium broadcast theme.
- **Custom Franchise Branding (Zero Cloud Storage):** Pick from 8 custom SVG cricket crests or upload any image—automatically cropped & compressed client-side via HTML5 Canvas to `128×128px` Base64 (`< 50 KB`).
- **Web Audio API Synthesizer (Zero External Audio Files):** Built-in sound effects for bid chimes, 3-2-1 countdown ticks, and SOLD gavel slams with mute/unmute toggle.
- **152 Real IPL & International Cricketers:** Organized into 6 sets (`Marquee`, `Batters`, `Bowlers`, `All-Rounders`, `Wicketkeepers`, `Uncapped / Budget`) in `/server/data/players.json`.
- **Official IPL Guardrails & Controls:**
  - Dynamic bid slabs (`+₹10L` under ₹1 Cr, `+₹20L` ₹1–2 Cr, `+₹25L` ₹2–5 Cr, `+₹50L` ₹5 Cr+)
  - Purse reserve guardrail (`remainingMinSlots * ₹20L`)
  - Max 8 overseas in squad, max 4 overseas in Playing XI
  - 15s initial clock with 8s anti-snipe reset on every valid bid & live cues (*Going once… Going twice… SOLD!*)
  - Accelerated Round (10s clock) for unsold players
  - Host Controls: Pause/Resume, Skip/Hammer, Trigger Accelerated Round, Add AI Bots, Replace disconnected players with Auto-Bid Bots
- **Post-Auction Endgame:** Live Squad Drawer (sorted by price), interactive Playing XI selector with a 90-second timer (enforcing max 4 overseas & ≥ 1 WK), Squad Rating engine, Single Round-Robin Mini-League simulator with expandable scorecards, Auction Awards (*Most Expensive*, *Best Bargain*, *Strongest XI*), and Host **Play Again** reset.

---

## Project Structure

```text
ipl-auction/
├── client/                 # React + Vite + Tailwind CSS frontend (Vercel-ready)
│   ├── src/
│   │   ├── components/     # HomeScreen, LobbyScreen, AuctionRoom, PlayingXIScreen, LeagueScreen, SquadDrawer, TeamCrests
│   │   ├── utils/          # formatters, soundEngine (Web Audio), imageCompress (128x128 Canvas)
│   │   └── App.jsx
│   ├── .env.example
│   └── vercel.json
├── server/                 # Node.js + Express + Socket.io backend (Render-ready)
│   ├── data/players.json   # 152 cricketers across 6 sets
│   ├── tests/              # node --test unit & integration suites
│   ├── utils/auctionRules.js
│   ├── constants.js
│   ├── roomManager.js
│   ├── index.js
│   └── .env.example
└── README.md
```

---

## Run Locally

### 1. Start the Backend (`/server`)
```bash
cd server
npm install
npm start
```
The server runs on `http://localhost:3001` (health check at `http://localhost:3001/health`).

### 2. Start the Frontend (`/client`)
Open a second terminal:
```bash
cd client
npm install
npm run dev
```
Open `http://localhost:5173` in multiple browser tabs (or incognito windows) to simulate 4–8 friends, or click **+ Add AI Bot** in the lobby to test solo.

### 3. Run Tests & Production Build Check
```bash
# Run server unit & Socket.io integration tests
cd server
npm test

# Verify client production build
cd ../client
npm run build
```

---

## Free Deployment Guide (Render + Vercel)

### Step 1: Deploy `/server` on Render (Free Web Service)
1. Push this repository to GitHub.
2. Sign in to [Render](https://render.com) (free tier, no credit card required for Web Services) and click **New + → Web Service**.
3. Connect your GitHub repo and configure:
   - **Root Directory:** `server`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
4. Add Environment Variables on Render:
   - `PORT` = `3001` *(or leave unset—Render assigns `PORT` automatically)*
   - `CLIENT_URL` = `*` (later tighten to your exact Vercel URL, e.g. `https://ipl-auction-game.vercel.app`)
5. Deploy and copy your Render service URL (e.g. `https://ipl-auction-server.onrender.com`).

> **Note on Render Free Tier:** Free Render services spin down after 15 minutes of inactivity. Before starting an auction night with friends, visit `https://<your-render-url>/health` once (takes ~30s on cold boot) so the server is warm.

### Step 2: Deploy `/client` on Vercel (Free Hobby Tier)
1. Sign in to [Vercel](https://vercel.com) and click **Add New → Project**.
2. Import the same GitHub repository and configure:
   - **Root Directory:** `client`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add Environment Variable on Vercel:
   - `VITE_SERVER_URL` = `https://your-render-service.onrender.com` *(no trailing slash)*
4. Click **Deploy**.
5. (Optional) Go back to Render → Environment Variables and update `CLIENT_URL` to your exact Vercel URL (`https://your-app.vercel.app`) for strict CORS.

Share your Vercel URL with friends and enjoy the auction!
