import { Platform } from 'react-native';
import { MediaLoadPayload, RoomPrivacy, RoomSummary, UserProfile } from '@syncflix/shared';
import { getApiBaseUrl } from '../config';

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error((data.error as string) || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function authGuest(payload?: Partial<UserProfile>): Promise<{ token: string; user: UserProfile }> {
  return requestJson('/api/auth/guest', {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export async function registerAccount(
  payload: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    guestUserId?: string;
  },
  token?: string | null
): Promise<{ token: string; user: UserProfile }> {
  return requestJson(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function loginAccount(payload: {
  identifier: string;
  password: string;
}): Promise<{ token: string; user: UserProfile }> {
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMe(token: string): Promise<{ user: UserProfile }> {
  return requestJson('/api/auth/me', { method: 'GET' }, token);
}

export async function updateProfile(
  token: string,
  patch: Partial<UserProfile>
): Promise<{ user: UserProfile }> {
  return requestJson(
    '/api/users/me',
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
    token
  );
}

export async function listPublicRooms(): Promise<{ rooms: RoomSummary[] }> {
  return requestJson('/api/rooms');
}

export async function createRoom(
  token: string,
  params: {
    name: string;
    privacy: RoomPrivacy;
    capacity?: number;
    musicSyncEnabled?: boolean;
    media?: MediaLoadPayload | null;
  }
): Promise<{ roomId: string; code: string; room: RoomSummary }> {
  return requestJson(
    '/api/rooms',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    token
  );
}

export async function joinRoom(
  token: string,
  code: string
): Promise<{ ok: boolean; roomId: string; code: string }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code.trim())}/join`,
    { method: 'POST', body: '{}' },
    token
  );
}

export async function uploadLocalMedia(params: {
  uri: string;
  name: string;
  mimeType: string;
  file?: File;
}): Promise<{ fileId: string; title: string; streamUrl: string }> {
  const form = new FormData();
  if (Platform.OS === 'web' && params.file) {
    form.append('file', params.file, params.name);
  } else if (Platform.OS === 'web') {
    const blob = await (await fetch(params.uri)).blob();
    form.append('file', blob, params.name);
  } else {
    form.append('file', {
      uri: params.uri,
      name: params.name,
      type: params.mimeType || 'video/mp4',
    } as unknown as Blob);
  }

  const res = await fetch(`${getApiBaseUrl()}/api/media/upload`, {
    method: 'POST',
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error((data.error as string) || 'Upload failed');
  }
  return data as { fileId: string; title: string; streamUrl: string };
}

export async function resolveGoogleDrive(url: string): Promise<{
  ok: boolean;
  mediaId: string;
  streamUrl?: string;
  title?: string;
  error?: string;
}> {
  return requestJson('/api/sources/gdrive/resolve', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export async function resolveTelegram(input: string): Promise<{
  ok: boolean;
  mediaId: string;
  streamUrl?: string;
  title?: string;
  fallbackMode?: 'url';
  error?: string;
}> {
  return requestJson('/api/sources/telegram/resolve', {
    method: 'POST',
    body: JSON.stringify({ input }),
  });
}
