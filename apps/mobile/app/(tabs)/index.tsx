import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { MediaSourceType, SOURCE_TILES, SourceTileSpec } from '@syncflix/shared';
import { AuthModal } from '../../src/components/AuthModal';
import { CreateJoinRoomModal } from '../../src/components/CreateJoinRoomModal';
import { useAppStore } from '../../src/store/useAppStore';
import { theme } from '../../src/theme';

function getTileIcon(id: string): keyof typeof Ionicons.glyphMap {
  switch (id) {
    case 'local':
      return 'film';
    case 'youtube':
      return 'logo-youtube';
    case 'gdrive':
      return 'logo-google';
    case 'url':
      return 'link';
    case 'telegram':
      return 'paper-plane';
    default:
      return 'tv-outline';
  }
}

export default function HomeScreen() {
  const router = useRouter();
  const { user, authError, recordRecentRoom } = useAppStore();
  const [modalVisible, setModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'join'>('create');
  const [selectedSource, setSelectedSource] = useState<MediaSourceType>('local');
  const [comingSoonName, setComingSoonName] = useState<string | null>(null);
  const [authModalVisible, setAuthModalVisible] = useState(false);

  const handleTilePress = (tile: SourceTileSpec) => {
    if (!tile.supported || !tile.sourceType) {
      setComingSoonName(tile.label);
      return;
    }
    setComingSoonName(null);
    setSelectedSource(tile.sourceType);
    setModalMode('create');
    setModalVisible(true);
  };

  const handleEnterRoom = async (code: string, name: string) => {
    await recordRecentRoom(code, name);
    router.push(`/room/${code}`);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Header (§10.2) */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.welcomeLabel}>WELCOME BACK</Text>
            <Text style={styles.userName}>{(user?.displayName || 'AYUSH KUMAR').toUpperCase()}</Text>
            <Text style={styles.subHeadline}>Ready for watch party?</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {user?.provider !== 'local' && (
              <Pressable
                onPress={() => setAuthModalVisible(true)}
                style={styles.signInBtn}
              >
                <Ionicons name="person-add-outline" size={15} color="#FFF" />
                <Text style={styles.joinCodeBtnText}>Account</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => {
                setModalMode('join');
                setModalVisible(true);
              }}
              style={styles.joinCodeBtn}
            >
              <Ionicons name="keypad-outline" size={16} color="#FFF" />
              <Text style={styles.joinCodeBtnText}>Join Code</Text>
            </Pressable>
          </View>
        </View>

        {authError && (
          <View style={styles.warnBanner}>
            <Ionicons name="cloud-offline-outline" size={16} color="#FDE68A" />
            <Text style={styles.warnText}>
              Offline preview mode ({authError}). Start backend server on port 4000 for live rooms.
            </Text>
          </View>
        )}

        {comingSoonName && (
          <View style={styles.infoBanner}>
            <Text style={styles.infoText}>
              {comingSoonName} integration is coming soon. Use Local movie, YouTube, Google Drive, Online URL, or Telegram Sync today!
            </Text>
            <Pressable onPress={() => setComingSoonName(null)}>
              <Ionicons name="close" size={16} color="#FFF" />
            </Pressable>
          </View>
        )}

        {/* Community CTA (§10.2) */}
        <Pressable
          onPress={() => {
            void Linking.openURL('https://whatsapp.com').catch(() => {
              Alert.alert('Community', 'Join the Syncflix Watch Party community!');
            });
          }}
          style={styles.communityCta}
        >
          <View style={styles.ctaIconWrap}>
            <Ionicons name="logo-whatsapp" size={22} color="#25D366" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.ctaTitle}>Join our WA community</Text>
            <Text style={styles.ctaSub}>Find public watch parties, music-sync nights & feature updates</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textSecondary} />
        </Pressable>

        {/* Choose what to watch grid (§3.1, §10.2) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Choose what to watch</Text>
          <Pressable
            onPress={() => {
              setSelectedSource('local');
              setModalMode('create');
              setModalVisible(true);
            }}
          >
            <Text style={styles.sectionAction}>New room</Text>
          </Pressable>
        </View>

        <View style={styles.grid}>
          {SOURCE_TILES.map((tile) => (
            <Pressable
              key={tile.id}
              onPress={() => handleTilePress(tile)}
              style={[
                styles.tile,
                tile.primary && styles.tilePrimary,
                !tile.supported && styles.tileMuted,
              ]}
              accessibilityLabel={`Watch via ${tile.label}`}
            >
              <View style={styles.tileTopRow}>
                <View style={[styles.tileIconBg, { backgroundColor: `${tile.accentColor}26` }]}>
                  <Ionicons name={getTileIcon(tile.id)} size={22} color={tile.accentColor} />
                </View>
                {tile.primary ? (
                  <View style={styles.primaryBadge}>
                    <Text style={styles.primaryBadgeText}>DEFAULT</Text>
                  </View>
                ) : !tile.supported ? (
                  <View style={styles.soonBadge}>
                    <Text style={styles.soonBadgeText}>SOON</Text>
                  </View>
                ) : (
                  <View style={styles.readyBadge}>
                    <Text style={styles.readyBadgeText}>SYNC</Text>
                  </View>
                )}
              </View>
              <Text style={styles.tileTitle}>{tile.label}</Text>
              <Text style={styles.tileSub} numberOfLines={2}>
                {tile.subtitle}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      <CreateJoinRoomModal
        visible={modalVisible}
        initialMode={modalMode}
        initialSource={selectedSource}
        onClose={() => setModalVisible(false)}
        onEnterRoom={handleEnterRoom}
      />

      <AuthModal
        visible={authModalVisible}
        initialTab="register"
        onClose={() => setAuthModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  scroll: {
    padding: 16,
    paddingBottom: 32,
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
    gap: 12,
  },
  welcomeLabel: {
    color: theme.colors.accentBright,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  userName: {
    color: theme.colors.text,
    fontSize: 24,
    fontWeight: '900',
    marginTop: 2,
  },
  subHeadline: {
    color: theme.colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
    marginTop: 2,
  },
  joinCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
  },
  signInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E1E2A',
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
  },
  joinCodeBtnText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 13,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  warnText: {
    color: '#FDE68A',
    fontSize: 12,
    flex: 1,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.colors.accentSoft,
    borderColor: theme.colors.accent,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  infoText: {
    color: '#FFF',
    fontSize: 12,
    flex: 1,
  },
  communityCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 22,
  },
  ctaIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(37, 211, 102, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTitle: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '800',
  },
  ctaSub: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: '800',
  },
  sectionAction: {
    color: theme.colors.accentBright,
    fontSize: 13,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  tile: {
    width: '48%',
    minWidth: 150,
    flexGrow: 1,
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
  },
  tilePrimary: {
    borderColor: 'rgba(206, 17, 38, 0.55)',
    backgroundColor: '#1B1117',
  },
  tileMuted: {
    opacity: 0.72,
  },
  tileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  tileIconBg: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBadge: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  primaryBadgeText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '800',
  },
  readyBadge: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  readyBadgeText: {
    color: '#4ADE80',
    fontSize: 10,
    fontWeight: '800',
  },
  soonBadge: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  soonBadgeText: {
    color: theme.colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  tileTitle: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '800',
  },
  tileSub: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
});
