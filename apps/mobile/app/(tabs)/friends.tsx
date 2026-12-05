import React, { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as api from '../../src/services/api';
import { useAppStore } from '../../src/store/useAppStore';
import { theme } from '../../src/theme';

export default function FriendsScreen() {
  const router = useRouter();
  const { token, user, recordRecentRoom } = useAppStore();
  const [friendCode, setFriendCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleJoinFriend = async () => {
    setError(null);
    const code = friendCode.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      setError('Enter a valid 6-digit invite code.');
      return;
    }
    try {
      if (token) {
        await api.joinRoom(token, code);
      }
      await recordRecentRoom(code, `Friend's Room ${code}`);
      router.push(`/room/${code}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleInviteFriends = async () => {
    await Share.share({
      message: `Join me on Syncflix Watch Party! Download Syncflix and add @${user?.username || 'syncflix_guest'}.`,
    });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>Friends</Text>
        <Text style={styles.sub}>Jump straight into a friend&apos;s watch party</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Join Friend&apos;s Room</Text>
          <Text style={styles.cardSub}>You will join as {user?.displayName || 'GUEST'}</Text>
          <View style={styles.row}>
            <TextInput
              value={friendCode}
              onChangeText={(t) => setFriendCode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit code"
              placeholderTextColor={theme.colors.textMuted}
              maxLength={6}
              style={styles.input}
            />
            <Pressable onPress={handleJoinFriend} style={styles.joinBtn}>
              <Text style={styles.joinBtnText}>Join</Text>
            </Pressable>
          </View>
          {error && <Text style={styles.errorText}>{error}</Text>}
        </View>

        <Pressable onPress={handleInviteFriends} style={styles.inviteCard}>
          <View style={styles.iconWrap}>
            <Ionicons name="share-social" size={20} color="#FFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Invite Friends to Syncflix</Text>
            <Text style={styles.cardSub}>Your handle: @{user?.username || 'guest'}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textSecondary} />
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  container: { padding: 16, maxWidth: 820, width: '100%', alignSelf: 'center', gap: 14 },
  title: { color: '#FFF', fontSize: 24, fontWeight: '900' },
  sub: { color: theme.colors.textSecondary, fontSize: 13, marginBottom: 4 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 10,
  },
  inviteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  cardSub: { color: theme.colors.textSecondary, fontSize: 12 },
  row: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1,
    backgroundColor: '#0E0E14',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 3,
  },
  joinBtn: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 20,
    borderRadius: 12,
    justifyContent: 'center',
  },
  joinBtnText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  errorText: { color: '#FCA5A5', fontSize: 12, fontWeight: '600' },
});
