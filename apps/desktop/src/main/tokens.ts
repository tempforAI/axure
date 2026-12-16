import fs from 'node:fs';
import path from 'node:path';
import type { StoredTokens } from '../shared/ipc';
import { writeFileAtomic } from './store';

export interface Encryptor {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(data: Buffer): string;
  /** Linux only: 'basic_text' means no real keyring, so we refuse to persist. */
  getSelectedStorageBackend?(): string;
}

export function validTokens(v: unknown): v is StoredTokens {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.accessToken === 'string' &&
    typeof o.refreshToken === 'string' &&
    o.accessToken.length > 0 &&
    o.accessToken.length < 16384 &&
    o.refreshToken.length > 0 &&
    o.refreshToken.length < 16384 &&
    typeof o.expiresIn === 'number'
  );
}

/**
 * Sign-in tokens, encrypted with the OS keychain via Electron safeStorage. When no real encryption is
 * available (e.g. Linux without a keyring) tokens live in memory only and the user signs in again
 * after a restart; they are never written in plain text.
 */
export class TokenVault {
  private file: string;
  private memory: StoredTokens | null = null;

  constructor(dir: string, private enc: Encryptor) {
    this.file = path.join(dir, 'auth.bin');
  }

  canPersist(): boolean {
    try {
      if (!this.enc.isEncryptionAvailable()) return false;
      if (process.platform === 'linux' && this.enc.getSelectedStorageBackend?.() === 'basic_text') return false;
      return true;
    } catch {
      return false;
    }
  }

  get(): StoredTokens | null {
    if (this.memory) return { ...this.memory };
    if (!this.canPersist() || !fs.existsSync(this.file)) return null;
    try {
      const parsed = JSON.parse(this.enc.decryptString(fs.readFileSync(this.file))) as unknown;
      if (validTokens(parsed)) {
        this.memory = parsed;
        return { ...parsed };
      }
    } catch {
      /* unreadable (other user / keychain reset): treat as signed out */
    }
    return null;
  }

  set(tokens: StoredTokens | null): void {
    if (tokens === null) {
      this.memory = null;
      try {
        fs.rmSync(this.file, { force: true });
      } catch {
        /* ignore */
      }
      return;
    }
    if (!validTokens(tokens)) throw new Error('Invalid tokens');
    this.memory = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresIn: tokens.expiresIn };
    if (this.canPersist()) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      writeFileAtomic(this.file, this.enc.encryptString(JSON.stringify(this.memory)), 0o600);
    }
  }
}
