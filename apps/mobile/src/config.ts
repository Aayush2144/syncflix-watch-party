import { Platform } from 'react-native';

const DEFAULT_DEV_PORT = 4000;

export function getApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/+$/, '');

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const port = window.location.port;
    if (port === '8081' || port === '19006') {
      const host = window.location.hostname || 'localhost';
      const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
      return `${proto}//${host}:${DEFAULT_DEV_PORT}`;
    }
    return window.location.origin;
  }

  // Android emulator maps 10.0.2.2 to host machine localhost
  if (Platform.OS === 'android') {
    return `http://10.0.2.2:${DEFAULT_DEV_PORT}`;
  }

  return `http://localhost:${DEFAULT_DEV_PORT}`;
}

export function getWsBaseUrl(): string {
  const api = getApiBaseUrl();
  return api.replace(/^http/, 'ws') + '/ws';
}
