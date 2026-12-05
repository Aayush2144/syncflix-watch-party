import { DatabaseSync } from 'node:sqlite';
import {
  ChatMessage,
  MediaLoadPayload,
  RecordedCommand,
  RoomPrivacy,
  RoomSummary,
  UserProfile,
} from '@syncflix/shared';

export interface StoredRoom {
  id: string;
  code: string;
  name: string;
  privacy: RoomPrivacy;
  capacity: number;
  hostUserId: string;
  hostLocked: boolean;
  musicSyncEnabled: boolean;
  createdAt: number;
}

export interface StoredUploadedMedia {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  diskPath: string;
  createdAt: number;
}

export class SyncflixDb {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        displayName TEXT NOT NULL,
        username TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        passwordHash TEXT,
        avatarUrl TEXT,
        isPremium INTEGER NOT NULL DEFAULT 0,
        notificationsEnabled INTEGER NOT NULL DEFAULT 1,
        provider TEXT NOT NULL DEFAULT 'guest',
        authId TEXT,
        createdAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        privacy TEXT NOT NULL,
        capacity INTEGER NOT NULL,
        hostUserId TEXT NOT NULL,
        hostLocked INTEGER NOT NULL DEFAULT 1,
        musicSyncEnabled INTEGER NOT NULL DEFAULT 0,
        createdAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS members (
        roomId TEXT NOT NULL,
        userId TEXT NOT NULL,
        role TEXT NOT NULL,
        connectedAt INTEGER NOT NULL,
        lastSeen INTEGER NOT NULL,
        blocked INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (roomId, userId)
      );

      CREATE TABLE IF NOT EXISTS media (
        roomId TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        mediaId TEXT NOT NULL,
        mediaUrl TEXT,
        title TEXT,
        durationMs INTEGER,
        thumbnail TEXT,
        localMode TEXT,
        createdAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS commands (
        id TEXT PRIMARY KEY,
        roomId TEXT NOT NULL,
        fromUserId TEXT NOT NULL,
        op TEXT NOT NULL,
        time REAL,
        speed REAL,
        mediaJson TEXT,
        sentAt INTEGER NOT NULL,
        serverAt INTEGER NOT NULL,
        seq INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        roomId TEXT NOT NULL,
        userId TEXT NOT NULL,
        displayName TEXT NOT NULL,
        text TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'text',
        emoji TEXT,
        sentAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS uploaded_files (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        mimeType TEXT NOT NULL,
        sizeBytes INTEGER NOT NULL,
        diskPath TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      );
    `);

    // Migrate existing databases created before passwordHash column existed
    const cols = this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'passwordHash')) {
      this.db.exec('ALTER TABLE users ADD COLUMN passwordHash TEXT;');
    }
    this.db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_registered_email
        ON users(LOWER(email)) WHERE email <> '' AND provider = 'local';
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_registered_username
        ON users(LOWER(username)) WHERE provider = 'local';
    `);
  }

  upsertUser(user: UserProfile, provider = 'guest'): UserProfile {
    const existing = this.getUserById(user.id);
    if (existing) {
      this.db
        .prepare(
          `UPDATE users SET displayName = ?, username = ?, email = ?, avatarUrl = ?, isPremium = ?, notificationsEnabled = ? WHERE id = ?`
        )
        .run(
          user.displayName,
          user.username,
          user.email,
          user.avatarUrl ?? null,
          user.isPremium ? 1 : 0,
          user.notificationsEnabled ? 1 : 0,
          user.id
        );
      return this.getUserById(user.id)!;
    }

    this.db
      .prepare(
        `INSERT INTO users (id, displayName, username, email, avatarUrl, isPremium, notificationsEnabled, provider, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        user.displayName,
        user.username,
        user.email,
        user.avatarUrl ?? null,
        user.isPremium ? 1 : 0,
        user.notificationsEnabled ? 1 : 0,
        provider,
        Date.now()
      );
    return this.getUserById(user.id)!;
  }

  getUserById(id: string): UserProfile | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      displayName: String(row.displayName),
      username: String(row.username),
      email: String(row.email ?? ''),
      avatarUrl: row.avatarUrl ? String(row.avatarUrl) : null,
      isPremium: Boolean(row.isPremium),
      notificationsEnabled: Boolean(row.notificationsEnabled),
      provider: row.provider === 'local' ? 'local' : 'guest',
    };
  }

  isRegisteredAccountConflict(email: string, username: string, excludeUserId?: string): 'email' | 'username' | null {
    const emailRow = this.db
      .prepare(
        `SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND provider = 'local' AND (? IS NULL OR id <> ?)`
      )
      .get(email, excludeUserId ?? null, excludeUserId ?? null) as { id?: string } | undefined;
    if (emailRow?.id) return 'email';

    const userRow = this.db
      .prepare(
        `SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND provider = 'local' AND (? IS NULL OR id <> ?)`
      )
      .get(username, excludeUserId ?? null, excludeUserId ?? null) as { id?: string } | undefined;
    if (userRow?.id) return 'username';

    return null;
  }

  registerUserAccount(params: {
    id: string;
    displayName: string;
    username: string;
    email: string;
    passwordHash: string;
  }): UserProfile {
    const existing = this.getUserById(params.id);
    if (existing && existing.provider !== 'local') {
      this.db
        .prepare(
          `UPDATE users
           SET displayName = ?, username = ?, email = ?, passwordHash = ?, provider = 'local'
           WHERE id = ?`
        )
        .run(params.displayName, params.username, params.email, params.passwordHash, params.id);
      return this.getUserById(params.id)!;
    }

    this.db
      .prepare(
        `INSERT INTO users (id, displayName, username, email, passwordHash, avatarUrl, isPremium, notificationsEnabled, provider, createdAt)
         VALUES (?, ?, ?, ?, ?, NULL, 0, 1, 'local', ?)`
      )
      .run(
        params.id,
        params.displayName,
        params.username,
        params.email,
        params.passwordHash,
        Date.now()
      );
    return this.getUserById(params.id)!;
  }

  getUserAuthByIdentifier(identifier: string): { user: UserProfile; passwordHash: string } | null {
    const row = this.db
      .prepare(
        `SELECT * FROM users
         WHERE provider = 'local' AND passwordHash IS NOT NULL
           AND (LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?))
         LIMIT 1`
      )
      .get(identifier, identifier) as Record<string, unknown> | undefined;
    if (!row || !row.passwordHash) return null;
    return {
      user: {
        id: String(row.id),
        displayName: String(row.displayName),
        username: String(row.username),
        email: String(row.email ?? ''),
        avatarUrl: row.avatarUrl ? String(row.avatarUrl) : null,
        isPremium: Boolean(row.isPremium),
        notificationsEnabled: Boolean(row.notificationsEnabled),
        provider: 'local',
      },
      passwordHash: String(row.passwordHash),
    };
  }

  createRoom(room: StoredRoom): StoredRoom {
    this.db
      .prepare(
        `INSERT INTO rooms (id, code, name, privacy, capacity, hostUserId, hostLocked, musicSyncEnabled, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        room.id,
        room.code,
        room.name,
        room.privacy,
        room.capacity,
        room.hostUserId,
        room.hostLocked ? 1 : 0,
        room.musicSyncEnabled ? 1 : 0,
        room.createdAt
      );
    return room;
  }

  getRoomByCode(code: string): StoredRoom | null {
    const row = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      code: String(row.code),
      name: String(row.name),
      privacy: row.privacy as RoomPrivacy,
      capacity: Number(row.capacity),
      hostUserId: String(row.hostUserId),
      hostLocked: Boolean(row.hostLocked),
      musicSyncEnabled: Boolean(row.musicSyncEnabled),
      createdAt: Number(row.createdAt),
    };
  }

  updateRoomFlags(
    roomId: string,
    updates: Partial<Pick<StoredRoom, 'hostUserId' | 'hostLocked' | 'musicSyncEnabled' | 'name'>>
  ): void {
    const fields: string[] = [];
    const values: Array<string | number> = [];
    if (updates.hostUserId !== undefined) {
      fields.push('hostUserId = ?');
      values.push(updates.hostUserId);
    }
    if (updates.hostLocked !== undefined) {
      fields.push('hostLocked = ?');
      values.push(updates.hostLocked ? 1 : 0);
    }
    if (updates.musicSyncEnabled !== undefined) {
      fields.push('musicSyncEnabled = ?');
      values.push(updates.musicSyncEnabled ? 1 : 0);
    }
    if (updates.name !== undefined) {
      fields.push('name = ?');
      values.push(updates.name);
    }
    if (fields.length === 0) return;
    values.push(roomId);
    this.db.prepare(`UPDATE rooms SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  }

  listPublicRooms(limit = 30): RoomSummary[] {
    const rows = this.db
      .prepare(
        `SELECT r.*, m.title AS mediaTitle, m.type AS mediaType,
                (SELECT COUNT(*) FROM members mb WHERE mb.roomId = r.id AND mb.blocked = 0) AS memberCount
         FROM rooms r
         LEFT JOIN media m ON m.roomId = r.id
         WHERE r.privacy = 'public'
         ORDER BY r.createdAt DESC
         LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      roomId: String(row.id),
      code: String(row.code),
      name: String(row.name),
      privacy: row.privacy as RoomPrivacy,
      capacity: Number(row.capacity),
      hostUserId: String(row.hostUserId),
      hostLocked: Boolean(row.hostLocked),
      musicSyncEnabled: Boolean(row.musicSyncEnabled),
      memberCount: Number(row.memberCount ?? 0),
      mediaTitle: row.mediaTitle ? String(row.mediaTitle) : undefined,
      mediaType: row.mediaType ? (String(row.mediaType) as RoomSummary['mediaType']) : undefined,
      createdAt: Number(row.createdAt),
    }));
  }

  upsertMember(roomId: string, userId: string, role: 'host' | 'participant', blocked = false): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO members (roomId, userId, role, connectedAt, lastSeen, blocked)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(roomId, userId) DO UPDATE SET role = excluded.role, lastSeen = excluded.lastSeen, blocked = excluded.blocked`
      )
      .run(roomId, userId, role, now, now, blocked ? 1 : 0);
  }

  setMemberBlocked(roomId: string, userId: string, blocked: boolean): void {
    this.db
      .prepare('UPDATE members SET blocked = ?, lastSeen = ? WHERE roomId = ? AND userId = ?')
      .run(blocked ? 1 : 0, Date.now(), roomId, userId);
  }

  isUserBlocked(roomId: string, userId: string): boolean {
    const row = this.db
      .prepare('SELECT blocked FROM members WHERE roomId = ? AND userId = ?')
      .get(roomId, userId) as { blocked?: number } | undefined;
    return Boolean(row?.blocked);
  }

  getBlockedUsers(roomId: string): Array<{ userId: string; displayName: string; username: string }> {
    const rows = this.db
      .prepare(
        `SELECT m.userId, u.displayName, u.username
         FROM members m
         JOIN users u ON u.id = m.userId
         WHERE m.roomId = ? AND m.blocked = 1`
      )
      .all(roomId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      userId: String(r.userId),
      displayName: String(r.displayName),
      username: String(r.username),
    }));
  }

  setRoomMedia(roomId: string, media: MediaLoadPayload): void {
    this.db
      .prepare(
        `INSERT INTO media (roomId, type, mediaId, mediaUrl, title, durationMs, thumbnail, localMode, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(roomId) DO UPDATE SET
           type = excluded.type,
           mediaId = excluded.mediaId,
           mediaUrl = excluded.mediaUrl,
           title = excluded.title,
           durationMs = excluded.durationMs,
           thumbnail = excluded.thumbnail,
           localMode = excluded.localMode`
      )
      .run(
        roomId,
        media.type,
        media.mediaId,
        media.mediaUrl ?? null,
        media.title ?? null,
        media.durationMs ?? null,
        media.thumbnail ?? null,
        media.localMode ?? null,
        Date.now()
      );
  }

  getRoomMedia(roomId: string): MediaLoadPayload | null {
    const row = this.db.prepare('SELECT * FROM media WHERE roomId = ?').get(roomId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      type: String(row.type) as MediaLoadPayload['type'],
      mediaId: String(row.mediaId),
      mediaUrl: row.mediaUrl ? String(row.mediaUrl) : undefined,
      title: row.title ? String(row.title) : undefined,
      durationMs: row.durationMs !== null && row.durationMs !== undefined ? Number(row.durationMs) : undefined,
      thumbnail: row.thumbnail ? String(row.thumbnail) : undefined,
      localMode: row.localMode ? (String(row.localMode) as 'uploaded' | 'match') : undefined,
    };
  }

  recordCommand(roomId: string, cmd: RecordedCommand): void {
    this.db
      .prepare(
        `INSERT INTO commands (id, roomId, fromUserId, op, time, speed, mediaJson, sentAt, serverAt, seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cmd.id,
        roomId,
        cmd.from,
        cmd.op,
        cmd.time ?? null,
        cmd.speed ?? null,
        cmd.media ? JSON.stringify(cmd.media) : null,
        cmd.sentAt,
        cmd.serverAt,
        cmd.seq
      );

    // Keep only recent 50 commands per room
    this.db
      .prepare(
        `DELETE FROM commands WHERE roomId = ? AND seq <= (
           SELECT COALESCE(MAX(seq), 0) - 50 FROM commands WHERE roomId = ?
         )`
      )
      .run(roomId, roomId);
  }

  getRecentCommands(roomId: string, limit = 30): RecordedCommand[] {
    const rows = this.db
      .prepare('SELECT * FROM commands WHERE roomId = ? ORDER BY seq DESC LIMIT ?')
      .all(roomId, limit) as Array<Record<string, unknown>>;
    return rows
      .reverse()
      .map((r) => ({
        id: String(r.id),
        seq: Number(r.seq),
        from: String(r.fromUserId),
        op: String(r.op) as RecordedCommand['op'],
        time: r.time !== null && r.time !== undefined ? Number(r.time) : undefined,
        speed: r.speed !== null && r.speed !== undefined ? Number(r.speed) : undefined,
        media: r.mediaJson ? (JSON.parse(String(r.mediaJson)) as MediaLoadPayload) : undefined,
        sentAt: Number(r.sentAt),
        serverAt: Number(r.serverAt),
      }));
  }

  addChatMessage(msg: ChatMessage): void {
    this.db
      .prepare(
        `INSERT INTO chat_messages (id, roomId, userId, displayName, text, kind, emoji, sentAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(msg.id, msg.roomId, msg.from, msg.displayName, msg.text, msg.kind, msg.emoji ?? null, msg.sentAt);
  }

  getRecentChat(roomId: string, limit = 60): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages WHERE roomId = ? ORDER BY sentAt DESC LIMIT ?')
      .all(roomId, limit) as Array<Record<string, unknown>>;
    return rows
      .reverse()
      .map((r) => ({
        id: String(r.id),
        roomId: String(r.roomId),
        from: String(r.userId),
        displayName: String(r.displayName),
        text: String(r.text),
        kind: String(r.kind) as ChatMessage['kind'],
        emoji: r.emoji ? String(r.emoji) : undefined,
        sentAt: Number(r.sentAt),
      }));
  }

  saveUploadedFile(file: StoredUploadedMedia): void {
    this.db
      .prepare(
        `INSERT INTO uploaded_files (id, filename, mimeType, sizeBytes, diskPath, createdAt)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(file.id, file.filename, file.mimeType, file.sizeBytes, file.diskPath, file.createdAt);
  }

  getUploadedFile(id: string): StoredUploadedMedia | null {
    const row = this.db.prepare('SELECT * FROM uploaded_files WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      filename: String(row.filename),
      mimeType: String(row.mimeType),
      sizeBytes: Number(row.sizeBytes),
      diskPath: String(row.diskPath),
      createdAt: Number(row.createdAt),
    };
  }

  close(): void {
    this.db.close();
  }
}
