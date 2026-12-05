# Syncflix Watch-Party App

Cross-platform (iOS, Android, and Web) real-time watch-party application built with **Expo (React Native + Web)** and a **Node.js / TypeScript WebSocket + SQLite** backend.

## Architecture

- `packages/shared` — Shared TypeScript protocol schemas, `MediaSourceAdapter` contract, URL/source parsers (YouTube, Google Drive, Telegram), and timestamp-based synchronization + drift-correction math.
- `apps/server` — Express + `ws` WebSocket server + `node:sqlite` persistence:
  - Guest authentication (`POST /api/auth/guest`) & profile updates (`PATCH /api/users/me`)
  - 6-digit room lifecycle (`POST /api/rooms`, `GET /api/rooms`, `GET /api/rooms/:code`, `POST /api/rooms/:code/join` with rate limiting)
  - Local file upload & byte-range (`206 Partial Content`) streaming (`POST /api/media/upload`, `GET /api/media/stream/:fileId`)
  - Google Drive resolver & range proxy (`POST /api/sources/gdrive/resolve`, `GET /api/sources/gdrive/stream/:fileId`)
  - Telegram resolver & optional Bot API stream proxy (`POST /api/sources/telegram/resolve`, `GET /api/sources/telegram/stream/:fileId`)
  - Authoritative WebSocket room clock (`/ws`) with command coalescing, 150ms/1000ms drift correction, deterministic host takeover, moderation (kick/block/promote), live chat/reactions, music-sync beat envelope fan-out, and WebRTC signaling relay.
- `apps/mobile` — Single Expo codebase for Web, iOS, and Android:
  - 5-tab navigation: **Home**, **Groups**, **Public**, **Friends**, **Profile**
  - Watch Lobby (`/room/[code]`) with `SyncPlayer` (HTML5 + `hls.js` + YouTube IFrame API on web; `expo-video` + WebView YouTube bridge on native)
  - Web Audio API onset/BPM **Music-Sync Visualizer** with reduced-motion accessibility option
  - **Voice Chat** bar with WebRTC peer signaling

## Running Locally

### 1. Start the Backend Server (port `4000`)
```bash
npm run dev:server
```
Optional environment variables:
- `PORT=4000`
- `TELEGRAM_BOT_TOKEN=<your_bot_token>` (enables Telegram Bot `file_id` streaming)
- `SYNCFLIX_TOKEN_SECRET=<secret>`

### 2. Start the Web / Mobile Client
```bash
npm run dev:web
```
Or for native iOS/Android with Expo:
```bash
npm --workspace=@syncflix/mobile run start
```
If testing on a physical mobile device, set `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:4000`.

### 3. Run Tests & Builds
```bash
npm run build:shared
npm run build:server
npm test
npm --workspace=@syncflix/mobile run typecheck
npm run build:web
```
