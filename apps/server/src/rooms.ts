import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import {
  ChatMessage,
  ClientWsMessage,
  computeExpectedTime,
  DRIFT_HARD_THRESHOLD_SEC,
  DRIFT_SOFT_THRESHOLD_SEC,
  MediaLoadPayload,
  PlaybackCommandPayload,
  PlaybackStatus,
  RoomMember,
  RoomPrivacy,
  ServerWsMessage,
  shouldCoalesceCommand,
  UserProfile,
} from '@syncflix/shared';
import { StoredRoom, SyncflixDb } from './db';

interface ActiveConnection {
  ws: WebSocket;
  user: UserProfile;
  connectedAt: number;
  lastSeen: number;
  reportedTime?: number;
  driftMs?: number;
  voiceMuted: boolean;
}

interface ActiveRoomState {
  room: StoredRoom;
  media: MediaLoadPayload | null;
  status: PlaybackStatus;
  currentTime: number;
  duration: number;
  speed: number;
  updatedAt: number;
  seq: number;
  lastCmdAt: number;
  connections: Map<string, ActiveConnection>;
}

export class RoomManager {
  private rooms = new Map<string, ActiveRoomState>();

  constructor(private db: SyncflixDb) {}

  generateUniqueCode(): string {
    for (let i = 0; i < 30; i++) {
      const code = String(crypto.randomInt(100000, 1000000));
      if (!this.db.getRoomByCode(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate unique 6-digit room code');
  }

  createRoom(params: {
    hostUser: UserProfile;
    name: string;
    privacy: RoomPrivacy;
    capacity?: number;
    musicSyncEnabled?: boolean;
    media?: MediaLoadPayload | null;
  }): StoredRoom {
    const code = this.generateUniqueCode();
    const capacity =
      params.capacity ?? (params.privacy === 'private' ? 4 : 20);
    const room: StoredRoom = {
      id: crypto.randomUUID(),
      code,
      name: params.name.trim() || `${params.hostUser.displayName}'s Watch Party`,
      privacy: params.privacy,
      capacity,
      hostUserId: params.hostUser.id,
      hostLocked: true,
      musicSyncEnabled: Boolean(params.musicSyncEnabled),
      createdAt: Date.now(),
    };
    this.db.createRoom(room);
    this.db.upsertMember(room.id, params.hostUser.id, 'host', false);
    if (params.media) {
      this.db.setRoomMedia(room.id, params.media);
    }
    this.getOrLoadRoom(code);
    return room;
  }

  getOrLoadRoom(code: string): ActiveRoomState | null {
    const existing = this.rooms.get(code);
    if (existing) return existing;

    const stored = this.db.getRoomByCode(code);
    if (!stored) return null;

    const media = this.db.getRoomMedia(stored.id);
    const recentCmds = this.db.getRecentCommands(stored.id, 1);
    const lastSeq = recentCmds.length > 0 ? recentCmds[recentCmds.length - 1].seq : 0;

    const state: ActiveRoomState = {
      room: stored,
      media,
      status: 'paused',
      currentTime: 0,
      duration: media?.durationMs ? media.durationMs / 1000 : 0,
      speed: 1,
      updatedAt: Date.now(),
      seq: lastSeq,
      lastCmdAt: 0,
      connections: new Map(),
    };
    this.rooms.set(code, state);
    return state;
  }

  canJoinRoom(code: string, userId: string): { ok: true; room: StoredRoom } | { ok: false; code: string; message: string } {
    const active = this.getOrLoadRoom(code);
    if (!active) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'No watch party found for that 6-digit code.' };
    }
    if (this.db.isUserBlocked(active.room.id, userId)) {
      return { ok: false, code: 'USER_BLOCKED', message: 'You have been blocked from this room by the host.' };
    }
    if (!active.connections.has(userId) && active.connections.size >= active.room.capacity) {
      return {
        ok: false,
        code: 'ROOM_FULL',
        message: `Room is at capacity (${active.room.capacity} members).`,
      };
    }
    return { ok: true, room: active.room };
  }

  attachConnection(ws: WebSocket, code: string, user: UserProfile): void {
    const active = this.getOrLoadRoom(code);
    if (!active) {
      this.send(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: 'Room does not exist.' });
      ws.close();
      return;
    }

    const check = this.canJoinRoom(code, user.id);
    if (!check.ok) {
      this.send(ws, { t: 'error', code: check.code, message: check.message });
      ws.close();
      return;
    }

    // Close duplicate socket if same user reconnects
    const prev = active.connections.get(user.id);
    if (prev && prev.ws !== ws && prev.ws.readyState === WebSocket.OPEN) {
      prev.ws.close(1000, 'Reconnected from another tab/device');
    }

    // If no active host is currently connected, re-elect if host left
    const hasOnlineHost = Array.from(active.connections.values()).some(
      (c) => c.user.id === active.room.hostUserId
    );
    if (!hasOnlineHost && active.connections.size === 0 && active.room.hostUserId !== user.id) {
      // Original host is absent and room was empty — promote incoming user or keep original if they rejoin
      active.room.hostUserId = user.id;
      this.db.updateRoomFlags(active.room.id, { hostUserId: user.id });
    }

    const role: 'host' | 'participant' =
      active.room.hostUserId === user.id ? 'host' : 'participant';

    this.db.upsertMember(active.room.id, user.id, role, false);

    const now = Date.now();
    active.connections.set(user.id, {
      ws,
      user,
      connectedAt: now,
      lastSeen: now,
      voiceMuted: true,
    });

    // Send authoritative state snapshot + recent commands & chat
    const expectedTime = this.getAuthoritativeTime(active, now);
    this.send(ws, {
      t: 'state',
      roomId: active.room.id,
      code: active.room.code,
      name: active.room.name,
      privacy: active.room.privacy,
      capacity: active.room.capacity,
      hostUserId: active.room.hostUserId,
      hostLocked: active.room.hostLocked,
      musicSyncEnabled: active.room.musicSyncEnabled,
      media: active.media,
      currentTime: expectedTime,
      duration: active.duration,
      status: active.status,
      speed: active.speed,
      serverAt: now,
      members: this.buildMembersList(active),
      blocked: this.db.getBlockedUsers(active.room.id),
      commands: this.db.getRecentCommands(active.room.id, 30),
      chat: this.db.getRecentChat(active.room.id, 60),
    });

    this.broadcastMembers(active);
  }

  handleMessage(code: string, userId: string, msg: ClientWsMessage): void {
    const active = this.rooms.get(code);
    if (!active) return;
    const conn = active.connections.get(userId);
    if (!conn) return;
    conn.lastSeen = Date.now();

    switch (msg.t) {
      case 'ping': {
        this.send(conn.ws, {
          t: 'pong',
          clientAt: msg.clientAt,
          serverAt: Date.now(),
        });
        break;
      }

      case 'cmd': {
        this.handleCommand(active, conn, msg.payload);
        break;
      }

      case 'pos': {
        this.handlePositionReport(active, conn, msg.currentTime, msg.status);
        break;
      }

      case 'chat': {
        const text = (msg.text ?? '').trim().slice(0, 1000);
        if (!text && !msg.emoji) return;
        const chatMsg: ChatMessage = {
          id: crypto.randomUUID(),
          roomId: active.room.id,
          from: conn.user.id,
          displayName: conn.user.displayName,
          text,
          kind: msg.kind ?? 'text',
          emoji: msg.emoji,
          sentAt: Date.now(),
        };
        this.db.addChatMessage(chatMsg);
        this.broadcast(active, { t: 'chat', message: chatMsg });
        break;
      }

      case 'hostLock': {
        if (conn.user.id !== active.room.hostUserId) {
          this.send(conn.ws, {
            t: 'error',
            code: 'FORBIDDEN',
            message: 'Only the host can change playback lock.',
          });
          return;
        }
        active.room.hostLocked = Boolean(msg.locked);
        this.db.updateRoomFlags(active.room.id, { hostLocked: active.room.hostLocked });
        this.broadcastMembers(active);
        break;
      }

      case 'musicSync': {
        if (conn.user.id !== active.room.hostUserId && active.room.hostLocked) {
          this.send(conn.ws, {
            t: 'error',
            code: 'FORBIDDEN',
            message: 'Host lock is enabled.',
          });
          return;
        }
        active.room.musicSyncEnabled = Boolean(msg.enabled);
        this.db.updateRoomFlags(active.room.id, { musicSyncEnabled: active.room.musicSyncEnabled });
        this.broadcastMembers(active);
        break;
      }

      case 'moderate': {
        this.handleModeration(active, conn, msg.targetUserId, msg.action);
        break;
      }

      case 'beat': {
        this.broadcast(
          active,
          {
            t: 'beat',
            from: conn.user.id,
            bpm: msg.bpm,
            energy: msg.energy,
            onset: msg.onset,
            bands: msg.bands,
            at: msg.at,
          },
          conn.user.id
        );
        break;
      }

      case 'voiceState': {
        conn.voiceMuted = Boolean(msg.muted);
        this.broadcastMembers(active);
        break;
      }

      case 'voiceSignal': {
        if (msg.to) {
          const target = active.connections.get(msg.to);
          if (target) {
            this.send(target.ws, {
              t: 'voiceSignal',
              from: conn.user.id,
              to: msg.to,
              signal: msg.signal,
            });
          }
        } else {
          this.broadcast(
            active,
            {
              t: 'voiceSignal',
              from: conn.user.id,
              signal: msg.signal,
            },
            conn.user.id
          );
        }
        break;
      }

      default:
        break;
    }
  }

  handleDisconnect(code: string, userId: string): void {
    const active = this.rooms.get(code);
    if (!active) return;
    const removed = active.connections.delete(userId);
    if (!removed) return;

    // Deterministic host takeover if the host disconnected and others remain
    if (active.room.hostUserId === userId && active.connections.size > 0) {
      const sorted = Array.from(active.connections.values()).sort(
        (a, b) => a.connectedAt - b.connectedAt
      );
      const nextHost = sorted[0];
      active.room.hostUserId = nextHost.user.id;
      this.db.updateRoomFlags(active.room.id, { hostUserId: nextHost.user.id });
      this.db.upsertMember(active.room.id, nextHost.user.id, 'host', false);

      const sysMsg: ChatMessage = {
        id: crypto.randomUUID(),
        roomId: active.room.id,
        from: 'system',
        displayName: 'Syncflix',
        text: `${nextHost.user.displayName} is now the host.`,
        kind: 'system',
        sentAt: Date.now(),
      };
      this.db.addChatMessage(sysMsg);
      this.broadcast(active, { t: 'chat', message: sysMsg });
    }

    this.broadcastMembers(active);
  }

  private handleCommand(
    active: ActiveRoomState,
    conn: ActiveConnection,
    payload: PlaybackCommandPayload
  ): void {
    const isHost = conn.user.id === active.room.hostUserId;
    if (active.room.hostLocked && !isHost) {
      this.send(conn.ws, {
        t: 'error',
        code: 'HOST_LOCKED',
        message: 'Only the host can control playback right now.',
      });
      return;
    }

    // Coalesce stale commands older than last authoritative command
    if (
      shouldCoalesceCommand({
        incomingAt: payload.at,
        lastAt: active.lastCmdAt,
      }) &&
      active.lastCmdAt - payload.at > 2000
    ) {
      return;
    }

    const now = Date.now();
    const currentExpected = this.getAuthoritativeTime(active, now);

    switch (payload.op) {
      case 'play': {
        active.currentTime = payload.time !== undefined ? Math.max(0, payload.time) : currentExpected;
        active.status = 'playing';
        active.updatedAt = now;
        break;
      }
      case 'pause': {
        active.currentTime = payload.time !== undefined ? Math.max(0, payload.time) : currentExpected;
        active.status = 'paused';
        active.updatedAt = now;
        break;
      }
      case 'buffer': {
        active.currentTime = payload.time !== undefined ? Math.max(0, payload.time) : currentExpected;
        active.status = 'buffering';
        active.updatedAt = now;
        break;
      }
      case 'seek': {
        active.currentTime = Math.max(0, payload.time ?? currentExpected);
        active.updatedAt = now;
        break;
      }
      case 'speedChange': {
        active.currentTime = currentExpected;
        active.speed = Math.min(2, Math.max(0.25, payload.speed ?? 1));
        active.updatedAt = now;
        break;
      }
      case 'load': {
        if (payload.media) {
          active.media = payload.media;
          active.duration = payload.media.durationMs ? payload.media.durationMs / 1000 : 0;
          active.currentTime = payload.time ?? 0;
          active.status = 'paused';
          active.updatedAt = now;
          this.db.setRoomMedia(active.room.id, payload.media);
        }
        break;
      }
    }

    active.seq += 1;
    active.lastCmdAt = payload.at;

    this.db.recordCommand(active.room.id, {
      id: crypto.randomUUID(),
      seq: active.seq,
      from: conn.user.id,
      op: payload.op,
      time: active.currentTime,
      speed: active.speed,
      media: payload.media,
      sentAt: payload.at,
      serverAt: now,
    });

    this.broadcast(active, {
      t: 'cmd',
      from: conn.user.id,
      seq: active.seq,
      serverAt: now,
      payload: {
        ...payload,
        time: active.currentTime,
        speed: active.speed,
      },
    });
  }

  private handlePositionReport(
    active: ActiveRoomState,
    conn: ActiveConnection,
    reportedTime: number,
    reportedStatus: PlaybackStatus
  ): void {
    if (!Number.isFinite(reportedTime) || reportedTime < 0) return;

    const now = Date.now();
    const expectedTime = this.getAuthoritativeTime(active, now);
    const driftSec = expectedTime - reportedTime;

    conn.reportedTime = reportedTime;
    conn.driftMs = Math.round(driftSec * 1000);

    // Do not send drift corrections while room is paused or buffering, or if client is host who just changed state
    if (active.status !== 'playing' || reportedStatus === 'buffering') {
      return;
    }

    const absDrift = Math.abs(driftSec);
    if (absDrift > DRIFT_SOFT_THRESHOLD_SEC) {
      this.send(conn.ws, {
        t: 'correct',
        time: expectedTime,
        by: Number(driftSec.toFixed(3)),
        serverAt: now,
        hard: absDrift > DRIFT_HARD_THRESHOLD_SEC,
      });
    }
  }

  private handleModeration(
    active: ActiveRoomState,
    conn: ActiveConnection,
    targetUserId: string,
    action: 'block' | 'unblock' | 'promote' | 'kick'
  ): void {
    if (conn.user.id !== active.room.hostUserId) {
      this.send(conn.ws, {
        t: 'error',
        code: 'FORBIDDEN',
        message: 'Only the host can moderate participants.',
      });
      return;
    }
    if (targetUserId === conn.user.id && action !== 'unblock') {
      return;
    }

    if (action === 'block') {
      this.db.setMemberBlocked(active.room.id, targetUserId, true);
      const target = active.connections.get(targetUserId);
      if (target) {
        this.send(target.ws, { t: 'kicked', reason: 'You were blocked by the host.' });
        target.ws.close(1008, 'Blocked by host');
        active.connections.delete(targetUserId);
      }
    } else if (action === 'unblock') {
      this.db.setMemberBlocked(active.room.id, targetUserId, false);
    } else if (action === 'kick') {
      const target = active.connections.get(targetUserId);
      if (target) {
        this.send(target.ws, { t: 'kicked', reason: 'You were removed by the host.' });
        target.ws.close(1008, 'Removed by host');
        active.connections.delete(targetUserId);
      }
    } else if (action === 'promote') {
      const target = active.connections.get(targetUserId);
      if (target) {
        active.room.hostUserId = targetUserId;
        this.db.updateRoomFlags(active.room.id, { hostUserId: targetUserId });
        this.db.upsertMember(active.room.id, conn.user.id, 'participant', false);
        this.db.upsertMember(active.room.id, targetUserId, 'host', false);
      }
    }

    this.broadcastMembers(active);
  }

  private getAuthoritativeTime(active: ActiveRoomState, nowMs: number): number {
    return computeExpectedTime(
      {
        currentTime: active.currentTime,
        status: active.status,
        speed: active.speed,
        updatedAt: active.updatedAt,
      },
      nowMs
    );
  }

  private buildMembersList(active: ActiveRoomState): RoomMember[] {
    return Array.from(active.connections.values()).map((c) => ({
      userId: c.user.id,
      displayName: c.user.displayName,
      username: c.user.username,
      avatarUrl: c.user.avatarUrl,
      role: c.user.id === active.room.hostUserId ? 'host' : 'participant',
      connectedAt: c.connectedAt,
      lastSeen: c.lastSeen,
      online: true,
      reportedTime: c.reportedTime,
      driftMs: c.driftMs,
      voiceMuted: c.voiceMuted,
    }));
  }

  private broadcastMembers(active: ActiveRoomState): void {
    this.broadcast(active, {
      t: 'members',
      hostUserId: active.room.hostUserId,
      hostLocked: active.room.hostLocked,
      musicSyncEnabled: active.room.musicSyncEnabled,
      members: this.buildMembersList(active),
      blocked: this.db.getBlockedUsers(active.room.id),
    });
  }

  private send(ws: WebSocket, msg: ServerWsMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(active: ActiveRoomState, msg: ServerWsMessage, excludeUserId?: string): void {
    const encoded = JSON.stringify(msg);
    for (const [uid, conn] of active.connections.entries()) {
      if (excludeUserId && uid === excludeUserId) continue;
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(encoded);
      }
    }
  }
}
