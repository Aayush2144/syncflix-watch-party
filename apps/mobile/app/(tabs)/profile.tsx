import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AuthModal } from '../../src/components/AuthModal';
import { useAppStore } from '../../src/store/useAppStore';
import { theme } from '../../src/theme';

const PREMIUM_PERKS = [
  'Private watch parties up to 4 people',
  'Voice chat in unlimited rooms',
  'Unlimited room chat messages',
  'All reactions, custom emojis, quick messages',
  'Unlimited room creation',
  'Create and access private groups',
  'No ads',
];

const SUPPORT_DOCS: Record<string, { title: string; body: string }> = {
  'Report an Issue': {
    title: 'Report an Issue',
    body: 'Describe playback drift, source errors, or room bugs and send diagnostics to support@syncflix.app.',
  },
  'Email Support': {
    title: 'Email Support',
    body: 'Reach our support team anytime at support@syncflix.app. Response times are typically under 24 hours.',
  },
  'Privacy Policy': {
    title: 'Privacy Policy',
    body: 'Syncflix stores only your guest display name, handle, optional email, and recent room state. Audio analysis in Music-Sync mode runs locally on your device.',
  },
  'Terms & Conditions': {
    title: 'Terms & Conditions',
    body: 'Only stream and synchronize media you are authorized to view. Syncflix does not host copyrighted streams or bypass DRM.',
  },
  'Account Deletion Policy': {
    title: 'Account Deletion Policy',
    body: 'You can reset your guest session at any time via Logout or request full data deletion by contacting support@syncflix.app.',
  },
  'App Info': {
    title: 'Syncflix Watch Party v1.0.0',
    body: 'Cross-platform Watch Party (Expo + React Native Web + Node.js/WebSocket Sync Engine). Supports Local movies, YouTube, Google Drive, Direct URLs, Music-Sync & Telegram Sync.',
  },
};

export default function ProfileScreen() {
  const {
    user,
    reducedMotion,
    setReducedMotion,
    updateUserProfile,
    logoutAndSwitchGuest,
  } = useAppStore();

  const [editModal, setEditModal] = useState<'name' | 'username' | 'avatar' | null>(null);
  const [fieldValue, setFieldValue] = useState('');
  const [infoModal, setInfoModal] = useState<{ title: string; body: string } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<'register' | 'login'>('register');

  const openEditor = (kind: 'name' | 'username' | 'avatar') => {
    if (kind === 'name') setFieldValue(user?.displayName || '');
    if (kind === 'username') setFieldValue(user?.username || '');
    if (kind === 'avatar') setFieldValue(user?.avatarUrl || '');
    setEditModal(kind);
  };

  const saveEditor = async () => {
    if (!editModal) return;
    if (editModal === 'name' && fieldValue.trim()) {
      await updateUserProfile({ displayName: fieldValue.trim() });
    } else if (editModal === 'username' && fieldValue.trim()) {
      await updateUserProfile({ username: fieldValue.trim().replace(/\s+/g, '_').toLowerCase() });
    } else if (editModal === 'avatar') {
      await updateUserProfile({ avatarUrl: fieldValue.trim() || null });
    }
    setEditModal(null);
  };

  const initials = (user?.displayName || 'AK')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Text style={styles.pageTitle}>Profile</Text>

        {/* Identity Card (§3.4) */}
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.displayName}>{user?.displayName || 'AYUSH KUMAR'}</Text>
              {user?.provider === 'local' && (
                <View style={styles.verifiedPill}>
                  <Text style={styles.verifiedPillText}>ACCOUNT</Text>
                </View>
              )}
            </View>
            <Text style={styles.handle}>@{user?.username || 'ayush_kumar'}</Text>
            <Text style={styles.email}>{user?.email || 'Guest account (no email linked)'}</Text>
          </View>
          {user?.isPremium && (
            <View style={styles.proPill}>
              <Text style={styles.proPillText}>PRO</Text>
            </View>
          )}
        </View>

        {/* Account Creation / Sign In Card */}
        <View style={styles.authCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.authCardTitle}>
              {user?.provider === 'local' ? 'Account Signed In' : 'Save Your Account'}
            </Text>
            <Text style={styles.authCardSub}>
              {user?.provider === 'local'
                ? `Signed in as ${user.email}`
                : 'Create an account with password or sign in to keep your profile across devices.'}
            </Text>
          </View>
          <View style={styles.authBtnRow}>
            {user?.provider !== 'local' && (
              <Pressable
                onPress={() => {
                  setAuthInitialTab('register');
                  setAuthModalOpen(true);
                }}
                style={styles.authPrimaryBtn}
              >
                <Text style={styles.authPrimaryBtnText}>Create Account</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => {
                setAuthInitialTab('login');
                setAuthModalOpen(true);
              }}
              style={styles.authSecondaryBtn}
            >
              <Text style={styles.authSecondaryBtnText}>
                {user?.provider === 'local' ? 'Switch Account' : 'Sign In'}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Upgrade to Syncflix Premium Card (§3.4) */}
        <View style={styles.premiumCard}>
          <View style={styles.premiumHeader}>
            <Ionicons name="sparkles" size={20} color="#FBBF24" />
            <Text style={styles.premiumTitle}>Upgrade to Syncflix Premium</Text>
          </View>
          <View style={styles.perkList}>
            {PREMIUM_PERKS.map((perk) => (
              <View key={perk} style={styles.perkRow}>
                <Ionicons name="checkmark-circle" size={16} color={theme.colors.accentBright} />
                <Text style={styles.perkText}>{perk}</Text>
              </View>
            ))}
          </View>
          <Pressable
            onPress={() => void updateUserProfile({ isPremium: !user?.isPremium })}
            style={styles.upgradeBtn}
          >
            <Text style={styles.upgradeBtnText}>
              {user?.isPremium ? 'Premium Active (Tap to Toggle)' : 'Activate Premium Preview'}
            </Text>
          </Pressable>
        </View>

        {/* Account Settings (§3.4) */}
        <Text style={styles.sectionTitle}>Account Settings</Text>
        <View style={styles.listCard}>
          <Pressable onPress={() => openEditor('name')} style={styles.rowItem}>
            <Ionicons name="person-outline" size={18} color="#FFF" />
            <Text style={styles.rowLabel}>Edit Name</Text>
            <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
          <Pressable onPress={() => openEditor('username')} style={styles.rowItem}>
            <Ionicons name="at-outline" size={18} color="#FFF" />
            <Text style={styles.rowLabel}>Edit Username</Text>
            <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
          <View style={styles.rowItem}>
            <Ionicons name="notifications-outline" size={18} color="#FFF" />
            <Text style={styles.rowLabel}>Notifications</Text>
            <Switch
              value={Boolean(user?.notificationsEnabled)}
              onValueChange={(v) => void updateUserProfile({ notificationsEnabled: v })}
              trackColor={{ false: '#2A2A35', true: theme.colors.accent }}
              thumbColor="#FFF"
            />
          </View>
          <View style={styles.rowItem}>
            <Ionicons name="eye-outline" size={18} color="#FFF" />
            <Text style={styles.rowLabel}>Reduced Motion (Visualizer)</Text>
            <Switch
              value={reducedMotion}
              onValueChange={(v) => void setReducedMotion(v)}
              trackColor={{ false: '#2A2A35', true: theme.colors.accent }}
              thumbColor="#FFF"
            />
          </View>
          <Pressable onPress={() => openEditor('avatar')} style={styles.rowItem}>
            <Ionicons name="image-outline" size={18} color="#FFF" />
            <Text style={styles.rowLabel}>Change Profile Picture</Text>
            <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
          <Pressable
            onPress={() => void updateUserProfile({ avatarUrl: null })}
            style={[styles.rowItem, { borderBottomWidth: 0 }]}
          >
            <Ionicons name="trash-outline" size={18} color="#F87171" />
            <Text style={[styles.rowLabel, { color: '#F87171' }]}>Delete Profile Picture</Text>
          </Pressable>
        </View>

        {/* Support (§3.4) */}
        <Text style={styles.sectionTitle}>Support</Text>
        <View style={styles.listCard}>
          {Object.keys(SUPPORT_DOCS).map((label, idx, arr) => (
            <Pressable
              key={label}
              onPress={() => setInfoModal(SUPPORT_DOCS[label])}
              style={[styles.rowItem, idx === arr.length - 1 && { borderBottomWidth: 0 }]}
            >
              <Ionicons name="document-text-outline" size={18} color={theme.colors.textSecondary} />
              <Text style={styles.rowLabel}>{label}</Text>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />
            </Pressable>
          ))}
        </View>

        {/* Logout (§3.4) */}
        <Pressable onPress={() => void logoutAndSwitchGuest()} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={18} color="#FFF" />
          <Text style={styles.logoutText}>Logout / Reset Guest Session</Text>
        </Pressable>
      </ScrollView>

      {/* Edit Field Modal */}
      <Modal visible={Boolean(editModal)} transparent animationType="fade" onRequestClose={() => setEditModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editModal === 'name'
                ? 'Edit Display Name'
                : editModal === 'username'
                ? 'Edit Username'
                : 'Profile Picture URL'}
            </Text>
            <TextInput
              value={fieldValue}
              onChangeText={setFieldValue}
              placeholder="Enter value..."
              placeholderTextColor={theme.colors.textMuted}
              style={styles.modalInput}
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setEditModal(null)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={saveEditor} style={styles.modalSave}>
                <Text style={styles.modalSaveText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Support Info Modal */}
      <Modal visible={Boolean(infoModal)} transparent animationType="fade" onRequestClose={() => setInfoModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{infoModal?.title}</Text>
            <Text style={styles.modalBody}>{infoModal?.body}</Text>
            <Pressable onPress={() => setInfoModal(null)} style={styles.modalSave}>
              <Text style={styles.modalSaveText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <AuthModal
        visible={authModalOpen}
        initialTab={authInitialTab}
        onClose={() => setAuthModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  container: { padding: 16, maxWidth: 820, width: '100%', alignSelf: 'center', paddingBottom: 40 },
  pageTitle: { color: '#FFF', fontSize: 24, fontWeight: '900', marginBottom: 16 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 16,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFF', fontSize: 20, fontWeight: '900' },
  displayName: { color: '#FFF', fontSize: 18, fontWeight: '800' },
  handle: { color: theme.colors.accentBright, fontSize: 13, fontWeight: '600' },
  email: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 2 },
  proPill: {
    backgroundColor: '#FBBF24',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  proPillText: { color: '#000', fontWeight: '900', fontSize: 11 },
  verifiedPill: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  verifiedPillText: { color: '#4ADE80', fontWeight: '800', fontSize: 10 },
  authCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 16,
    gap: 12,
  },
  authCardTitle: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  authCardSub: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 3 },
  authBtnRow: { flexDirection: 'row', gap: 10 },
  authPrimaryBtn: {
    flex: 1,
    backgroundColor: theme.colors.accent,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  authPrimaryBtnText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  authSecondaryBtn: {
    flex: 1,
    backgroundColor: '#22222F',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  authSecondaryBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  premiumCard: {
    backgroundColor: '#1B1117',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(206, 17, 38, 0.5)',
    padding: 16,
    marginBottom: 22,
    gap: 12,
  },
  premiumHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  premiumTitle: { color: '#FFF', fontSize: 17, fontWeight: '900' },
  perkList: { gap: 8 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  perkText: { color: '#E4E4E7', fontSize: 13 },
  upgradeBtn: {
    backgroundColor: theme.colors.accent,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  upgradeBtnText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  sectionTitle: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  listCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  rowLabel: { flex: 1, color: '#FFF', fontSize: 14, fontWeight: '600' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#231418',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderRadius: 16,
    paddingVertical: 14,
  },
  logoutText: { color: '#FCA5A5', fontWeight: '800', fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#161620',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    padding: 20,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  modalTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  modalBody: { color: theme.colors.textSecondary, fontSize: 14, lineHeight: 20 },
  modalInput: {
    backgroundColor: '#0B0B0F',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#FFF',
    fontSize: 15,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  modalCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  modalCancelText: { color: theme.colors.textSecondary, fontWeight: '700' },
  modalSave: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
  },
  modalSaveText: { color: '#FFF', fontWeight: '800' },
});
