import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../../src/store/useAppStore';
import { theme } from '../../src/theme';

export default function GroupsScreen() {
  const router = useRouter();
  const { localGroups, recentRooms, addLocalGroup } = useAppStore();
  const [groupName, setGroupName] = useState('');

  const handleCreateGroup = async () => {
    if (!groupName.trim()) return;
    await addLocalGroup(groupName.trim());
    setGroupName('');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>Groups & Recent Rooms</Text>
        <Text style={styles.sub}>Private watch crews and quick room history</Text>

        <View style={styles.createCard}>
          <Text style={styles.cardLabel}>Create Private Watch Group</Text>
          <View style={styles.row}>
            <TextInput
              value={groupName}
              onChangeText={setGroupName}
              placeholder="e.g. Weekend Movie Club"
              placeholderTextColor={theme.colors.textMuted}
              style={styles.input}
            />
            <Pressable onPress={handleCreateGroup} style={styles.addBtn}>
              <Ionicons name="add" size={20} color="#FFF" />
            </Pressable>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Your Private Groups</Text>
        {localGroups.map((g) => (
          <View key={g.id} style={styles.card}>
            <View style={styles.iconCircle}>
              <Ionicons name="albums" size={18} color={theme.colors.accentBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{g.name}</Text>
              <Text style={styles.itemSub}>{g.membersCount} members • Invite-only</Text>
            </View>
            <Pressable onPress={() => router.push('/')} style={styles.pillBtn}>
              <Text style={styles.pillBtnText}>Start Party</Text>
            </Pressable>
          </View>
        ))}

        <Text style={[styles.sectionTitle, { marginTop: 22 }]}>Recent Watch Parties</Text>
        {recentRooms.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.itemSub}>No recent rooms yet. Create or join one from Home!</Text>
          </View>
        ) : (
          recentRooms.map((r) => (
            <Pressable
              key={r.code}
              onPress={() => router.push(`/room/${r.code}`)}
              style={styles.card}
            >
              <View style={styles.codeBadge}>
                <Text style={styles.codeText}>{r.code}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{r.name}</Text>
                <Text style={styles.itemSub}>Tap to rejoin room</Text>
              </View>
              <Ionicons name="arrow-forward" size={18} color={theme.colors.textSecondary} />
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
  title: { color: '#FFF', fontSize: 24, fontWeight: '900' },
  sub: { color: theme.colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: 18 },
  createCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 20,
    gap: 10,
  },
  cardLabel: { color: '#FFF', fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  input: {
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
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { color: '#FFF', fontSize: 16, fontWeight: '800', marginBottom: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    marginBottom: 10,
  },
  emptyCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 18,
    alignItems: 'center',
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: theme.colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBadge: {
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  codeText: { color: theme.colors.accentBright, fontWeight: '800', fontSize: 13 },
  itemTitle: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  itemSub: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 2 },
  pillBtn: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  pillBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
});
