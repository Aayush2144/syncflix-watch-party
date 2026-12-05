import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  BeatEnvelope,
  ChatMessage,
  computeTargetTimeOnCommand,
  evaluateDrift,
  formatTimecode,
  MediaLoadPayload,
  PlaybackCommandPayload,
  PlaybackStatus,
  RoomMember,
  RoomPrivacy,
} from '@syncflix/shared';
import { CreateJoinRoomModal } from '../../src/components/CreateJoinRoomModal';
import { MusicSyncVisualizer } from '../../src/components/MusicSyncVisualizer';
import { SyncPlayer, SyncPlayerHandle } from '../../src/components/SyncPlayer';
import { VoiceChatBar } from '../../src/components/VoiceChatBar';
import { SyncRoomSnapshot, SyncWsClient } from '../../src/services/syncClient';
import { useAppStore } from '../../src/store/useAppStore';
import { theme } from '../../src/theme';

const REACTIONS = ['🔥', '😂', '😮', '❤️', '👏'];
const QUICK_MSGS = ['Wait up!', 'Best part!', 'Pause pls', 'Synced!'];
const SPEEDS = [0.75, 1, 1.25, 1.5];

export default function WatchLobbyScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const roomCode = String(code || '').trim();
  const router = useRouter();

  const {
    token,
    user,
    reducedMotion,
    localMatchMediaUri,
    setLocalMatchFile,
    recordRecentRoom,
  } = useAppStore();

  const playerRef = useRef<SyncPlayerHandle | null>(null);
  const clientRef = useRef<SyncWsClient | null>(null);
  const lastPosSentRef = useRef<number>(0);
  const lastSeqRef = useRef<number>(0);

  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'disconnected'>('connecting');
  const [rttMs, setRttMs] = useState(0);
  const [driftMs, setDriftMs] = useState<number | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [roomName, setRoomName] = useState(`Room ${roomCode}`);
  const [privacy, setPrivacy] = useState<RoomPrivacy>('public');
  const [hostUserId, setHostUserId] = useState('');
  const [hostLocked, setHostLocked] = useState(true);
  const [musicSyncEnabled, setMusicSyncEnabled] = useState(false);
  const [tempoLock, setTempoLock] = useState(false);
  const [media, setMedia] = useState<MediaLoadPayload | null>(null);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('paused');
  const [speed, setSpeed] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const [members, setMembers] = useState<RoomMember[]>([]);
  const [blocked, setBlocked] = useState<Array<{ userId: string; displayName: string; username: string }>>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [latestBeat, setLatestBeat] = useState<BeatEnvelope | null>(null);
  const [incomingVoiceSignal, setIncomingVoiceSignal] = useState<{ from: string; signal: unknown } | null>(null);

  const [activeTab, setActiveTab] = useState<'chat' | 'participants'>('chat');
  const [participantSubTab, setParticipantSubTab] = useState<'in_room' | 'blocked'>('in_room');
  const [chatInput, setChatInput] = useState('');
  const [changeMovieVisible, setChangeMovieVisible] = useState(false);

  const isHost = Boolean(user && hostUserId === user.id);
  const canControl = isHost || !hostLocked;
  const localMatchEntry = localMatchMediaUri[roomCode];

  const applyInitialState = (snap: SyncRoomSnapshot) => {
    setRoomName(snap.name);
    setPrivacy(snap.privacy);
    setHostUserId(snap.hostUserId);
    setHostLocked(snap.hostLocked);
    setMusicSyncEnabled(snap.musicSyncEnabled);
    setMedia(snap.media);
    setPlaybackStatus(snap.status);
    setSpeed(snap.speed);
    setMembers(snap.members);
    setBlocked(snap.blocked);
    setChat(snap.chat);
    void recordRecentRoom(snap.code, snap.name);

    const client = clientRef.current;
    const targetTime = computeTargetTimeOnCommand({
      cmdTime: snap.currentTime,
      cmdServerAt: snap.serverAt,
      clientNowMs: Date.now(),
      clockOffsetMs: client?.clockOffsetMs ?? 0,
      rttMs: client?.rttMs ?? 0,
      speed: snap.speed,
      op: snap.status === 'playing' ? 'play' : 'pause',
    });

    setCurrentTime(targetTime);
    setTimeout(() => {
      playerRef.current?.applyRemoteSpeed(snap.speed);
      if (snap.status === 'playing') {
        playerRef.current?.applyRemotePlay(targetTime);
      } else {
        playerRef.current?.applyRemotePause(targetTime);
      }
    }, 350);
  };

  useEffect(() => {
    if (!roomCode || !token || !user) return;

    const client = new SyncWsClient(roomCode, user.id, token, {
      onStatus: setConnStatus,
      onState: applyInitialState,
      onCommand: ({ seq, serverAt, payload }) => {
        if (seq <= lastSeqRef.current) return;
        lastSeqRef.current = seq;
        setRoomError(null);

        const targetTime = computeTargetTimeOnCommand({
          cmdTime: payload.time ?? 0,
          cmdServerAt: serverAt,
          clientNowMs: Date.now(),
          clockOffsetMs: client.clockOffsetMs,
          rttMs: client.rttMs,
          speed: payload.speed ?? 1,
          op: payload.op,
        });

        switch (payload.op) {
          case 'play':
            setPlaybackStatus('playing');
            playerRef.current?.applyRemotePlay(targetTime);
            break;
          case 'pause':
            setPlaybackStatus('paused');
            playerRef.current?.applyRemotePause(targetTime);
            break;
          case 'seek':
            playerRef.current?.applyRemoteSeek(targetTime);
            setCurrentTime(targetTime);
            break;
          case 'speedChange':
            setSpeed(payload.speed ?? 1);
            playerRef.current?.applyRemoteSpeed(payload.speed ?? 1);
            break;
          case 'load':
            if (payload.media) {
              setMedia(payload.media);
              setPlaybackStatus('paused');
              setCurrentTime(0);
            }
            break;
          default:
            break;
        }
      },
      onCorrect: ({ time, by, hard }) => {
        setDriftMs(Math.round(by * 1000));
        const p = playerRef.current;
        if (!p) return;
        if (hard) {
          p.applyRemoteSeek(time);
        } else {
          const ev = evaluateDrift(p.getCurrentTime(), time, speed);
          if (ev.action === 'nudge') {
            p.applyRemoteSpeed(ev.recommendedRate);
            setTimeout(() => {
              p.applyRemoteSpeed(speed);
            }, 1400);
          } else if (ev.action === 'seek') {
            p.applyRemoteSeek(time);
          }
        }
      },
      onChat: (msg) => {
        setChat((prev) => [...prev.slice(-99), msg]);
      },
      onMembers: (data) => {
        setHostUserId(data.hostUserId);
        setHostLocked(data.hostLocked);
        setMusicSyncEnabled(data.musicSyncEnabled);
        setMembers(data.members);
        setBlocked(data.blocked);
      },
      onBeat: (beat) => {
        setLatestBeat(beat);
        if (tempoLock && beat.onset && playbackStatus === 'playing') {
          playerRef.current?.applyRemoteSpeed(1.01);
          setTimeout(() => playerRef.current?.applyRemoteSpeed(speed), 120);
        }
      },
      onVoiceSignal: (data) => {
        setIncomingVoiceSignal({ from: data.from, signal: data.signal });
      },
      onKicked: (reason) => {
        Alert.alert('Removed from room', reason);
        router.replace('/');
      },
      onError: (msg) => {
        setRoomError(msg);
      },
      onLatencyUpdate: (rtt) => {
        setRttMs(rtt);
      },
    });

    clientRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [roomCode, token, user?.id]);

  const sendCommand = (payload: Omit<PlaybackCommandPayload, 'at'>) => {
    if (!user || !clientRef.current) return;
    if (!canControl) {
      setRoomError('Host lock is enabled — only the host can control playback.');
      return;
    }
    clientRef.current.send({
      t: 'cmd',
      from: user.id,
      payload: { ...payload, at: Date.now() },
    });
  };

  const handleTimeUpdate = (t: number, dur: number) => {
    setCurrentTime(t);
    if (dur > 0) setDuration(dur);

    const now = Date.now();
    if (user && clientRef.current && now - lastPosSentRef.current >= 500) {
      lastPosSentRef.current = now;
      clientRef.current.send({
        t: 'pos',
        from: user.id,
        currentTime: t,
        status: playbackStatus,
        at: now,
      });
    }
  };

  const handlePickLocalMatch = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['video/*', 'audio/*'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    setLocalMatchFile(roomCode, res.assets[0].uri, res.assets[0].name || 'local.mp4');
  };

  const handleShareInvite = async () => {
    const inviteText = `Join my Syncflix Watch Party "${roomName}"! Room code: ${roomCode}`;
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(inviteText).catch(() => {});
      setRoomError(`Copied invite for room ${roomCode} to clipboard!`);
      setTimeout(() => setRoomError(null), 2500);
      return;
    }
    await Share.share({ message: inviteText });
  };

  const handleSendChat = (text: string, kind: 'text' | 'reaction' | 'quick' = 'text', emoji?: string) => {
    if (!user || !clientRef.current) return;
    if (!text.trim() && !emoji) return;
    clientRef.current.send({
      t: 'chat',
      from: user.id,
      text: text.trim(),
      kind,
      emoji,
    });
    if (kind === 'text') setChatInput('');
  };

  const progressPct = useMemo(() => {
    if (!duration || duration <= 0) return 0;
    return Math.min(100, Math.max(0, (currentTime / duration) * 100));
  }, [currentTime, duration]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Top Bar (§3.3) */}
        <View style={styles.topBar}>
          <Pressable onPress={() => router.replace('/')} style={styles.leaveBtn}>
            <Ionicons name="arrow-back" size={18} color="#FFF" />
            <Text style={styles.leaveText}>Leave</Text>
          </Pressable>

          <View style={styles.roomHeading}>
            <Text style={styles.roomTitle} numberOfLines={1}>
              {roomName}
            </Text>
            <View style={styles.codeBadge}>
              <Text style={styles.codeBadgeText}>CODE {roomCode}</Text>
            </View>
          </View>

          <View style={styles.topActions}>
            <Pressable onPress={handleShareInvite} style={styles.iconActionBtn} accessibilityLabel="Share room">
              <Ionicons name="share-social-outline" size={18} color="#FFF" />
            </Pressable>
            {canControl && (
              <Pressable onPress={() => setChangeMovieVisible(true)} style={styles.changeMovieBtn}>
                <Ionicons name="film-outline" size={15} color="#FFF" />
                <Text style={styles.changeMovieText}>Change movie</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Sync Status Strip */}
        <View style={styles.statusStrip}>
          <View style={styles.statusLeft}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    connStatus === 'connected' ? theme.colors.success : theme.colors.warning,
                },
              ]}
            />
            <Text style={styles.statusText}>
              {connStatus === 'connected' ? 'Synced' : connStatus.toUpperCase()} • {rttMs}ms RTT
              {driftMs !== null ? ` • Drift ${driftMs > 0 ? '+' : ''}${driftMs}ms` : ''}
            </Text>
          </View>
          <View style={styles.statusRight}>
            <Text style={styles.roleText}>
              {isHost ? 'HOST' : hostLocked ? 'VIEWER (LOCKED)' : 'CO-CONTROLLER'}
            </Text>
          </View>
        </View>

        {roomError && (
          <View style={styles.alertBox}>
            <Text style={styles.alertText}>{roomError}</Text>
          </View>
        )}

        {/* Local-match tip & file selector (§3.2) */}
        {media?.type === 'local' && media.localMode === 'match' && (
          <View style={styles.localTipBar}>
            <View style={{ flex: 1 }}>
              <Text style={styles.localTipText}>
                Everyone should play the same video file ({media.title}) for best sync.
              </Text>
              {localMatchEntry && (
                <Text style={styles.localPickedText}>Selected: {localMatchEntry.name}</Text>
              )}
            </View>
            <Pressable onPress={handlePickLocalMatch} style={styles.pickMatchBtn}>
              <Text style={styles.pickMatchBtnText}>
                {localMatchEntry ? 'Switch file' : 'Pick file'}
              </Text>
            </Pressable>
          </View>
        )}

        {/* Video Player */}
        <SyncPlayer
          ref={playerRef}
          media={media}
          localMatchUri={localMatchEntry?.uri}
          canControl={canControl}
          musicSyncEnabled={musicSyncEnabled}
          userId={user?.id || 'guest'}
          onReady={(dur) => {
            if (dur > 0) setDuration(dur);
          }}
          onTimeUpdate={handleTimeUpdate}
          onUserPlay={(t) => {
            setPlaybackStatus('playing');
            sendCommand({ op: 'play', time: t });
          }}
          onUserPause={(t) => {
            setPlaybackStatus('paused');
            sendCommand({ op: 'pause', time: t });
          }}
          onUserSeek={(t) => {
            sendCommand({ op: 'seek', time: t });
          }}
          onError={(err) => setRoomError(err)}
          onLocalBeat={(beat) => {
            setLatestBeat(beat);
            if (isHost && clientRef.current) {
              clientRef.current.send({ t: 'beat', ...beat });
            }
          }}
        />

        {/* Synchronized Transport Controls */}
        <View style={styles.controlsCard}>
          <View style={styles.progressWrap}>
            <Text style={styles.timeText}>{formatTimecode(currentTime)}</Text>
            <Pressable
              style={styles.progressTrack}
              onPress={(e) => {
                if (!canControl || duration <= 0) return;
                const locX = (e.nativeEvent as { locationX?: number }).locationX ?? 0;
                // Fallback seek +15s when layout width unavailable
                const target = locX > 0 ? Math.min(duration, (locX / 280) * duration) : Math.min(duration, currentTime + 15);
                playerRef.current?.applyRemoteSeek(target);
                sendCommand({ op: 'seek', time: target });
              }}
            >
              <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
            </Pressable>
            <Text style={styles.timeText}>{formatTimecode(duration)}</Text>
          </View>

          <View style={styles.transportRow}>
            <Pressable
              disabled={!canControl}
              onPress={() => {
                const target = Math.max(0, currentTime - 10);
                playerRef.current?.applyRemoteSeek(target);
                sendCommand({ op: 'seek', time: target });
              }}
              style={[styles.ctrlBtn, !canControl && styles.ctrlDisabled]}
            >
              <Ionicons name="play-back" size={18} color="#FFF" />
              <Text style={styles.ctrlLabel}>10s</Text>
            </Pressable>

            <Pressable
              disabled={!canControl}
              onPress={() => {
                if (playbackStatus === 'playing') {
                  setPlaybackStatus('paused');
                  playerRef.current?.applyRemotePause(currentTime);
                  sendCommand({ op: 'pause', time: currentTime });
                } else {
                  setPlaybackStatus('playing');
                  playerRef.current?.applyRemotePlay(currentTime);
                  sendCommand({ op: 'play', time: currentTime });
                }
              }}
              style={[styles.playMainBtn, !canControl && styles.ctrlDisabled]}
            >
              <Ionicons
                name={playbackStatus === 'playing' ? 'pause' : 'play'}
                size={22}
                color="#FFF"
              />
            </Pressable>

            <Pressable
              disabled={!canControl}
              onPress={() => {
                const target = duration > 0 ? Math.min(duration, currentTime + 10) : currentTime + 10;
                playerRef.current?.applyRemoteSeek(target);
                sendCommand({ op: 'seek', time: target });
              }}
              style={[styles.ctrlBtn, !canControl && styles.ctrlDisabled]}
            >
              <Text style={styles.ctrlLabel}>10s</Text>
              <Ionicons name="play-forward" size={18} color="#FFF" />
            </Pressable>

            <View style={styles.speedRow}>
              {SPEEDS.map((s) => (
                <Pressable
                  key={s}
                  disabled={!canControl}
                  onPress={() => {
                    setSpeed(s);
                    playerRef.current?.applyRemoteSpeed(s);
                    sendCommand({ op: 'speedChange', speed: s });
                  }}
                  style={[styles.speedChip, speed === s && styles.speedChipActive]}
                >
                  <Text style={[styles.speedText, speed === s && { color: '#FFF' }]}>{s}x</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Host Controls: Lock & Music-Sync toggles */}
          <View style={styles.togglesRow}>
            {isHost && (
              <View style={styles.toggleItem}>
                <Text style={styles.toggleLabel}>Only you can control playback</Text>
                <Switch
                  value={hostLocked}
                  onValueChange={(val) => {
                    setHostLocked(val);
                    clientRef.current?.send({ t: 'hostLock', from: user!.id, locked: val });
                  }}
                  trackColor={{ false: '#2A2A35', true: theme.colors.accent }}
                  thumbColor="#FFF"
                />
              </View>
            )}

            <View style={styles.toggleItem}>
              <Text style={styles.toggleLabel}>Music-sync visualizer</Text>
              <Switch
                value={musicSyncEnabled}
                disabled={!canControl}
                onValueChange={(val) => {
                  setMusicSyncEnabled(val);
                  clientRef.current?.send({ t: 'musicSync', from: user!.id, enabled: val });
                }}
                trackColor={{ false: '#2A2A35', true: theme.colors.accent }}
                thumbColor="#FFF"
              />
            </View>
          </View>
        </View>

        {/* Music-Sync Visualizer (§3.5, §8) */}
        <MusicSyncVisualizer
          enabled={musicSyncEnabled}
          beat={latestBeat}
          reducedMotion={reducedMotion}
          tempoLock={tempoLock}
          onToggleTempoLock={setTempoLock}
        />

        {/* Voice Chat (Private rooms or always accessible) */}
        {(privacy === 'private' || members.length > 0) && user && (
          <VoiceChatBar
            userId={user.id}
            members={members}
            incomingSignal={incomingVoiceSignal}
            onSendSignal={(to, signal) =>
              clientRef.current?.send({ t: 'voiceSignal', from: user.id, to, signal })
            }
            onVoiceStateChange={(muted) =>
              clientRef.current?.send({ t: 'voiceState', from: user.id, muted })
            }
          />
        )}

        {/* Room Chat / Participants Tabs (§3.3) */}
        <View style={styles.socialTabs}>
          <Pressable
            onPress={() => setActiveTab('chat')}
            style={[styles.socialTab, activeTab === 'chat' && styles.socialTabActive]}
          >
            <Text style={[styles.socialTabText, activeTab === 'chat' && styles.socialTabTextActive]}>
              Room chat ({chat.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveTab('participants')}
            style={[styles.socialTab, activeTab === 'participants' && styles.socialTabActive]}
          >
            <Text
              style={[
                styles.socialTabText,
                activeTab === 'participants' && styles.socialTabTextActive,
              ]}
            >
              Participants ({members.length})
            </Text>
          </Pressable>
        </View>

        {activeTab === 'chat' ? (
          <View style={styles.chatPanel}>
            {/* Quick reactions & messages */}
            <View style={styles.reactionsRow}>
              {REACTIONS.map((emoji) => (
                <Pressable
                  key={emoji}
                  onPress={() => handleSendChat(emoji, 'reaction', emoji)}
                  style={styles.reactionPill}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              <View style={styles.quickRow}>
                {QUICK_MSGS.map((qm) => (
                  <Pressable
                    key={qm}
                    onPress={() => handleSendChat(qm, 'quick')}
                    style={styles.quickPill}
                  >
                    <Text style={styles.quickText}>{qm}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <View style={styles.chatList}>
              {chat.length === 0 ? (
                <Text style={styles.emptyChat}>Say hello to your watch party!</Text>
              ) : (
                chat.map((m) => (
                  <View
                    key={m.id}
                    style={[
                      styles.chatBubble,
                      m.kind === 'system' && styles.chatSystem,
                      m.from === user?.id && styles.chatMine,
                    ]}
                  >
                    {m.kind !== 'system' && (
                      <Text style={styles.chatAuthor}>{m.displayName}</Text>
                    )}
                    <Text style={styles.chatText}>{m.text}</Text>
                  </View>
                ))
              )}
            </View>

            <View style={styles.chatComposer}>
              <TextInput
                value={chatInput}
                onChangeText={setChatInput}
                onSubmitEditing={() => handleSendChat(chatInput, 'text')}
                placeholder="Message room..."
                placeholderTextColor={theme.colors.textMuted}
                style={styles.chatInput}
              />
              <Pressable onPress={() => handleSendChat(chatInput, 'text')} style={styles.sendBtn}>
                <Ionicons name="send" size={18} color="#FFF" />
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.participantsPanel}>
            {/* In room / Blocked sub-tabs (§3.3) */}
            <View style={styles.subTabsRow}>
              <Pressable
                onPress={() => setParticipantSubTab('in_room')}
                style={[styles.subTab, participantSubTab === 'in_room' && styles.subTabActive]}
              >
                <Text style={styles.subTabText}>In room ({members.length})</Text>
              </Pressable>
              <Pressable
                onPress={() => setParticipantSubTab('blocked')}
                style={[styles.subTab, participantSubTab === 'blocked' && styles.subTabActive]}
              >
                <Text style={styles.subTabText}>Blocked ({blocked.length})</Text>
              </Pressable>
            </View>

            {participantSubTab === 'in_room' ? (
              members.map((m) => (
                <View key={m.userId} style={styles.memberRow}>
                  <View style={styles.memberAvatar}>
                    <Text style={styles.memberInitial}>{m.displayName.slice(0, 1).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.memberName}>{m.displayName}</Text>
                      {m.role === 'host' && (
                        <View style={styles.hostBadge}>
                          <Text style={styles.hostBadgeText}>Host</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.memberMeta}>
                      @{m.username}
                      {m.driftMs !== undefined ? ` • Drift ${m.driftMs}ms` : ''}
                    </Text>
                  </View>

                  {isHost && m.userId !== user?.id && (
                    <View style={styles.modActions}>
                      <Pressable
                        onPress={() =>
                          clientRef.current?.send({
                            t: 'moderate',
                            from: user!.id,
                            targetUserId: m.userId,
                            action: 'promote',
                          })
                        }
                        style={styles.modBtn}
                      >
                        <Text style={styles.modBtnText}>Make Host</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          clientRef.current?.send({
                            t: 'moderate',
                            from: user!.id,
                            targetUserId: m.userId,
                            action: 'block',
                          })
                        }
                        style={[styles.modBtn, { backgroundColor: 'rgba(239,68,68,0.2)' }]}
                      >
                        <Text style={[styles.modBtnText, { color: '#FCA5A5' }]}>Block</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ))
            ) : blocked.length === 0 ? (
              <Text style={styles.emptyChat}>No blocked participants.</Text>
            ) : (
              blocked.map((b) => (
                <View key={b.userId} style={styles.memberRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.memberName}>{b.displayName}</Text>
                    <Text style={styles.memberMeta}>@{b.username}</Text>
                  </View>
                  {isHost && (
                    <Pressable
                      onPress={() =>
                        clientRef.current?.send({
                          t: 'moderate',
                          from: user!.id,
                          targetUserId: b.userId,
                          action: 'unblock',
                        })
                      }
                      style={styles.modBtn}
                    >
                      <Text style={styles.modBtnText}>Unblock</Text>
                    </Pressable>
                  )}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      <CreateJoinRoomModal
        visible={changeMovieVisible}
        roomCodeForChangeMovie={roomCode}
        initialSource={media?.type || 'local'}
        onClose={() => setChangeMovieVisible(false)}
        onEnterRoom={() => {}}
        onMediaChanged={(nextMedia) => {
          setMedia(nextMedia);
          sendCommand({ op: 'load', time: 0, media: nextMedia });
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { padding: 14, maxWidth: 960, width: '100%', alignSelf: 'center', paddingBottom: 32 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  leaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1B1B24',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  leaveText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  roomHeading: { flex: 1, alignItems: 'center' },
  roomTitle: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  codeBadge: {
    marginTop: 2,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  codeBadgeText: { color: theme.colors.accentBright, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1B1B24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeMovieBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
  },
  changeMovieText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: theme.colors.textSecondary, fontSize: 11, fontWeight: '600' },
  statusRight: {},
  roleText: { color: theme.colors.accentBright, fontSize: 11, fontWeight: '800' },
  alertBox: {
    backgroundColor: 'rgba(206, 17, 38, 0.2)',
    borderWidth: 1,
    borderColor: theme.colors.accent,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  alertText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
  localTipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#161621',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 10,
    marginBottom: 10,
  },
  localTipText: { color: theme.colors.textSecondary, fontSize: 12 },
  localPickedText: { color: '#4ADE80', fontSize: 11, fontWeight: '700', marginTop: 2 },
  pickMatchBtn: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  pickMatchBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  controlsCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    marginTop: 10,
    gap: 12,
  },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timeText: { color: theme.colors.textSecondary, fontSize: 11, fontWeight: '700', minWidth: 38 },
  progressTrack: {
    flex: 1,
    height: 8,
    backgroundColor: '#252532',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: theme.colors.accentBright },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  ctrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#22222E',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
  },
  ctrlLabel: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  playMainBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlDisabled: { opacity: 0.4 },
  speedRow: { flexDirection: 'row', gap: 4 },
  speedChip: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#1E1E28',
  },
  speedChipActive: { backgroundColor: theme.colors.accent },
  speedText: { color: theme.colors.textSecondary, fontSize: 11, fontWeight: '700' },
  togglesRow: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 10,
    gap: 8,
  },
  toggleItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toggleLabel: { color: theme.colors.textSecondary, fontSize: 13, fontWeight: '600' },
  socialTabs: {
    flexDirection: 'row',
    backgroundColor: '#12121A',
    borderRadius: 14,
    padding: 4,
    marginTop: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  socialTab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  socialTabActive: { backgroundColor: theme.colors.accent },
  socialTabText: { color: theme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  socialTabTextActive: { color: '#FFF' },
  chatPanel: {
    backgroundColor: theme.colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    marginTop: 10,
  },
  reactionsRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  reactionPill: {
    backgroundColor: '#20202C',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  reactionEmoji: { fontSize: 16 },
  quickRow: { flexDirection: 'row', gap: 8 },
  quickPill: {
    backgroundColor: 'rgba(206, 17, 38, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(206, 17, 38, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  quickText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  chatList: { minHeight: 140, maxHeight: 260, gap: 8, marginVertical: 8 },
  emptyChat: { color: theme.colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 20 },
  chatBubble: {
    backgroundColor: '#1D1D28',
    borderRadius: 12,
    padding: 10,
    alignSelf: 'flex-start',
    maxWidth: '88%',
  },
  chatMine: { alignSelf: 'flex-end', backgroundColor: '#2B141B' },
  chatSystem: { alignSelf: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  chatAuthor: { color: theme.colors.accentBright, fontSize: 11, fontWeight: '800', marginBottom: 2 },
  chatText: { color: '#FFF', fontSize: 13 },
  chatComposer: { flexDirection: 'row', gap: 8, marginTop: 6 },
  chatInput: {
    flex: 1,
    backgroundColor: '#0E0E14',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#FFF',
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  participantsPanel: {
    backgroundColor: theme.colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    marginTop: 10,
    gap: 10,
  },
  subTabsRow: { flexDirection: 'row', gap: 8 },
  subTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#1E1E29',
  },
  subTabActive: { backgroundColor: theme.colors.accentSoft, borderWidth: 1, borderColor: theme.colors.accent },
  subTabText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#111118',
    padding: 10,
    borderRadius: 14,
  },
  memberAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberInitial: { color: '#FFF', fontWeight: '800' },
  memberName: { color: '#FFF', fontSize: 14, fontWeight: '700' },
  memberMeta: { color: theme.colors.textSecondary, fontSize: 11 },
  hostBadge: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  hostBadgeText: { color: '#FFF', fontSize: 10, fontWeight: '800' },
  modActions: { flexDirection: 'row', gap: 6 },
  modBtn: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  modBtnText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
});
