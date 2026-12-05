import {
  BeatEnvelope,
  ChatMessage,
  ClientWsMessage,
  MediaLoadPayload,
  PlaybackCommandPayload,
  PlaybackStatus,
  RoomMember,
  RoomPrivacy,
  ServerWsMessage,
} from '@syncflix/shared';
import { getWsBaseUrl } from '../config';

export interface SyncRoomSnapshot {
  roomId: string;
  code: string;
  name: string;
  privacy: RoomPrivacy;
  capacity: number;
  hostUserId: string;
  hostLocked: boolean;
  musicSyncEnabled: boolean;
  media: MediaLoadPayload | null;
  currentTime: number;
  duration: number;
  status: PlaybackStatus;
  speed: number;
  serverAt: number;
  members: RoomMember[];
  blocked: Array<{ userId: string; displayName: string; username: string }>;
  chat: ChatMessage[];
}

export interface SyncClientCallbacks {
  onStatus: (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected') => void;
  onState: (state: SyncRoomSnapshot) => void;
  onCommand: (cmd: { from: string; seq: number; serverAt: number; payload: PlaybackCommandPayload }) => void;
  onCorrect: (corr: { time: number; by: number; serverAt: number; hard: boolean }) => void;
  onChat: (msg: ChatMessage) => void;
  onMembers: (data: {
    hostUserId: string;
    hostLocked: boolean;
    musicSyncEnabled: boolean;
    members: RoomMember[];
    blocked: Array<{ userId: string; displayName: string; username: string }>;
  }) => void;
  onBeat: (beat: BeatEnvelope) => void;
  onVoiceSignal: (data: { from: string; to?: string; signal: unknown }) => void;
  onKicked: (reason: string) => void;
  onError: (msg: string) => void;
  onLatencyUpdate: (rttMs: number, clockOffsetMs: number) => void;
}

export class SyncWsClient {
  private ws: WebSocket | null = null;
  private closedManually = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  public rttMs = 0;
  public clockOffsetMs = 0;

  constructor(
    private roomCode: string,
    private userId: string,
    private token: string,
    private callbacks: SyncClientCallbacks
  ) {}

  connect(): void {
    this.closedManually = false;
    this.callbacks.onStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    const url = `${getWsBaseUrl()}?room=${encodeURIComponent(this.roomCode)}&token=${encodeURIComponent(this.token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.callbacks.onStatus('connected');
      this.send({ t: 'ping', clientAt: Date.now() });
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        this.send({ t: 'ping', clientAt: Date.now() });
      }, 5000);
    };

    ws.onmessage = (event) => {
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerWsMessage;
      } catch {
        return;
      }
      this.dispatch(msg);
    };

    ws.onerror = () => {
      this.callbacks.onError('WebSocket connection error');
    };

    ws.onclose = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.closedManually) {
        this.callbacks.onStatus('disconnected');
        return;
      }
      this.callbacks.onStatus('reconnecting');
      const delay = Math.min(8000, 600 * Math.pow(1.6, this.reconnectAttempt));
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };
  }

  private dispatch(msg: ServerWsMessage): void {
    switch (msg.t) {
      case 'pong': {
        const now = Date.now();
        const rtt = Math.max(0, now - msg.clientAt);
        const offset = msg.serverAt - (msg.clientAt + rtt / 2);
        this.rttMs = Math.round(rtt);
        this.clockOffsetMs = Math.round(offset);
        this.callbacks.onLatencyUpdate(this.rttMs, this.clockOffsetMs);
        break;
      }
      case 'state':
        this.callbacks.onState({
          roomId: msg.roomId,
          code: msg.code,
          name: msg.name,
          privacy: msg.privacy,
          capacity: msg.capacity,
          hostUserId: msg.hostUserId,
          hostLocked: msg.hostLocked,
          musicSyncEnabled: msg.musicSyncEnabled,
          media: msg.media,
          currentTime: msg.currentTime,
          duration: msg.duration,
          status: msg.status,
          speed: msg.speed,
          serverAt: msg.serverAt,
          members: msg.members,
          blocked: msg.blocked,
          chat: msg.chat,
        });
        break;
      case 'cmd':
        this.callbacks.onCommand({
          from: msg.from,
          seq: msg.seq,
          serverAt: msg.serverAt,
          payload: msg.payload,
        });
        break;
      case 'correct':
        this.callbacks.onCorrect({
          time: msg.time,
          by: msg.by,
          serverAt: msg.serverAt,
          hard: msg.hard,
        });
        break;
      case 'chat':
        this.callbacks.onChat(msg.message);
        break;
      case 'members':
        this.callbacks.onMembers(msg);
        break;
      case 'beat':
        this.callbacks.onBeat(msg);
        break;
      case 'voiceSignal':
        this.callbacks.onVoiceSignal(msg);
        break;
      case 'kicked':
        this.closedManually = true;
        this.callbacks.onKicked(msg.reason);
        break;
      case 'error':
        this.callbacks.onError(msg.message);
        break;
    }
  }

  send(msg: ClientWsMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close(1000, 'Left room');
    this.ws = null;
  }
}
