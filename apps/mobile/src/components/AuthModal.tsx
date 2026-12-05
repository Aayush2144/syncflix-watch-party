import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { theme } from '../theme';

interface AuthModalProps {
  visible: boolean;
  initialTab?: 'register' | 'login';
  onClose: () => void;
}

export function AuthModal({ visible, initialTab = 'register', onClose }: AuthModalProps) {
  const { user, registerAccount, loginAccount } = useAppStore();
  const [tab, setTab] = useState<'register' | 'login'>(initialTab);

  // Register fields
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setTab(initialTab);
      setError(null);
      if (user?.provider !== 'local') {
        setDisplayName(user?.displayName || '');
        setUsername(user?.username || '');
        setEmail(user?.email || '');
      }
    }
  }, [visible, initialTab]);

  const handleRegister = async () => {
    setError(null);
    if (displayName.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username.trim())) {
      setError('Username must be 3–24 characters (letters, numbers, underscores).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await registerAccount({
        displayName: displayName.trim(),
        username: username.trim().toLowerCase(),
        email: email.trim().toLowerCase(),
        password,
      });
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async () => {
    setError(null);
    if (!identifier.trim() || !loginPassword) {
      setError('Enter your email or username and password.');
      return;
    }
    setBusy(true);
    try {
      await loginAccount({
        identifier: identifier.trim(),
        password: loginPassword,
      });
      setLoginPassword('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {tab === 'register' ? 'Create Syncflix Account' : 'Sign In to Syncflix'}
            </Text>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close auth modal">
              <Ionicons name="close" size={20} color="#FFF" />
            </Pressable>
          </View>

          <View style={styles.tabs}>
            <Pressable
              onPress={() => {
                setTab('register');
                setError(null);
              }}
              style={[styles.tabBtn, tab === 'register' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, tab === 'register' && styles.tabTextActive]}>
                Create Account
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setTab('login');
                setError(null);
              }}
              style={[styles.tabBtn, tab === 'login' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, tab === 'login' && styles.tabTextActive]}>
                Sign In
              </Text>
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
            {tab === 'register' ? (
              <View style={styles.form}>
                <Text style={styles.label}>Display Name</Text>
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="Ayush Kumar"
                  placeholderTextColor={theme.colors.textMuted}
                  style={styles.input}
                />

                <Text style={styles.label}>Username</Text>
                <TextInput
                  value={username}
                  onChangeText={(t) => setUsername(t.replace(/\s+/g, '_').toLowerCase())}
                  placeholder="ayush_kumar"
                  placeholderTextColor={theme.colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />

                <Text style={styles.label}>Email</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={theme.colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />

                <Text style={styles.label}>Password</Text>
                <View style={styles.passwordRow}>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Minimum 6 characters"
                    placeholderTextColor={theme.colors.textMuted}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    style={[styles.input, { flex: 1, borderWidth: 0 }]}
                  />
                  <Pressable onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn}>
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={18}
                      color={theme.colors.textSecondary}
                    />
                  </Pressable>
                </View>

                <Text style={styles.label}>Confirm Password</Text>
                <TextInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter password"
                  placeholderTextColor={theme.colors.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  style={styles.input}
                />

                {error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable
                  onPress={handleRegister}
                  disabled={busy}
                  style={[styles.submitBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitText}>Create Account</Text>
                  )}
                </Pressable>
              </View>
            ) : (
              <View style={styles.form}>
                <Text style={styles.label}>Email or Username</Text>
                <TextInput
                  value={identifier}
                  onChangeText={setIdentifier}
                  placeholder="you@example.com or ayush_kumar"
                  placeholderTextColor={theme.colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />

                <Text style={styles.label}>Password</Text>
                <View style={styles.passwordRow}>
                  <TextInput
                    value={loginPassword}
                    onChangeText={setLoginPassword}
                    placeholder="Your password"
                    placeholderTextColor={theme.colors.textMuted}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    style={[styles.input, { flex: 1, borderWidth: 0 }]}
                  />
                  <Pressable onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn}>
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={18}
                      color={theme.colors.textSecondary}
                    />
                  </Pressable>
                </View>

                {error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable
                  onPress={handleLogin}
                  disabled={busy}
                  style={[styles.submitBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.submitText}>Sign In</Text>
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
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    backgroundColor: '#13131B',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    padding: 20,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: { color: '#FFF', fontSize: 18, fontWeight: '800' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#0B0B0F',
    borderRadius: 14,
    padding: 4,
    marginBottom: 14,
  },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabBtnActive: { backgroundColor: theme.colors.accent },
  tabText: { color: theme.colors.textSecondary, fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#FFF' },
  form: { gap: 10 },
  label: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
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
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171722',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    overflow: 'hidden',
  },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  errorText: {
    color: '#FCA5A5',
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    padding: 10,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '600',
  },
  submitBtn: {
    backgroundColor: theme.colors.accent,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 6,
  },
  submitText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
});
