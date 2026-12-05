import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import cors from 'cors';
import express, { Request, Response } from 'express';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { ClientWsMessage, MediaLoadPayload, RoomPrivacy, UserProfile } from '@syncflix/shared';
import { hashPassword, signToken, verifyPassword, verifyToken } from './auth';
import { ServerConfig } from './config';
import { SyncflixDb } from './db';
import { RoomManager } from './rooms';
import { resolveGoogleDriveSource, resolveTelegramSource } from './sources';

export interface SyncflixServerHandle {
  app: express.Express;
  httpServer: http.Server;
  wss: WebSocketServer;
  db: SyncflixDb;
  roomManager: RoomManager;
  close: () => Promise<void>;
}

export function createSyncflixServer(config: ServerConfig): SyncflixServerHandle {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const db = new SyncflixDb(config.dbPath);
  const roomManager = new RoomManager(db);

  const app = express();
  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({
    dest: config.uploadDir,
    limits: { fileSize: config.maxUploadBytes },
  });

  // Simple IP-based rate limiter for join attempts (prevent 6-digit code brute-force)
  const joinAttempts = new Map<string, { count: number; resetAt: number }>();
  function checkJoinRateLimit(ip: string): boolean {
    const now = Date.now();
    const entry = joinAttempts.get(ip);
    if (!entry || entry.resetAt < now) {
      joinAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    entry.count += 1;
    return entry.count <= 30;
  }

  function getBearerUser(req: Request): UserProfile | null {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    const token = header.slice('Bearer '.length).trim();
    const payload = verifyToken(token, config.tokenSecret);
    if (!payload) return null;
    return db.getUserById(payload.userId);
  }

  function getBaseUrl(req: Request): string {
    const rawProto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
    const proto = rawProto.split(',')[0].trim();
    const host = req.headers.host || `localhost:${config.port}`;
    return `${proto}://${host}`;
  }

  function pipeUpstream(
    upstream: globalThis.Response,
    res: Response,
    ac: AbortController
  ): void {
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    if (!upstream.body) {
      res.end();
      return;
    }
    const nodeStream = Readable.fromWeb(
      upstream.body as unknown as import('node:stream/web').ReadableStream
    );
    const cleanup = () => {
      if (!res.writableEnded) ac.abort();
      nodeStream.destroy();
    };
    res.on('close', cleanup);
    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });
    nodeStream.pipe(res);
  }

  async function fetchGoogleDriveStream(
    fileId: string,
    rangeHeader: string | undefined,
    signal: AbortSignal
  ): Promise<globalThis.Response> {
    const baseHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    };
    if (rangeHeader) baseHeaders.Range = rangeHeader;

    const firstUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
    let upstream = await fetch(firstUrl, { headers: baseHeaders, redirect: 'follow', signal });
    const ct = upstream.headers.get('content-type') || '';

    if (upstream.ok && ct.includes('text/html')) {
      const html = await upstream.text();
      const actionMatch = html.match(/action="([^"]+)"/i);
      const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i);
      const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
      if (actionMatch?.[1] && uuidMatch?.[1]) {
        const confirmUrl = new URL(actionMatch[1].replace(/&amp;/g, '&'));
        confirmUrl.searchParams.set('id', fileId);
        confirmUrl.searchParams.set('export', 'download');
        confirmUrl.searchParams.set('confirm', confirmMatch?.[1] || 't');
        confirmUrl.searchParams.set('uuid', uuidMatch[1]);
        upstream = await fetch(confirmUrl.toString(), {
          headers: baseHeaders,
          redirect: 'follow',
          signal,
        });
      } else {
        return new globalThis.Response(html, {
          status: 403,
          headers: { 'content-type': 'text/html' },
        });
      }
    }
    return upstream;
  }

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'syncflix-server', now: Date.now() });
  });

  // Serve exported Expo Web build (apps/mobile/dist) when present for single-origin deploy
  const webDistDir =
    process.env.SYNCFLIX_WEB_DIST ||
    path.resolve(process.cwd(), '../mobile/dist');
  const altWebDistDir = path.resolve(process.cwd(), 'apps/mobile/dist');
  const resolvedWebDir = fs.existsSync(webDistDir)
    ? webDistDir
    : fs.existsSync(altWebDistDir)
    ? altWebDistDir
    : null;

  // Guest auth (§7.1)
  app.post('/api/auth/guest', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<UserProfile>;
    const id = body.id && typeof body.id === 'string' ? body.id : crypto.randomUUID();
    const existing = db.getUserById(id);

    const displayName = (body.displayName || existing?.displayName || 'AYUSH KUMAR').trim().slice(0, 48);
    const usernameBase = (body.username || existing?.username || displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_'))
      .replace(/^_+|_+$/g, '') || 'guest';

    const user = db.upsertUser({
      id,
      displayName,
      username: usernameBase.slice(0, 32),
      email: (body.email ?? existing?.email ?? '').trim(),
      avatarUrl: body.avatarUrl !== undefined ? body.avatarUrl : (existing?.avatarUrl ?? null),
      isPremium: existing?.isPremium ?? false,
      notificationsEnabled: existing?.notificationsEnabled ?? true,
    });

    const token = signToken(
      { userId: user.id, exp: Date.now() + config.tokenTtlMs },
      config.tokenSecret
    );
    res.json({ token, user });
  });

  // Create permanent user account with hashed password
  app.post('/api/auth/register', (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkJoinRateLimit(`auth:${ip}`)) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
      return;
    }

    const body = (req.body ?? {}) as {
      displayName?: string;
      username?: string;
      email?: string;
      password?: string;
      guestUserId?: string;
    };

    const displayName = String(body.displayName ?? '').trim();
    const username = String(body.username ?? '').trim().toLowerCase();
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    if (displayName.length < 2 || displayName.length > 48) {
      res.status(400).json({ error: 'Display name must be 2 to 48 characters.' });
      return;
    }
    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      res.status(400).json({ error: 'Username must be 3–24 characters (letters, numbers, underscores).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const caller = getBearerUser(req);
    const targetId =
      caller && caller.provider !== 'local'
        ? caller.id
        : body.guestUserId && db.getUserById(body.guestUserId)?.provider !== 'local'
        ? body.guestUserId
        : crypto.randomUUID();

    const conflict = db.isRegisteredAccountConflict(email, username, targetId);
    if (conflict === 'email') {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (conflict === 'username') {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const user = db.registerUserAccount({
      id: targetId,
      displayName,
      username,
      email,
      passwordHash,
    });

    const token = signToken(
      { userId: user.id, exp: Date.now() + config.tokenTtlMs },
      config.tokenSecret
    );
    res.status(201).json({ token, user });
  });

  // Login with email or username + password
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkJoinRateLimit(`auth:${ip}`)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a minute.' });
      return;
    }

    const body = (req.body ?? {}) as { identifier?: string; password?: string };
    const identifier = String(body.identifier ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }

    const record = db.getUserAuthByIdentifier(identifier);
    if (!record || !verifyPassword(password, record.passwordHash)) {
      res.status(401).json({ error: 'Invalid email/username or password.' });
      return;
    }

    const token = signToken(
      { userId: record.user.id, exp: Date.now() + config.tokenTtlMs },
      config.tokenSecret
    );
    res.json({ token, user: record.user });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const user = getBearerUser(req);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.json({ user });
  });

  // Update profile / settings (§3.4)
  app.patch('/api/users/me', (req: Request, res: Response) => {
    const user = getBearerUser(req);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body ?? {}) as Partial<UserProfile>;
    const nextUsername =
      body.username !== undefined ? String(body.username).trim().toLowerCase() || user.username : user.username;
    const nextEmail =
      body.email !== undefined ? String(body.email).trim().toLowerCase() : user.email;

    if (user.provider === 'local') {
      const conflict = db.isRegisteredAccountConflict(nextEmail, nextUsername, user.id);
      if (conflict) {
        res.status(409).json({ error: `That ${conflict} is already in use.` });
        return;
      }
    }

    const updated = db.upsertUser(
      {
        ...user,
        displayName:
          body.displayName !== undefined ? String(body.displayName).trim() || user.displayName : user.displayName,
        username: nextUsername,
        email: nextEmail,
        avatarUrl: body.avatarUrl !== undefined ? body.avatarUrl : user.avatarUrl,
        notificationsEnabled:
          body.notificationsEnabled !== undefined ? Boolean(body.notificationsEnabled) : user.notificationsEnabled,
        isPremium: body.isPremium !== undefined ? Boolean(body.isPremium) : user.isPremium,
      },
      user.provider || 'guest'
    );
    res.json({ user: updated });
  });

  // List public rooms
  app.get('/api/rooms', (_req: Request, res: Response) => {
    const rooms = db.listPublicRooms(30);
    res.json({ rooms });
  });

  // Create room (§7.1)
  app.post('/api/rooms', (req: Request, res: Response) => {
    const user = getBearerUser(req);
    if (!user) {
      res.status(401).json({ error: 'Guest token required' });
      return;
    }

    const body = (req.body ?? {}) as {
      name?: string;
      privacy?: RoomPrivacy;
      capacity?: number;
      musicSyncEnabled?: boolean;
      media?: MediaLoadPayload | null;
    };

    const privacy: RoomPrivacy = body.privacy === 'public' ? 'public' : 'private';
    const capacity = body.capacity ?? (privacy === 'private' ? 4 : 20);
    const room = roomManager.createRoom({
      hostUser: user,
      name: body.name || `${user.displayName}'s Room`,
      privacy,
      capacity,
      musicSyncEnabled: Boolean(body.musicSyncEnabled),
      media: body.media ?? null,
    });

    res.status(201).json({ roomId: room.id, code: room.code, room });
  });

  // Get room metadata (§7.1)
  app.get('/api/rooms/:code', (req: Request, res: Response) => {
    const code = String(req.params.code).trim();
    const room = db.getRoomByCode(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const media = db.getRoomMedia(room.id);
    res.json({
      room: {
        roomId: room.id,
        code: room.code,
        name: room.name,
        privacy: room.privacy,
        capacity: room.capacity,
        hostUserId: room.hostUserId,
        hostLocked: room.hostLocked,
        musicSyncEnabled: room.musicSyncEnabled,
        createdAt: room.createdAt,
      },
      media,
    });
  });

  // Join room (§7.1)
  app.post('/api/rooms/:code/join', (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkJoinRateLimit(ip)) {
      res.status(429).json({ error: 'Too many join attempts. Please wait a minute.' });
      return;
    }
    const user = getBearerUser(req);
    if (!user) {
      res.status(401).json({ error: 'Guest token required' });
      return;
    }
    const code = String(req.params.code).trim();
    const check = roomManager.canJoinRoom(code, user.id);
    if (!check.ok) {
      const status = check.code === 'ROOM_NOT_FOUND' ? 404 : check.code === 'USER_BLOCKED' ? 403 : 409;
      res.status(status).json({ error: check.message, code: check.code });
      return;
    }
    res.json({ ok: true, roomId: check.room.id, code: check.room.code, room: check.room });
  });

  // Local file upload for shared watch parties (§4)
  app.post('/api/media/upload', upload.single('file'), (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'No video/audio file provided.' });
      return;
    }
    const id = crypto.randomUUID();
    const mimeType = req.file.mimetype || 'video/mp4';
    db.saveUploadedFile({
      id,
      filename: req.file.originalname || 'local-movie.mp4',
      mimeType,
      sizeBytes: req.file.size,
      diskPath: req.file.path,
      createdAt: Date.now(),
    });
    const streamUrl = `${getBaseUrl(req)}/api/media/stream/${id}`;
    res.status(201).json({
      fileId: id,
      title: req.file.originalname,
      mimeType,
      sizeBytes: req.file.size,
      streamUrl,
    });
  });

  // Range-capable streaming for uploaded local movies
  app.get('/api/media/stream/:fileId', (req: Request, res: Response) => {
    const meta = db.getUploadedFile(String(req.params.fileId));
    if (!meta || !fs.existsSync(meta.diskPath)) {
      res.status(404).json({ error: 'Uploaded media not found.' });
      return;
    }

    const stat = fs.statSync(meta.diskPath);
    const total = stat.size;
    const range = req.headers.range;

    if (range) {
      const match = range.match(/bytes=(\d+)-(\d*)/);
      if (!match) {
        res.status(416).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (start >= total || end < start) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': meta.mimeType,
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(meta.diskPath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': meta.mimeType,
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(meta.diskPath).pipe(res);
  });

  // Google Drive resolver & proxy stream (§4)
  app.post('/api/sources/gdrive/resolve', (req: Request, res: Response) => {
    const url = String((req.body as { url?: string })?.url ?? '');
    const result = resolveGoogleDriveSource(url, getBaseUrl(req));
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/sources/gdrive/stream/:fileId', async (req: Request, res: Response) => {
    const fileId = String(req.params.fileId);
    const ac = new AbortController();
    req.on('aborted', () => ac.abort());

    try {
      const upstream = await fetchGoogleDriveStream(
        fileId,
        req.headers.range ? String(req.headers.range) : undefined,
        ac.signal
      );
      const contentType = upstream.headers.get('content-type') || 'video/mp4';
      if (!upstream.ok || contentType.includes('text/html')) {
        res.status(403).json({
          error:
            'Google Drive file is private, rate-limited, or requires browser sign-in. Ensure sharing is set to "Anyone with the link".',
        });
        return;
      }
      pipeUpstream(upstream, res, ac);
    } catch (err) {
      if (ac.signal.aborted) return;
      res.status(502).json({ error: `Google Drive proxy failed: ${(err as Error).message}` });
    }
  });

  // Telegram resolver & Bot API stream proxy (§9)
  app.post('/api/sources/telegram/resolve', async (req: Request, res: Response) => {
    const input = String((req.body as { input?: string })?.input ?? '');
    const result = await resolveTelegramSource(input, getBaseUrl(req), config.telegramBotToken);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/sources/telegram/stream/:fileId', async (req: Request, res: Response) => {
    if (!config.telegramBotToken) {
      res.status(501).json({ error: 'TELEGRAM_BOT_TOKEN is not configured.' });
      return;
    }
    const fileId = String(req.params.fileId);
    try {
      const metaResp = await fetch(
        `https://api.telegram.org/bot${config.telegramBotToken}/getFile?file_id=${encodeURIComponent(fileId)}`
      );
      const metaData = (await metaResp.json()) as {
        ok: boolean;
        result?: { file_path?: string };
      };
      if (!metaData.ok || !metaData.result?.file_path) {
        res.status(404).json({ error: 'Telegram file not found.' });
        return;
      }
      const fileUrl = `https://api.telegram.org/file/bot${config.telegramBotToken}/${metaData.result.file_path}`;
      const upstream = await fetch(fileUrl, {
        headers: req.headers.range ? { Range: String(req.headers.range) } : {},
      });
      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (upstream.body) {
        Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream).pipe(res);
      } else {
        res.end();
      }
    } catch (err) {
      res.status(502).json({ error: `Telegram stream error: ${(err as Error).message}` });
    }
  });

  if (resolvedWebDir) {
    app.use(express.static(resolvedWebDir));
    app.get(/^(?!\/(api|ws|health)(\/|$)).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(resolvedWebDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws: WebSocket, req) => {
    let joinedRoomCode: string | null = null;
    let joinedUserId: string | null = null;

    const tryAttach = (roomCode: string, token: string) => {
      const payload = verifyToken(token, config.tokenSecret);
      if (!payload) {
        ws.send(JSON.stringify({ t: 'error', code: 'UNAUTHORIZED', message: 'Invalid or expired token.' }));
        ws.close(1008, 'Unauthorized');
        return;
      }
      const user = db.getUserById(payload.userId);
      if (!user) {
        ws.send(JSON.stringify({ t: 'error', code: 'USER_NOT_FOUND', message: 'User profile not found.' }));
        ws.close(1008, 'User not found');
        return;
      }
      joinedRoomCode = roomCode;
      joinedUserId = user.id;
      roomManager.attachConnection(ws, roomCode, user);
    };

    // Support query string auth on connect: /ws?room=123456&token=...
    try {
      const parsedUrl = new URL(req.url || '/ws', 'http://localhost');
      const roomParam = parsedUrl.searchParams.get('room');
      const tokenParam = parsedUrl.searchParams.get('token');
      if (roomParam && tokenParam) {
        tryAttach(roomParam, tokenParam);
      }
    } catch {
      // Wait for explicit join message
    }

    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientWsMessage;
      } catch {
        return;
      }

      if (msg.t === 'join' && !joinedRoomCode) {
        tryAttach(msg.roomCode, msg.token);
        return;
      }

      if (!joinedRoomCode || !joinedUserId) {
        ws.send(JSON.stringify({ t: 'error', code: 'NOT_JOINED', message: 'Join a room first.' }));
        return;
      }

      roomManager.handleMessage(joinedRoomCode, joinedUserId, msg);
    });

    ws.on('close', () => {
      if (joinedRoomCode && joinedUserId) {
        roomManager.handleDisconnect(joinedRoomCode, joinedUserId);
      }
    });
  });

  return {
    app,
    httpServer,
    wss,
    db,
    roomManager,
    close: async () => {
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      db.close();
    },
  };
}
