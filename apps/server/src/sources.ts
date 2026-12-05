import { extractGoogleDriveId, isValidDirectMediaUrl, parseTelegramInput } from '@syncflix/shared';

export interface ResolvedSourceResult {
  ok: boolean;
  mediaId: string;
  streamUrl?: string;
  title?: string;
  fallbackMode?: 'url';
  error?: string;
}

export function resolveGoogleDriveSource(input: string, baseUrl: string): ResolvedSourceResult {
  const fileId = extractGoogleDriveId(input);
  if (!fileId) {
    return {
      ok: false,
      mediaId: '',
      error: 'Invalid Google Drive link or file ID. Expected a share link like https://drive.google.com/file/d/.../view.',
    };
  }
  return {
    ok: true,
    mediaId: fileId,
    streamUrl: `${baseUrl}/api/sources/gdrive/stream/${encodeURIComponent(fileId)}`,
    title: `Google Drive (${fileId.slice(0, 8)}...)`,
  };
}

export async function resolveTelegramSource(
  input: string,
  baseUrl: string,
  botToken?: string
): Promise<ResolvedSourceResult> {
  const parsed = parseTelegramInput(input);

  if (parsed.kind === 'direct_url') {
    if (!isValidDirectMediaUrl(parsed.value)) {
      return { ok: false, mediaId: '', error: 'Invalid Telegram media URL.' };
    }
    return {
      ok: true,
      mediaId: parsed.value,
      streamUrl: parsed.value,
      title: 'Telegram Direct Stream',
    };
  }

  if (parsed.kind === 'bot_file_id') {
    if (!botToken) {
      return {
        ok: false,
        mediaId: parsed.value,
        fallbackMode: 'url',
        error:
          'TELEGRAM_BOT_TOKEN is not configured on the server to fetch Bot API file_id media. Paste a direct media URL or switch to the Online URL source.',
      };
    }

    try {
      const res = await fetch(
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(parsed.value)}`
      );
      const data = (await res.json()) as {
        ok: boolean;
        description?: string;
        result?: { file_path?: string; file_size?: number };
      };
      if (!data.ok || !data.result?.file_path) {
        return {
          ok: false,
          mediaId: parsed.value,
          fallbackMode: 'url',
          error: data.description || 'Telegram Bot API could not locate that file_id.',
        };
      }
      return {
        ok: true,
        mediaId: parsed.value,
        streamUrl: `${baseUrl}/api/sources/telegram/stream/${encodeURIComponent(parsed.value)}`,
        title: data.result.file_path.split('/').pop() || 'Telegram Bot Video',
      };
    } catch (err) {
      return {
        ok: false,
        mediaId: parsed.value,
        fallbackMode: 'url',
        error: `Failed to query Telegram Bot API: ${(err as Error).message}`,
      };
    }
  }

  if (parsed.kind === 'tme_post') {
    // Try resolving public embed page video URL for public channels when possible
    if (parsed.channel && parsed.messageId) {
      try {
        const embedUrl = `https://t.me/${encodeURIComponent(parsed.channel)}/${encodeURIComponent(parsed.messageId)}?embed=1&single=1`;
        const resp = await fetch(embedUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 Syncflix/1.0' },
        });
        if (resp.ok) {
          const html = await resp.text();
          const videoMatch = html.match(/<video[^>]+src="([^"]+)"/i) || html.match(/source[^>]+src="([^"]+)"/i);
          if (videoMatch?.[1]) {
            const mediaUrl = videoMatch[1].replace(/&amp;/g, '&');
            return {
              ok: true,
              mediaId: parsed.value,
              streamUrl: mediaUrl,
              title: `Telegram @${parsed.channel} #${parsed.messageId}`,
            };
          }
        }
      } catch {
        // Fall through to graceful fallback message
      }
    }

    return {
      ok: false,
      mediaId: parsed.value,
      fallbackMode: 'url',
      error:
        'Could not extract a direct playable stream from that t.me link (channel may be private or require Telegram MTProto auth). You can switch to Online URL with a direct .mp4/.m3u8 stream link.',
    };
  }

  return {
    ok: false,
    mediaId: '',
    fallbackMode: 'url',
    error: 'Enter a valid Telegram post link (t.me/...), direct video URL, or Telegram Bot file_id.',
  };
}
