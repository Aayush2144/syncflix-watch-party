import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Hls from 'hls.js';
import {
  BeatEnvelope,
  isHlsUrl,
  MediaLoadPayload,
  MediaSourceAdapter,
} from '@syncflix/shared';
import { getApiBaseUrl } from '../config';
import { theme } from '../theme';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
}

export interface SyncPlayerHandle {
  applyRemotePlay: (time: number) => void;
  applyRemotePause: (time: number) => void;
  applyRemoteSeek: (time: number) => void;
  applyRemoteSpeed: (speed: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
}

export interface SyncPlayerProps {
  media: MediaLoadPayload | null;
  localMatchUri?: string;
  canControl: boolean;
  musicSyncEnabled: boolean;
  userId: string;
  onReady?: (duration: number) => void;
  onTimeUpdate?: (time: number, duration: number) => void;
  onUserPlay?: (time: number) => void;
  onUserPause?: (time: number) => void;
  onUserSeek?: (time: number) => void;
  onError?: (message: string) => void;
  onLocalBeat?: (beat: BeatEnvelope) => void;
}

let ytApiPromise: Promise<void> | null = null;
function ensureYouTubeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

export const SyncPlayer = React.forwardRef<SyncPlayerHandle, SyncPlayerProps>(
  function SyncPlayer(
    {
      media,
      localMatchUri,
      canControl,
      musicSyncEnabled,
      userId,
      onReady,
      onTimeUpdate,
      onUserPlay,
      onUserPause,
      onUserSeek,
      onError,
      onLocalBeat,
    },
    ref
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const ytHostRef = useRef<HTMLDivElement | null>(null);
    const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
    const hlsRef = useRef<Hls | null>(null);
    const adapterRef = useRef<MediaSourceAdapter | null>(null);
    const suppressRemoteEchoUntil = useRef<number>(0);
    const [playerError, setPlayerError] = useState<string | null>(null);
    const [autoplayMuted, setAutoplayMuted] = useState(false);

    const markRemoteApply = () => {
      suppressRemoteEchoUntil.current = Date.now() + 550;
    };

    const isSuppressed = () => Date.now() < suppressRemoteEchoUntil.current;

    const resolvedSrc =
      media?.type === 'local' && media.localMode === 'match'
        ? localMatchUri || ''
        : media?.type === 'gdrive' && media.mediaId
        ? `${getApiBaseUrl()}/api/sources/gdrive/stream/${encodeURIComponent(media.mediaId)}`
        : media?.mediaUrl || '';

    useImperativeHandle(ref, () => ({
      applyRemotePlay: (time: number) => {
        markRemoteApply();
        const adp = adapterRef.current;
        if (!adp) return;
        const cur = adp.getCurrentTime();
        if (Math.abs(cur - time) > 0.35) {
          adp.pauseToSeek(time);
        }
        adp.play();
      },
      applyRemotePause: (time: number) => {
        markRemoteApply();
        const adp = adapterRef.current;
        if (!adp) return;
        adp.pause();
        if (Math.abs(adp.getCurrentTime() - time) > 0.2) {
          adp.pauseToSeek(time);
        }
      },
      applyRemoteSeek: (time: number) => {
        markRemoteApply();
        adapterRef.current?.pauseToSeek(time);
      },
      applyRemoteSpeed: (speed: number) => {
        markRemoteApply();
        adapterRef.current?.setSpeed(speed);
      },
      getCurrentTime: () => adapterRef.current?.getCurrentTime() ?? 0,
      getDuration: () => adapterRef.current?.getDuration() ?? 0,
    }));

    // Mount HTML5 / HLS or YouTube MediaSourceAdapter
    useEffect(() => {
      setPlayerError(null);
      adapterRef.current?.onDestroy();
      adapterRef.current = null;

      if (!media) return;

      if (media.type === 'youtube') {
        let cancelled = false;
        let pollId: ReturnType<typeof setInterval> | null = null;
        let lastTime = 0;

        ensureYouTubeApi().then(() => {
          if (cancelled || !ytHostRef.current || !window.YT?.Player) return;
          ytHostRef.current.innerHTML = '';
          const div = document.createElement('div');
          div.style.width = '100%';
          div.style.height = '100%';
          ytHostRef.current.appendChild(div);

          const player = new window.YT.Player(div, {
            videoId: media.mediaId,
            playerVars: {
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              controls: canControl ? 1 : 0,
            },
            events: {
              onReady: () => {
                if (cancelled) return;
                onReady?.(player.getDuration() || 0);
              },
              onStateChange: (e) => {
                if (cancelled || isSuppressed()) return;
                const t = player.getCurrentTime() || 0;
                if (e.data === window.YT?.PlayerState.PLAYING) {
                  if (Math.abs(t - lastTime) > 1.5) {
                    onUserSeek?.(t);
                  }
                  onUserPlay?.(t);
                } else if (e.data === window.YT?.PlayerState.PAUSED) {
                  onUserPause?.(t);
                }
              },
              onError: (e) => {
                const msg = `YouTube playback error (code ${e.data}). Video may disallow embedding.`;
                setPlayerError(msg);
                onError?.(msg);
              },
            },
          });

          ytPlayerRef.current = player;

          const adapter: MediaSourceAdapter = {
            type: 'youtube',
            id: media.mediaId,
            meta: { title: media.title },
            load: ({ currentTime, speed }) => {
              if (currentTime) player.seekTo(currentTime, true);
              if (speed) player.setPlaybackRate(speed);
            },
            getCurrentTime: () => {
              try {
                return player.getCurrentTime() || 0;
              } catch {
                return 0;
              }
            },
            getDuration: () => {
              try {
                return player.getDuration() || 0;
              } catch {
                return 0;
              }
            },
            play: () => {
              try {
                player.playVideo();
              } catch {}
            },
            pause: () => {
              try {
                player.pauseVideo();
              } catch {}
            },
            pauseToSeek: (t: number) => {
              try {
                player.seekTo(t, true);
              } catch {}
            },
            setSpeed: (s: number) => {
              try {
                player.setPlaybackRate(s);
              } catch {}
            },
            onTimeupdate: () => () => {},
            onReady: () => () => {},
            onDestroy: () => {
              if (pollId) clearInterval(pollId);
              try {
                player.destroy();
              } catch {}
              ytPlayerRef.current = null;
            },
          };
          adapterRef.current = adapter;

          pollId = setInterval(() => {
            const cur = adapter.getCurrentTime();
            const dur = adapter.getDuration();
            lastTime = cur;
            onTimeUpdate?.(cur, dur);
          }, 250);
        });

        return () => {
          cancelled = true;
          if (pollId) clearInterval(pollId);
          adapterRef.current?.onDestroy();
          adapterRef.current = null;
        };
      }

      // HTML5 <video> path (Local, Online URL, Google Drive, Telegram)
      const videoEl = videoRef.current;
      if (!videoEl) return;

      if (!resolvedSrc) {
        if (media.type === 'local' && media.localMode === 'match') {
          setPlayerError('Select your local copy of the video file to watch in sync.');
        }
        return;
      }

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      if (isHlsUrl(resolvedSrc) && Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true });
        hls.loadSource(resolvedSrc);
        hls.attachMedia(videoEl);
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data.fatal) {
            const msg = `HLS stream error: ${data.details}`;
            setPlayerError(msg);
            onError?.(msg);
          }
        });
        hlsRef.current = hls;
      } else {
        videoEl.src = resolvedSrc;
      }

      const handleLoadedMetadata = () => {
        setPlayerError(null);
        onReady?.(videoEl.duration || 0);
      };
      const handleTimeUpdate = () => onTimeUpdate?.(videoEl.currentTime || 0, videoEl.duration || 0);
      const handlePlay = () => {
        if (!isSuppressed()) onUserPlay?.(videoEl.currentTime || 0);
      };
      const handlePause = () => {
        if (!isSuppressed()) onUserPause?.(videoEl.currentTime || 0);
      };
      const handleSeeked = () => {
        if (!isSuppressed()) onUserSeek?.(videoEl.currentTime || 0);
      };
      const handleError = () => {
        const code = videoEl.error?.code;
        const reason =
          code === 2
            ? 'Network error fetching stream.'
            : code === 3
            ? 'Media decode failed (codec unsupported by browser).'
            : code === 4
            ? 'Stream unreachable or Google Drive sharing is restricted.'
            : 'Unable to load video stream.';
        const msg = `${reason} Check URL/permissions or tap Retry.`;
        setPlayerError(msg);
        onError?.(msg);
      };

      videoEl.addEventListener('loadedmetadata', handleLoadedMetadata);
      videoEl.addEventListener('timeupdate', handleTimeUpdate);
      videoEl.addEventListener('play', handlePlay);
      videoEl.addEventListener('pause', handlePause);
      videoEl.addEventListener('seeked', handleSeeked);
      videoEl.addEventListener('error', handleError);

      const adapter: MediaSourceAdapter = {
        type: media.type,
        id: media.mediaId,
        meta: { title: media.title },
        load: ({ currentTime, speed }) => {
          if (currentTime !== undefined) videoEl.currentTime = currentTime;
          if (speed !== undefined) videoEl.playbackRate = speed;
        },
        getCurrentTime: () => videoEl.currentTime || 0,
        getDuration: () => (Number.isFinite(videoEl.duration) ? videoEl.duration : 0),
        play: () => {
          void videoEl.play().catch((err: unknown) => {
            if ((err as { name?: string })?.name === 'NotAllowedError') {
              videoEl.muted = true;
              setAutoplayMuted(true);
              void videoEl.play().catch(() => {});
            }
          });
        },
        pause: () => videoEl.pause(),
        pauseToSeek: (t: number) => {
          videoEl.currentTime = Math.max(0, t);
        },
        setSpeed: (s: number) => {
          videoEl.playbackRate = s;
        },
        onTimeupdate: () => () => {},
        onReady: () => () => {},
        onDestroy: () => {
          videoEl.removeEventListener('loadedmetadata', handleLoadedMetadata);
          videoEl.removeEventListener('timeupdate', handleTimeUpdate);
          videoEl.removeEventListener('play', handlePlay);
          videoEl.removeEventListener('pause', handlePause);
          videoEl.removeEventListener('seeked', handleSeeked);
          videoEl.removeEventListener('error', handleError);
          if (hlsRef.current) {
            hlsRef.current.destroy();
            hlsRef.current = null;
          }
          videoEl.removeAttribute('src');
          videoEl.load();
        },
      };
      adapterRef.current = adapter;

      return () => {
        adapter.onDestroy();
        adapterRef.current = null;
      };
    }, [media?.type, media?.mediaId, resolvedSrc, canControl]);

    // Web Audio API Music-Sync Onset & BPM analyzer (§8)
    useEffect(() => {
      if (!musicSyncEnabled || !media || media.type === 'youtube' || !videoRef.current) return;
      const videoEl = videoRef.current;
      let audioCtx: AudioContext | null = null;
      let rafId: number | null = null;
      let lastEmit = 0;
      const energyHistory: number[] = [];
      const onsetTimestamps: number[] = [];

      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaElementSource(videoEl);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        analyser.connect(audioCtx.destination);

        const freqData = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          rafId = requestAnimationFrame(tick);
          if (videoEl.paused) return;
          if (audioCtx && audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => {});
          }
          const now = performance.now();
          if (now - lastEmit < 50) return; // ~20fps
          lastEmit = now;

          analyser.getByteFrequencyData(freqData);
          const bands: number[] = [];
          const binStep = Math.max(1, Math.floor(freqData.length / 16));
          let sum = 0;
          for (let i = 0; i < 16; i++) {
            const val = freqData[i * binStep] / 255;
            bands.push(Number(val.toFixed(2)));
            sum += val;
          }
          const energy = sum / 16;
          energyHistory.push(energy);
          if (energyHistory.length > 24) energyHistory.shift();

          const avg =
            energyHistory.reduce((acc, v) => acc + v, 0) / Math.max(1, energyHistory.length);
          const onset = energy > Math.max(0.18, avg * 1.32);
          if (onset) {
            const ts = Date.now();
            const prev = onsetTimestamps[onsetTimestamps.length - 1] ?? 0;
            if (ts - prev > 240) {
              onsetTimestamps.push(ts);
              if (onsetTimestamps.length > 10) onsetTimestamps.shift();
            }
          }

          let bpm = 0;
          if (onsetTimestamps.length >= 3) {
            const intervals: number[] = [];
            for (let i = 1; i < onsetTimestamps.length; i++) {
              const dt = onsetTimestamps[i] - onsetTimestamps[i - 1];
              if (dt >= 250 && dt <= 1500) intervals.push(dt);
            }
            if (intervals.length > 0) {
              const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
              bpm = Math.round(60000 / avgMs);
            }
          }

          onLocalBeat?.({
            from: userId,
            bpm,
            energy: Number(energy.toFixed(2)),
            onset,
            bands,
            at: Date.now(),
          });
        };

        rafId = requestAnimationFrame(tick);
      } catch {
        // MediaElementSource may fail on cross-origin streams without CORS; room fallback still receives host beat envelopes
      }

      return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        void audioCtx?.close().catch(() => {});
      };
    }, [musicSyncEnabled, media?.mediaId, resolvedSrc]);

    if (!media) {
      return (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No movie loaded yet</Text>
          <Text style={styles.emptySub}>Use "Change movie" to load a video source.</Text>
        </View>
      );
    }

    return (
      <View style={styles.letterbox}>
        {media.type === 'youtube' ? (
          <div ref={ytHostRef} style={{ width: '100%', height: '100%' }} />
        ) : (
          <video
            ref={videoRef}
            controls={canControl}
            playsInline
            preload="metadata"
            crossOrigin={musicSyncEnabled && !resolvedSrc.startsWith('blob:') ? 'anonymous' : undefined}
            style={{
              width: '100%',
              height: '100%',
              backgroundColor: '#000',
              objectFit: 'contain',
            }}
          />
        )}

        {autoplayMuted && (
          <Pressable
            onPress={() => {
              if (videoRef.current) {
                videoRef.current.muted = false;
              }
              setAutoplayMuted(false);
            }}
            style={styles.unmutePill}
          >
            <Text style={styles.unmuteText}>Muted for autoplay • Tap to unmute</Text>
          </Pressable>
        )}

        {playerError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{playerError}</Text>
            {videoRef.current && (
              <Pressable
                onPress={() => {
                  setPlayerError(null);
                  videoRef.current?.load();
                }}
                style={styles.retryBtn}
              >
                <Text style={styles.retryBtnText}>Retry</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  letterbox: {
    width: '100%',
    aspectRatio: 16 / 9,
    maxHeight: 440,
    backgroundColor: '#000000',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    position: 'relative',
  },
  emptyBox: {
    width: '100%',
    aspectRatio: 16 / 9,
    maxHeight: 340,
    backgroundColor: '#09090D',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyTitle: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  emptySub: {
    color: theme.colors.textSecondary,
    fontSize: 13,
    marginTop: 6,
  },
  errorBanner: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    backgroundColor: 'rgba(206, 17, 38, 0.92)',
    padding: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  errorText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#0B0B0F',
    fontSize: 11,
    fontWeight: '800',
  },
  unmutePill: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: 'rgba(206, 17, 38, 0.92)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  unmuteText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
});
