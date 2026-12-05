import path from 'node:path';
import crypto from 'node:crypto';

export interface ServerConfig {
  port: number;
  host: string;
  tokenSecret: string;
  dbPath: string;
  uploadDir: string;
  telegramBotToken?: string;
  tokenTtlMs: number;
  maxUploadBytes: number;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: Number(process.env.PORT ?? 4000),
    host: process.env.HOST ?? '0.0.0.0',
    tokenSecret: process.env.SYNCFLIX_TOKEN_SECRET ?? crypto.randomBytes(32).toString('hex'),
    dbPath: process.env.SYNCFLIX_DB_PATH ?? path.resolve(process.cwd(), 'syncflix.db'),
    uploadDir: process.env.SYNCFLIX_UPLOAD_DIR ?? path.resolve(process.cwd(), 'uploads'),
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    tokenTtlMs: 1000 * 60 * 60 * 24 * 7, // 7 days for dev convenience, short-lived per spec
    maxUploadBytes: 1024 * 1024 * 1024, // 1 GB
    ...overrides,
  };
}
