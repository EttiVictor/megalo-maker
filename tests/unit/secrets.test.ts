import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSecretsStore, maskApiKey } from '@/lib/secrets';

describe('secrets store', () => {
  it('masks API keys safely without revealing sensitive characters', () => {
    expect(maskApiKey('')).toBe('');
    expect(maskApiKey('short')).toBe('••••');
    expect(maskApiKey('AIzaSyExampleKey987654321')).toBe('AIza••••••••4321');
  });

  it('stores, loads, checks, and clears encrypted secrets outside the repo', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megalo-secrets-'));
    try {
      const store = createSecretsStore({
        storageDir: tmpDir,
        cipher: {
          encrypt: async (plain) => Buffer.from(plain, 'utf8').toString('base64'),
          decrypt: async (enc) => Buffer.from(enc, 'base64').toString('utf8'),
        },
      });

      expect(await store.hasGeminiApiKey()).toBe(false);
      expect(await store.getGeminiApiKey()).toBeNull();
      expect(await store.getMaskedGeminiApiKey()).toBe('');

      await store.setGeminiApiKey('  AIzaSySuperSecretKey123456  ');
      expect(await store.hasGeminiApiKey()).toBe(true);
      expect(await store.getGeminiApiKey()).toBe('AIzaSySuperSecretKey123456');
      expect(await store.getMaskedGeminiApiKey()).toBe('AIza••••••••3456');

      // Ensure plaintext key is NOT present on disk
      const rawDisk = fs.readFileSync(path.join(tmpDir, 'secrets.json'), 'utf8');
      expect(rawDisk).not.toContain('AIzaSySuperSecretKey123456');

      await store.clearGeminiApiKey();
      expect(await store.hasGeminiApiKey()).toBe(false);
      expect(await store.getGeminiApiKey()).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects empty key writes and handles corrupted secret files gracefully', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megalo-secrets-bad-'));
    try {
      const store = createSecretsStore({
        storageDir: tmpDir,
        cipher: {
          encrypt: async (plain) => plain,
          decrypt: async () => {
            throw new Error('Decryption failed');
          },
        },
      });

      await expect(store.setGeminiApiKey('   ')).rejects.toThrow(/cannot be empty/);

      fs.writeFileSync(path.join(tmpDir, 'secrets.json'), 'not-valid-json{{{', 'utf8');
      expect(await store.hasGeminiApiKey()).toBe(false);

      fs.writeFileSync(path.join(tmpDir, 'secrets.json'), '{"geminiKeyEnc":"corrupt"}', 'utf8');
      expect(await store.getGeminiApiKey()).toBeNull();

      const emptyDecStore = createSecretsStore({
        storageDir: tmpDir,
        cipher: {
          encrypt: async (p) => p,
          decrypt: async () => '',
        },
      });
      expect(await emptyDecStore.getGeminiApiKey()).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
