export type MediaSourceType = 'youtube' | 'local' | 'gdrive' | 'url' | 'telegram';

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'buffering';

export type RoomPrivacy = 'private' | 'public';

export type CommandOp = 'play' | 'pause' | 'seek' | 'speedChange' | 'load' | 'buffer';

export interface MediaMeta {
  title?: string;
  durationMs?: number;
  thumbnail?: string;
}

export interface MediaLoadPayload {
  type: MediaSourceType;
  mediaId: string;
  mediaUrl?: string;
  title?: string;
  durationMs?: number;
  thumbnail?: string;
  localMode?: 'uploaded' | 'match';
}

export interface MediaSourceAdapter {
  type: MediaSourceType;
  id: string;
  meta: MediaMeta;
  load(params: { currentTime?: number; speed?: number; autoplay?: boolean }): void;
  getCurrentTime(): number;
  getDuration(): number;
  play(): void;
  pause(): void;
  pauseToSeek(t: number): void;
  setSpeed(s: number): void;
  onTimeupdate(cb: (t: number) => void): () => void;
  onReady(cb: () => void): () => void;
  onDestroy(): void;
}

export interface PlaybackState {
  source: MediaSourceType;
  mediaId: string;
  mediaUrl?: string;
  title?: string;
  currentTime: number;
  duration: number;
  speed: number;
  status: PlaybackStatus;
  updatedAt: number;
}

export interface UserProfile {
  id: string;
  displayName: string;
  username: string;
  email: string;
  avatarUrl?: string | null;
  isPremium: boolean;
  notificationsEnabled: boolean;
  provider?: 'guest' | 'local';
}

export interface RoomMember {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  role: 'host' | 'participant';
  connectedAt: number;
  lastSeen: number;
  online: boolean;
  reportedTime?: number;
  driftMs?: number;
  voiceMuted?: boolean;
}

export interface PlaybackCommandPayload {
  op: CommandOp;
  time?: number;
  speed?: number;
  media?: MediaLoadPayload;
  at: number;
}

export interface RecordedCommand {
  id: string;
  seq: number;
  from: string;
  op: CommandOp;
  time?: number;
  speed?: number;
  media?: MediaLoadPayload;
  sentAt: number;
  serverAt: number;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  from: string;
  displayName: string;
  text: string;
  kind: 'text' | 'reaction' | 'quick' | 'system';
  emoji?: string;
  sentAt: number;
}

export interface BeatEnvelope {
  from: string;
  bpm: number;
  energy: number;
  onset: boolean;
  bands?: number[];
  at: number;
}

export interface RoomSummary {
  roomId: string;
  code: string;
  name: string;
  privacy: RoomPrivacy;
  capacity: number;
  hostUserId: string;
  hostLocked: boolean;
  musicSyncEnabled: boolean;
  memberCount: number;
  mediaTitle?: string;
  mediaType?: MediaSourceType;
  createdAt: number;
}

export type ClientWsMessage =
  | { t: 'join'; roomCode: string; userId: string; token: string }
  | { t: 'cmd'; from: string; payload: PlaybackCommandPayload }
  | { t: 'pos'; from: string; currentTime: number; status: PlaybackStatus; at: number }
  | { t: 'chat'; from: string; text: string; kind?: 'text' | 'reaction' | 'quick'; emoji?: string }
  | { t: 'hostLock'; from: string; locked: boolean }
  | { t: 'musicSync'; from: string; enabled: boolean }
  | { t: 'moderate'; from: string; targetUserId: string; action: 'block' | 'unblock' | 'promote' | 'kick' }
  | { t: 'beat'; from: string; bpm: number; energy: number; onset: boolean; bands?: number[]; at: number }
  | { t: 'voiceState'; from: string; muted: boolean }
  | { t: 'voiceSignal'; from: string; to?: string; signal: unknown }
  | { t: 'ping'; clientAt: number };

export type ServerWsMessage =
  | {
      t: 'state';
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
      commands: RecordedCommand[];
      chat: ChatMessage[];
    }
  | { t: 'cmd'; from: string; seq: number; serverAt: number; payload: PlaybackCommandPayload }
  | { t: 'correct'; time: number; by: number; serverAt: number; hard: boolean }
  | { t: 'chat'; message: ChatMessage }
  | {
      t: 'members';
      hostUserId: string;
      hostLocked: boolean;
      musicSyncEnabled: boolean;
      members: RoomMember[];
      blocked: Array<{ userId: string; displayName: string; username: string }>;
    }
  | { t: 'beat'; from: string; bpm: number; energy: number; onset: boolean; bands?: number[]; at: number }
  | { t: 'voiceSignal'; from: string; to?: string; signal: unknown }
  | { t: 'kicked'; reason: string }
  | { t: 'pong'; clientAt: number; serverAt: number }
  | { t: 'error'; code: string; message: string };

export interface SourceTileSpec {
  id: string;
  label: string;
  subtitle: string;
  sourceType?: MediaSourceType;
  supported: boolean;
  primary?: boolean;
  accentColor: string;
}

export const SOURCE_TILES: SourceTileSpec[] = [
  { id: 'local', label: 'Local movie', subtitle: 'Device file or room upload', sourceType: 'local', supported: true, primary: true, accentColor: '#CE1126' },
  { id: 'youtube', label: 'YouTube', subtitle: 'Video link or ID', sourceType: 'youtube', supported: true, accentColor: '#FF0000' },
  { id: 'gdrive', label: 'Google Drive', subtitle: 'Shareable Drive link', sourceType: 'gdrive', supported: true, accentColor: '#1FA463' },
  { id: 'url', label: 'Online URL', subtitle: 'Direct MP4 / HLS .m3u8', sourceType: 'url', supported: true, accentColor: '#3B82F6' },
  { id: 'telegram', label: 'Telegram Sync', subtitle: 't.me link or bot file', sourceType: 'telegram', supported: true, accentColor: '#26A5E4' },
  { id: 'bilibili', label: 'Bilibili', subtitle: 'Coming soon', supported: false, accentColor: '#00A1D6' },
  { id: 'disney', label: 'Disney+', subtitle: 'Coming soon', supported: false, accentColor: '#113CCF' },
  { id: 'plex', label: 'Plex', subtitle: 'Coming soon', supported: false, accentColor: '#E5A00D' },
  { id: 'netflix', label: 'Netflix', subtitle: 'Coming soon', supported: false, accentColor: '#E50914' },
  { id: 'prime', label: 'Prime Video', subtitle: 'Coming soon', supported: false, accentColor: '#00A8E1' },
  { id: 'crunchyroll', label: 'Crunchyroll', subtitle: 'Coming soon', supported: false, accentColor: '#F47521' },
  { id: 'tubi', label: 'Tubi', subtitle: 'Coming soon', supported: false, accentColor: '#FA382F' },
  { id: 'zee5', label: 'ZEE5', subtitle: 'Coming soon', supported: false, accentColor: '#8230C6' },
];
