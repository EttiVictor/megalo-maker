import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface SecretCipher {
  encrypt(plainText: string): Promise<string>;
  decrypt(cipherText: string): Promise<string>;
}

interface StoredSecretsPayload {
  geminiKeyEnc?: string;
  updatedAt?: string;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.length < 10) {
    return '••••';
  }
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

/* v8 ignore start -- OS-level Windows DPAPI PowerShell bridge tested via injected cipher in unit tests */
export const windowsDpapiCipher: SecretCipher = {
  async encrypt(plainText: string): Promise<string> {
    const b64Input = Buffer.from(plainText, 'utf8').toString('base64');
    const script = [
      'Add-Type -AssemblyName System.Security;',
      `$bytes = [Convert]::FromBase64String('${b64Input}');`,
      '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
      '[Convert]::ToBase64String($enc)',
    ].join(' ');
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], {
      windowsHide: true,
    });
    return stdout.trim();
  },
  async decrypt(cipherText: string): Promise<string> {
    const safeB64 = cipherText.replace(/[^A-Za-z0-9+/=]/g, '');
    const script = [
      'Add-Type -AssemblyName System.Security;',
      `$enc = [Convert]::FromBase64String('${safeB64}');`,
      '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
      '[System.Text.Encoding]::UTF8.GetString($dec)',
    ].join(' ');
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], {
      windowsHide: true,
    });
    return stdout.trim();
  },
};
/* v8 ignore stop */

export interface SecretsStoreOptions {
  storageDir?: string;
  cipher?: SecretCipher;
}

export function createSecretsStore(options: SecretsStoreOptions = {}) {
  const defaultLocalAppData =
    process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const storageDir = options.storageDir ?? path.join(defaultLocalAppData, 'MegaloMaker');
  const cipher = options.cipher ?? windowsDpapiCipher;
  const secretsFile = path.join(storageDir, 'secrets.json');

  function readPayload(): StoredSecretsPayload {
    if (!fs.existsSync(secretsFile)) {
      return {};
    }
    try {
      return JSON.parse(fs.readFileSync(secretsFile, 'utf8')) as StoredSecretsPayload;
    } catch {
      return {};
    }
  }

  function writePayload(payload: StoredSecretsPayload): void {
    fs.mkdirSync(storageDir, { recursive: true });
    fs.writeFileSync(secretsFile, JSON.stringify(payload, null, 2), 'utf8');
  }

  return {
    async hasGeminiApiKey(): Promise<boolean> {
      const payload = readPayload();
      return Boolean(payload.geminiKeyEnc);
    },

    async getGeminiApiKey(): Promise<string | null> {
      const payload = readPayload();
      if (!payload.geminiKeyEnc) {
        return null;
      }
      try {
        const plain = await cipher.decrypt(payload.geminiKeyEnc);
        return plain || null;
      } catch {
        return null;
      }
    },

    async getMaskedGeminiApiKey(): Promise<string> {
      const key = await this.getGeminiApiKey();
      return key ? maskApiKey(key) : '';
    },

    async setGeminiApiKey(rawKey: string): Promise<void> {
      const trimmed = rawKey.trim();
      if (!trimmed) {
        throw new Error('API key cannot be empty.');
      }
      const encrypted = await cipher.encrypt(trimmed);
      writePayload({
        geminiKeyEnc: encrypted,
        updatedAt: new Date().toISOString(),
      });
    },

    async clearGeminiApiKey(): Promise<void> {
      writePayload({});
    },
  };
}

export const defaultSecretsStore = createSecretsStore();
