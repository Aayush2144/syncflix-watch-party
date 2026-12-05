import React, { useCallback, useEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../../src/store/useAppStore';
import { theme } from '../../src/theme';

export default function PublicRoomsScreen() {
  const router = useRouter();
  const { publicRooms, refreshPublicRooms, recordRecentRoom } = useAppStore();
  const [refreshing, setRefreshing] = React.useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    await refreshPublicRooms();
    setRefreshing(false);
  }, [refreshPublicRooms]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor="#FFF" />}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>Public Rooms</Text>
            <Text style={styles.sub}>Open watch parties (up to 20 people)</Text>
          </View>
          <Pressable onPress={load} style={styles.refreshBtn}>
            <Ionicons name="refresh" size={18} color="#FFF" />
          </Pressable>
        </View>

        {publicRooms.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="globe-outline" size={34} color={theme.colors.textMuted} />
            <Text style={styles.emptyTitle}>No public rooms open yet</Text>
            <Text style={styles.emptySub}>
              Create a Public Room from the Home tab to appear here for anyone to join.
            </Text>
          </View>
        ) : (
          publicRooms.map((room) => (
            <Pressable
              key={room.roomId}
              onPress={async () => {
                await recordRecentRoom(room.code, room.name);
                router.push(`/room/${room.code}`);
              }}
              style={styles.roomCard}
            >
              <View style={styles.roomTop}>
                <View style={styles.codePill}>
                  <Text style={styles.codeText}>{room.code}</Text>
                </View>
                <View style={styles.badgesRow}>
                  {room.musicSyncEnabled && (
                    <View style={styles.musicBadge}>
                      <Ionicons name="musical-notes" size={12} color={theme.colors.accentBright} />
                      <Text style={styles.musicText}>Music Sync</Text>
                    </View>
                  )}
                  <View style={styles.countBadge}>
                    <Ionicons name="people" size={12} color="#FFF" />
                    <Text style={styles.countText}>
                      {room.memberCount}/{room.capacity}
                    </Text>
                  </View>
                </View>
              </View>
              <Text style={styles.roomName}>{room.name}</Text>
              <Text style={styles.roomMeta}>
                {room.mediaTitle ? `${room.mediaType?.toUpperCase()} • ${room.mediaTitle}` : 'Waiting for video'}
              </Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  container: { padding: 16, maxWidth: 820, width: '100%', alignSelf: 'center', paddingBottom: 32 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  title: { color: '#FFF', fontSize: 24, fontWeight: '900' },
  sub: { color: theme.colors.textSecondary, fontSize: 13, marginTop: 4 },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  emptySub: { color: theme.colors.textSecondary, fontSize: 13, textAlign: 'center' },
  roomCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 12,
    gap: 6,
  },
  roomTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  codePill: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  codeText: { color: '#FFF', fontWeight: '800', fontSize: 12, letterSpacing: 1 },
  badgesRow: { flexDirection: 'row', gap: 6 },
  musicBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  musicText: { color: theme.colors.accentBright, fontSize: 11, fontWeight: '700' },
  countBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  countText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  roomName: { color: '#FFF', fontSize: 17, fontWeight: '800', marginTop: 4 },
  roomMeta: { color: theme.colors.textSecondary, fontSize: 12 },
});
