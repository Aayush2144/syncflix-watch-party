export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractGoogleDriveId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (!url.hostname.includes('drive.google.com') && !url.hostname.includes('docs.google.com')) {
      return null;
    }
    const idParam = url.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
      return idParam;
    }
    const match = url.pathname.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
    if (match?.[1]) return match[1];
  } catch {
    return null;
  }
  return null;
}

export function parseTelegramInput(input: string): {
  kind: 'direct_url' | 'tme_post' | 'bot_file_id' | 'invalid';
  value: string;
  channel?: string;
  messageId?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) return { kind: 'invalid', value: '' };

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
      const host = url.hostname.toLowerCase();
      if (host === 't.me' || host === 'telegram.me' || host.endsWith('.t.me')) {
        const parts = url.pathname.split('/').filter(Boolean);
        if (parts.length >= 2 && parts[0] !== 's') {
          return { kind: 'tme_post', value: trimmed, channel: parts[0], messageId: parts[1] };
        }
        if (parts.length >= 3 && parts[0] === 's') {
          return { kind: 'tme_post', value: trimmed, channel: parts[1], messageId: parts[2] };
        }
        return { kind: 'tme_post', value: trimmed };
      }
      return { kind: 'direct_url', value: trimmed };
    } catch {
      return { kind: 'invalid', value: trimmed };
    }
  }

  // Telegram Bot API file_id (alphanumeric + _ - without spaces, typically >= 20 chars)
  if (/^[A-Za-z0-9_-]{16,}$/.test(trimmed)) {
    return { kind: 'bot_file_id', value: trimmed };
  }

  return { kind: 'invalid', value: trimmed };
}

export function isValidDirectMediaUrl(input: string): boolean {
  try {
    const url = new URL(input.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?.*)?$/i.test(url.trim());
}
