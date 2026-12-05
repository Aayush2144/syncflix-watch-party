import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

interface NativeWebViewHandle {
  injectJavaScript: (script: string) => void;
}
const TypedWebView = WebView as unknown as React.ComponentType<{
  ref?: React.Ref<NativeWebViewHandle | null>;
  source: { html: string };
  allowsInlineMediaPlayback?: boolean;
  mediaPlaybackRequiresUserAction?: boolean;
  style?: object;
  onMessage?: (event: WebViewMessageEvent) => void;
}>;
import { BeatEnvelope, MediaLoadPayload } from '@syncflix/shared';
import { getApiBaseUrl } from '../config';
import { theme } from '../theme';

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

export const SyncPlayer = React.forwardRef<SyncPlayerHandle, SyncPlayerProps>(
  function SyncPlayer(
    {
      media,
      localMatchUri,
      canControl,
      onReady,
      onTimeUpdate,
      onUserPlay,
      onUserPause,
      onError,
    },
    ref
  ) {
    const webViewRef = useRef<NativeWebViewHandle | null>(null);
    const ytTimeRef = useRef(0);
    const ytDurRef = useRef(0);
    const suppressUntilRef = useRef(0);
    const [errorText, setErrorText] = useState<string | null>(null);

    const resolvedSrc =
      media?.type === 'local' && media.localMode === 'match'
        ? localMatchUri || ''
        : media?.type === 'gdrive' && media.mediaId
        ? `${getApiBaseUrl()}/api/sources/gdrive/stream/${encodeURIComponent(media.mediaId)}`
        : media?.mediaUrl || '';

    const nativeVideoSrc = media && media.type !== 'youtube' ? resolvedSrc : '';
    const videoPlayer = useVideoPlayer(nativeVideoSrc || null, (player) => {
      player.loop = false;
      player.timeUpdateEventInterval = 0.25;
    });

    const markRemote = () => {
      suppressUntilRef.current = Date.now() + 550;
    };

    useImperativeHandle(ref, () => ({
      applyRemotePlay: (time: number) => {
        markRemote();
        if (media?.type === 'youtube') {
          webViewRef.current?.injectJavaScript(
            `window.__syncSeek && window.__syncSeek(${time}); window.__syncPlay && window.__syncPlay(); true;`
          );
          return;
        }
        if (Math.abs((videoPlayer.currentTime || 0) - time) > 0.35) {
          videoPlayer.currentTime = time;
        }
        videoPlayer.play();
      },
      applyRemotePause: (time: number) => {
        markRemote();
        if (media?.type === 'youtube') {
          webViewRef.current?.injectJavaScript(
            `window.__syncPause && window.__syncPause(); window.__syncSeek && window.__syncSeek(${time}); true;`
          );
          return;
        }
        videoPlayer.pause();
        videoPlayer.currentTime = time;
      },
      applyRemoteSeek: (time: number) => {
        markRemote();
        if (media?.type === 'youtube') {
          webViewRef.current?.injectJavaScript(`window.__syncSeek && window.__syncSeek(${time}); true;`);
          return;
        }
        videoPlayer.currentTime = time;
      },
      applyRemoteSpeed: (speed: number) => {
        markRemote();
        if (media?.type === 'youtube') {
          webViewRef.current?.injectJavaScript(`window.__syncSpeed && window.__syncSpeed(${speed}); true;`);
          return;
        }
        videoPlayer.playbackRate = speed;
      },
      getCurrentTime: () =>
        media?.type === 'youtube' ? ytTimeRef.current : videoPlayer.currentTime || 0,
      getDuration: () =>
        media?.type === 'youtube' ? ytDurRef.current : videoPlayer.duration || 0,
    }));

    useEffect(() => {
      setErrorText(null);
      if (!media || media.type === 'youtube') return;

      const subTime = videoPlayer.addListener('timeUpdate', (payload) => {
        onTimeUpdate?.(payload.currentTime, videoPlayer.duration || 0);
      });
      const subPlaying = videoPlayer.addListener('playingChange', (payload) => {
        if (Date.now() < suppressUntilRef.current) return;
        if (payload.isPlaying) {
          onUserPlay?.(videoPlayer.currentTime || 0);
        } else {
          onUserPause?.(videoPlayer.currentTime || 0);
        }
      });
      const subStatus = videoPlayer.addListener('statusChange', (payload) => {
        if (payload.status === 'readyToPlay') {
          onReady?.(videoPlayer.duration || 0);
        } else if (payload.status === 'error') {
          const msg = payload.error?.message || 'Native player failed to load media.';
          setErrorText(msg);
          onError?.(msg);
        }
      });

      return () => {
        subTime.remove();
        subPlaying.remove();
        subStatus.remove();
      };
    }, [videoPlayer, media?.mediaId]);

    if (!media) {
      return (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No movie loaded yet</Text>
          <Text style={styles.emptySub}>Tap "Change movie" to pick a source.</Text>
        </View>
      );
    }

    if (media.type === 'youtube') {
      const html = `
        <!DOCTYPE html>
        <html>
          <body style="margin:0;background:#000;overflow:hidden;">
            <div id="player" style="width:100vw;height:100vh;"></div>
            <script src="https://www.youtube.com/iframe_api"></script>
            <script>
              var p;
              function onYouTubeIframeAPIReady() {
                p = new YT.Player('player', {
                  videoId: '${media.mediaId}',
                  playerVars: { playsinline: 1, rel: 0, controls: ${canControl ? 1 : 0} },
                  events: {
                    onReady: function() {
                      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready', duration: p.getDuration() || 0 }));
                      setInterval(function() {
                        if (p && p.getCurrentTime) {
                          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'time', time: p.getCurrentTime(), duration: p.getDuration() || 0 }));
                        }
                      }, 250);
                    },
                    onStateChange: function(e) {
                      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'state', state: e.data, time: p.getCurrentTime() || 0 }));
                    }
                  }
                });
              }
              window.__syncPlay = function() { p && p.playVideo(); };
              window.__syncPause = function() { p && p.pauseVideo(); };
              window.__syncSeek = function(t) { p && p.seekTo(t, true); };
              window.__syncSpeed = function(s) { p && p.setPlaybackRate(s); };
            </script>
          </body>
        </html>
      `;

      return (
        <View style={styles.letterbox}>
          <TypedWebView
            ref={webViewRef}
            source={{ html }}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            style={{ flex: 1, backgroundColor: '#000' }}
            onMessage={(ev: WebViewMessageEvent) => {
              try {
                const d = JSON.parse(ev.nativeEvent.data) as {
                  type: string;
                  time?: number;
                  duration?: number;
                  state?: number;
                };
                if (d.type === 'ready') {
                  ytDurRef.current = d.duration || 0;
                  onReady?.(ytDurRef.current);
                } else if (d.type === 'time') {
                  ytTimeRef.current = d.time || 0;
                  ytDurRef.current = d.duration || 0;
                  onTimeUpdate?.(ytTimeRef.current, ytDurRef.current);
                } else if (d.type === 'state' && Date.now() >= suppressUntilRef.current) {
                  if (d.state === 1) onUserPlay?.(d.time || 0);
                  if (d.state === 2) onUserPause?.(d.time || 0);
                }
              } catch {}
            }}
          />
        </View>
      );
    }

    return (
      <View style={styles.letterbox}>
        <VideoView
          player={videoPlayer}
          style={{ width: '100%', height: '100%' }}
          nativeControls={canControl}
          contentFit="contain"
        />
        {errorText && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorText}</Text>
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
    backgroundColor: '#000000',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyBox: {
    width: '100%',
    aspectRatio: 16 / 9,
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
  },
  errorText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
