import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  extractYouTubeId,
  isValidDirectMediaUrl,
  MediaLoadPayload,
  MediaSourceType,
  RoomPrivacy,
} from '@syncflix/shared';
import * as api from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { theme } from '../theme';

interface CreateJoinRoomModalProps {
  visible: boolean;
  initialMode?: 'create' | 'join';
  initialSource?: MediaSourceType;
  roomCodeForChangeMovie?: string;
  onClose: () => void;
  onEnterRoom: (code: string, roomName: string) => void;
  onMediaChanged?: (media: MediaLoadPayload) => void;
}

const SOURCE_OPTIONS: Array<{ type: MediaSourceType; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { type: 'local', label: 'Local movie', icon: 'film-outline' },
  { type: 'youtube', label: 'YouTube', icon: 'logo-youtube' },
  { type: 'gdrive', label: 'Google Drive', icon: 'logo-google' },
  { type: 'url', label: 'Online URL', icon: 'link-outline' },
  { type: 'telegram', label: 'Telegram', icon: 'paper-plane-outline' },
];

export function CreateJoinRoomModal({
  visible,
  initialMode = 'create',
  initialSource = 'local',
  roomCodeForChangeMovie,
  onClose,
  onEnterRoom,
  onMediaChanged,
}: CreateJoinRoomModalProps) {
  const { token, user, setLocalMatchFile } = useAppStore();
  const [mode, setMode] = useState<'create' | 'join'>(initialMode);
  const [sourceType, setSourceType] = useState<MediaSourceType>(initialSource);
  const [roomName, setRoomName] = useState('');
  const [privacy, setPrivacy] = useState<RoomPrivacy>('public');
  const [musicSyncEnabled, setMusicSyncEnabled] = useState(false);

  // Source inputs
  const [urlInput, setUrlInput] = useState('');
  const [localMode, setLocalMode] = useState<'uploaded' | 'match'>('uploaded');
  const [pickedFile, setPickedFile] = useState<{
    uri: string;
    name: string;
    mimeType: string;
    file?: File;
  } | null>(null);

  // Join inputs
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [telegramFallbackUrl, setTelegramFallbackUrl] = useState(false);

  useEffect(() => {
    if (visible) {
      setMode(roomCodeForChangeMovie ? 'create' : initialMode);
      setSourceType(initialSource);
      setError(null);
      setTelegramFallbackUrl(false);
    }
  }, [visible, initialMode, initialSource, roomCodeForChangeMovie]);

  const handlePickLocalFile = async () => {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({
      type: ['video/*', 'audio/*'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    setPickedFile({
      uri: asset.uri,
      name: asset.name || 'local-movie.mp4',
      mimeType: asset.mimeType || 'video/mp4',
      file: (asset as unknown as { file?: File }).file,
    });
  };

  const resolveMediaPayload = async (): Promise<MediaLoadPayload | null> => {
    if (sourceType === 'local') {
      if (!pickedFile) {
        throw new Error('Please choose a local video or audio file first.');
      }
      if (localMode === 'uploaded') {
        const uploaded = await api.uploadLocalMedia(pickedFile);
        return {
          type: 'local',
          mediaId: uploaded.fileId,
          mediaUrl: uploaded.streamUrl,
          title: uploaded.title,
          localMode: 'uploaded',
        };
      }
      return {
        type: 'local',
        mediaId: pickedFile.name,
        title: pickedFile.name,
        localMode: 'match',
      };
    }

    if (sourceType === 'youtube') {
      const videoId = extractYouTubeId(urlInput);
      if (!videoId) {
        throw new Error('Enter a valid YouTube link or 11-character video ID.');
      }
      return {
        type: 'youtube',
        mediaId: videoId,
        title: `YouTube (${videoId})`,
      };
    }

    if (sourceType === 'gdrive') {
      const res = await api.resolveGoogleDrive(urlInput);
      if (!res.ok || !res.streamUrl) {
        throw new Error(res.error || 'Could not resolve Google Drive link.');
      }
      return {
        type: 'gdrive',
        mediaId: res.mediaId,
        mediaUrl: res.streamUrl,
        title: res.title || 'Google Drive Video',
      };
    }

    if (sourceType === 'telegram') {
      const res = await api.resolveTelegram(urlInput);
      if (!res.ok || !res.streamUrl) {
        if (res.fallbackMode === 'url') {
          setTelegramFallbackUrl(true);
        }
        throw new Error(res.error || 'Could not resolve Telegram media.');
      }
      return {
        type: 'telegram',
        mediaId: res.mediaId,
        mediaUrl: res.streamUrl,
        title: res.title || 'Telegram Video',
      };
    }

    // Online direct URL
    if (!isValidDirectMediaUrl(urlInput)) {
      throw new Error('Enter a valid http/https direct video URL (.mp4, .m3u8, .webm).');
    }
    const clean = urlInput.trim();
    return {
      type: 'url',
      mediaId: clean,
      mediaUrl: clean,
      title: clean.split('/').pop()?.split('?')[0] || 'Online Stream',
    };
  };

  const handleCreateOrChange = async () => {
    setError(null);
    setTelegramFallbackUrl(false);
    setBusy(true);
    try {
      const media = await resolveMediaPayload();
      if (!media) return;

      if (roomCodeForChangeMovie && onMediaChanged) {
        if (media.type === 'local' && media.localMode === 'match' && pickedFile) {
          setLocalMatchFile(roomCodeForChangeMovie, pickedFile.uri, pickedFile.name);
        }
        onMediaChanged(media);
        onClose();
        return;
      }

      if (!token) {
        throw new Error('Backend server is unreachable. Start @syncflix/server on port 4000.');
      }

      const created = await api.createRoom(token, {
        name: roomName.trim() || `${user?.displayName || 'Syncflix'}'s Watch Party`,
        privacy,
        capacity: privacy === 'private' ? 4 : 20,
        musicSyncEnabled,
        media,
      });

      if (media.type === 'local' && media.localMode === 'match' && pickedFile) {
        setLocalMatchFile(created.code, pickedFile.uri, pickedFile.name);
      }

      onClose();
      onEnterRoom(created.code, created.room.name);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    setError(null);
    const code = joinCode.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      setError('Enter a 6-digit room code.');
      return;
    }
    if (!token) {
      setError('Backend server is unreachable. Start @syncflix/server on port 4000.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.joinRoom(token, code);
      onClose();
      onEnterRoom(res.code, `Room ${res.code}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              {roomCodeForChangeMovie ? 'Change Movie' : mode === 'create' ? 'Create Watch Party' : 'Join Watch Party'}
            </Text>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close modal">
              <Ionicons name="close" size={22} color={theme.colors.text} />
            </Pressable>
          </View>

          {!roomCodeForChangeMovie && (
            <View style={styles.modeTabs}>
              <Pressable
                onPress={() => {
                  setMode('create');
                  setError(null);
                }}
                style={[styles.modeTab, mode === 'create' && styles.modeTabActive]}
              >
                <Text style={[styles.modeTabText, mode === 'create' && styles.modeTabTextActive]}>
                  Create Room
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setMode('join');
                  setError(null);
                }}
                style={[styles.modeTab, mode === 'join' && styles.modeTabActive]}
              >
                <Text style={[styles.modeTabText, mode === 'join' && styles.modeTabTextActive]}>
                  Join by Code
                </Text>
              </Pressable>
            </View>
          )}

          <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
            {mode === 'create' ? (
              <View style={styles.body}>
                <Text style={styles.sectionLabel}>Video Source</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                  <View style={styles.sourceRow}>
                    {SOURCE_OPTIONS.map((opt) => {
                      const active = sourceType === opt.type;
                      return (
                        <Pressable
                          key={opt.type}
                          onPress={() => {
                            setSourceType(opt.type);
                            setError(null);
                            setTelegramFallbackUrl(false);
                          }}
                          style={[styles.sourceChip, active && styles.sourceChipActive]}
                        >
                          <Ionicons
                            name={opt.icon}
                            size={15}
                            color={active ? '#FFF' : theme.colors.textSecondary}
                          />
                          <Text style={[styles.sourceChipText, active && styles.sourceChipTextActive]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>

                {sourceType === 'local' ? (
                  <View style={styles.cardBox}>
                    <Pressable onPress={handlePickLocalFile} style={styles.pickBtn}>
                      <Ionicons name="folder-open-outline" size={20} color="#FFF" />
                      <Text style={styles.pickBtnText}>
                        {pickedFile ? pickedFile.name : 'Choose Local Video / Audio File'}
                      </Text>
                    </Pressable>

                    <View style={styles.localModeRow}>
                      <Pressable
                        onPress={() => setLocalMode('uploaded')}
                        style={[styles.localOption, localMode === 'uploaded' && styles.localOptionActive]}
                      >
                        <Text style={styles.localOptionTitle}>Upload & Stream</Text>
                        <Text style={styles.localOptionSub}>Best for remote friends</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setLocalMode('match')}
                        style={[styles.localOption, localMode === 'match' && styles.localOptionActive]}
                      >
                        <Text style={styles.localOptionTitle}>Local File Match</Text>
                        <Text style={styles.localOptionSub}>Zero upload, instant</Text>
                      </Pressable>
                    </View>

                    <Text style={styles.tipText}>
                      Everyone should play the same video file for best sync — or choose Upload & Stream to host it for your room.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.cardBox}>
                    <Text style={styles.inputLabel}>
                      {sourceType === 'youtube'
                        ? 'YouTube URL or Video ID'
                        : sourceType === 'gdrive'
                        ? 'Google Drive Shareable Link'
                        : sourceType === 'telegram'
                        ? 'Telegram t.me Link, Direct URL, or Bot file_id'
                        : 'Direct Video / HLS (.mp4 or .m3u8) URL'}
                    </Text>
                    <TextInput
                      value={urlInput}
                      onChangeText={setUrlInput}
                      placeholder={
                        sourceType === 'youtube'
                          ? 'https://www.youtube.com/watch?v=...'
                          : sourceType === 'gdrive'
                          ? 'https://drive.google.com/file/d/.../view'
                          : sourceType === 'telegram'
                          ? 'https://t.me/channel/123 or direct .mp4 URL'
                          : 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
                      }
                      placeholderTextColor={theme.colors.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.input}
                    />
                    {(sourceType === 'url' || sourceType === 'youtube') && (
                      <Pressable
                        onPress={() =>
                          setUrlInput(
                            sourceType === 'youtube'
                              ? 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
                              : 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
                          )
                        }
                        style={styles.samplePill}
                      >
                        <Text style={styles.samplePillText}>Use sample test video</Text>
                      </Pressable>
                    )}
                    {telegramFallbackUrl && (
                      <Pressable
                        onPress={() => {
                          setSourceType('url');
                          setTelegramFallbackUrl(false);
                          setError(null);
                        }}
                        style={styles.fallbackBtn}
                      >
                        <Text style={styles.fallbackBtnText}>Switch to Online URL Mode</Text>
                      </Pressable>
                    )}
                  </View>
                )}

                {!roomCodeForChangeMovie && (
                  <>
                    <Text style={styles.sectionLabel}>Room Name</Text>
                    <TextInput
                      value={roomName}
                      onChangeText={setRoomName}
                      placeholder={`${user?.displayName || 'Ayush'}'s Watch Party`}
                      placeholderTextColor={theme.colors.textMuted}
                      style={styles.input}
                    />

                    <Text style={styles.sectionLabel}>Room Privacy</Text>
                    <View style={styles.localModeRow}>
                      <Pressable
                        onPress={() => setPrivacy('private')}
                        style={[styles.localOption, privacy === 'private' && styles.localOptionActive]}
                      >
                        <Text style={styles.localOptionTitle}>Private Room</Text>
                        <Text style={styles.localOptionSub}>Invite-only • Up to 4 • Voice chat</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setPrivacy('public')}
                        style={[styles.localOption, privacy === 'public' && styles.localOptionActive]}
                      >
                        <Text style={styles.localOptionTitle}>Public Room</Text>
                        <Text style={styles.localOptionSub}>Anyone can join • Up to 20</Text>
                      </Pressable>
                    </View>

                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.switchTitle}>Music-Sync Visualizer Mode</Text>
                        <Text style={styles.switchSub}>
                          Detect audio beats & broadcast reactive beat bars to the room
                        </Text>
                      </View>
                      <Switch
                        value={musicSyncEnabled}
                        onValueChange={setMusicSyncEnabled}
                        trackColor={{ false: '#2A2A35', true: theme.colors.accent }}
                        thumbColor="#FFF"
                      />
                    </View>
                  </>
                )}

                {error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable
                  onPress={handleCreateOrChange}
                  disabled={busy}
                  style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {roomCodeForChangeMovie ? 'Load Movie for Everyone' : 'Create Watch Party'}
                    </Text>
                  )}
                </Pressable>
              </View>
            ) : (
              <View style={styles.body}>
                <View style={styles.joinIdentityBanner}>
                  <Ionicons name="person-circle-outline" size={20} color={theme.colors.accentBright} />
                  <Text style={styles.joinIdentityText}>
                    You will join as <Text style={{ fontWeight: '800', color: '#FFF' }}>{user?.displayName || 'GUEST'}</Text>
                  </Text>
                </View>

                <Text style={styles.sectionLabel}>Enter 6-Digit Room Code</Text>
                <TextInput
                  value={joinCode}
                  onChangeText={(txt) => setJoinCode(txt.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  placeholderTextColor={theme.colors.textMuted}
                  keyboardType={Platform.OS === 'web' ? 'default' : 'number-pad'}
                  maxLength={6}
                  style={styles.codeInput}
                />

                {error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable
                  onPress={handleJoin}
                  disabled={busy}
                  style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Join Watch Party</Text>
                  )}
                </Pressable>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#13131B',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    padding: 20,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    color: '#FFF',
    fontSize: 19,
    fontWeight: '800',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#0B0B0F',
    borderRadius: 14,
    padding: 4,
    marginBottom: 16,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: theme.colors.accent,
  },
  modeTabText: {
    color: theme.colors.textSecondary,
    fontWeight: '700',
    fontSize: 13,
  },
  modeTabTextActive: {
    color: '#FFF',
  },
  body: {
    gap: 10,
    paddingBottom: 12,
  },
  sectionLabel: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginTop: 4,
  },
  sourceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#1B1B26',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  sourceChipActive: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accentBright,
  },
  sourceChipText: {
    color: theme.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  sourceChipTextActive: {
    color: '#FFF',
  },
  cardBox: {
    backgroundColor: '#0E0E14',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    gap: 10,
  },
  pickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.colors.accentSoft,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  pickBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  localModeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  localOption: {
    flex: 1,
    backgroundColor: '#181823',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  localOptionActive: {
    borderColor: theme.colors.accentBright,
    backgroundColor: 'rgba(206, 17, 38, 0.14)',
  },
  localOptionTitle: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  localOptionSub: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    marginTop: 3,
  },
  tipText: {
    color: theme.colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  inputLabel: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#171722',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#FFF',
    fontSize: 14,
  },
  samplePill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  samplePillText: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  fallbackBtn: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignSelf: 'flex-start',
  },
  fallbackBtnText: {
    color: theme.colors.accentBright,
    fontWeight: '700',
    fontSize: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0E0E14',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  switchTitle: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  switchSub: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  joinIdentityBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#191924',
    padding: 12,
    borderRadius: 12,
  },
  joinIdentityText: {
    color: theme.colors.textSecondary,
    fontSize: 13,
  },
  codeInput: {
    backgroundColor: '#0E0E14',
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 16,
    paddingVertical: 16,
    color: '#FFF',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 10,
    textAlign: 'center',
  },
  errorText: {
    color: '#FCA5A5',
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    padding: 10,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '600',
  },
  primaryBtn: {
    backgroundColor: theme.colors.accent,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryBtnText: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '800',
  },
});
