import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { RoomSummary, UserProfile } from '@syncflix/shared';
import * as api from '../services/api';

const STORAGE_KEY = 'syncflix.session.v1';

interface PersistedSession {
  userId?: string;
  token?: string;
  user?: UserProfile;
  reducedMotion?: boolean;
  recentRooms?: Array<{ code: string; name: string; joinedAt: number }>;
  localGroups?: Array<{ id: string; name: string; membersCount: number; lastCode?: string }>;
}

interface AppState {
  ready: boolean;
  token: string | null;
  user: UserProfile | null;
  reducedMotion: boolean;
  publicRooms: RoomSummary[];
  recentRooms: Array<{ code: string; name: string; joinedAt: number }>;
  localGroups: Array<{ id: string; name: string; membersCount: number; lastCode?: string }>;
  localMatchMediaUri: Record<string, { uri: string; name: string }>;
  authError: string | null;

  bootstrap: () => Promise<void>;
  refreshPublicRooms: () => Promise<void>;
  updateUserProfile: (patch: Partial<UserProfile>) => Promise<void>;
  setReducedMotion: (val: boolean) => Promise<void>;
  recordRecentRoom: (code: string, name: string) => Promise<void>;
  addLocalGroup: (name: string, lastCode?: string) => Promise<void>;
  setLocalMatchFile: (roomCode: string, uri: string, name: string) => void;
  logoutAndSwitchGuest: () => Promise<void>;
}

async function saveSession(partial: PersistedSession): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const prev = raw ? (JSON.parse(raw) as PersistedSession) : {};
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prev, ...partial }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  ready: false,
  token: null,
  user: null,
  reducedMotion: false,
  publicRooms: [],
  recentRooms: [],
  localGroups: [
    { id: 'grp-1', name: 'Friday Sci-Fi Crew', membersCount: 4 },
    { id: 'grp-2', name: 'Midnight Anime & Music', membersCount: 3 },
  ],
  localMatchMediaUri: {},
  authError: null,

  bootstrap: async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const saved: PersistedSession = raw ? JSON.parse(raw) : {};
      if (saved.recentRooms) set({ recentRooms: saved.recentRooms });
      if (saved.localGroups) set({ localGroups: saved.localGroups });
      if (saved.reducedMotion !== undefined) set({ reducedMotion: saved.reducedMotion });

      const auth = await api.authGuest(
        saved.user ?? (saved.userId ? { id: saved.userId } : undefined)
      );
      await saveSession({ userId: auth.user.id, token: auth.token, user: auth.user });
      set({ token: auth.token, user: auth.user, ready: true, authError: null });
    } catch (err) {
      // Fallback offline guest so UI remains browsable even if server isn't started yet
      const fallbackUser: UserProfile = {
        id: 'offline-guest',
        displayName: 'AYUSH KUMAR',
        username: 'ayush_kumar',
        email: '',
        avatarUrl: null,
        isPremium: false,
        notificationsEnabled: true,
      };
      set({
        user: fallbackUser,
        ready: true,
        authError: (err as Error).message,
      });
    }
  },

  refreshPublicRooms: async () => {
    try {
      const res = await api.listPublicRooms();
      set({ publicRooms: res.rooms });
    } catch {
      // Keep previous list if server unreachable
    }
  },

  updateUserProfile: async (patch) => {
    const { token, user } = get();
    if (!user) return;
    if (token) {
      const res = await api.updateProfile(token, patch);
      set({ user: res.user });
      await saveSession({ user: res.user });
    } else {
      const next = { ...user, ...patch };
      set({ user: next });
      await saveSession({ user: next });
    }
  },

  setReducedMotion: async (val) => {
    set({ reducedMotion: val });
    await saveSession({ reducedMotion: val });
  },

  recordRecentRoom: async (code, name) => {
    const filtered = get().recentRooms.filter((r) => r.code !== code);
    const next = [{ code, name, joinedAt: Date.now() }, ...filtered].slice(0, 12);
    set({ recentRooms: next });
    await saveSession({ recentRooms: next });
  },

  addLocalGroup: async (name, lastCode) => {
    const next = [
      { id: `grp-${Date.now()}`, name: name.trim(), membersCount: 1, lastCode },
      ...get().localGroups,
    ];
    set({ localGroups: next });
    await saveSession({ localGroups: next });
  },

  setLocalMatchFile: (roomCode, uri, name) => {
    set((s) => ({
      localMatchMediaUri: {
        ...s.localMatchMediaUri,
        [roomCode]: { uri, name },
      },
    }));
  },

  logoutAndSwitchGuest: async () => {
    const auth = await api.authGuest({ displayName: 'Syncflix Guest' });
    await saveSession({ userId: auth.user.id, token: auth.token, user: auth.user });
    set({ token: auth.token, user: auth.user, authError: null });
  },
}));
