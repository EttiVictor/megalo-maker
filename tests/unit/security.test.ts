import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  assertAllowedMediaExtension,
  isLoopbackOriginAllowed,
  resolveSafePath,
  sanitizeUuidFilename,
  scanDirectoryForSecrets,
  validateMutatingRequestOrigin,
  validateYoutubeUrl,
} from '@/lib/security';

describe('security utilities', () => {
  describe('isLoopbackOriginAllowed & validateMutatingRequestOrigin', () => {
    it('accepts localhost and 127.0.0.1 origins on port 3000', () => {
      expect(isLoopbackOriginAllowed('http://localhost:3000')).toBe(true);
      expect(isLoopbackOriginAllowed('http://127.0.0.1:3000')).toBe(true);
    });

    it('rejects external, null, or malformed origins', () => {
      expect(isLoopbackOriginAllowed(null)).toBe(false);
      expect(isLoopbackOriginAllowed('')).toBe(false);
      expect(isLoopbackOriginAllowed('https://evil.example.com')).toBe(false);
      expect(isLoopbackOriginAllowed('http://localhost:3000.evil.com')).toBe(false);
      expect(isLoopbackOriginAllowed('http://0.0.0.0:3000')).toBe(false);
    });

    it('allows GET and HEAD requests without Origin header', () => {
      const getReq = new Request('http://127.0.0.1:3000/api/mind', { method: 'GET' });
      const headReq = new Request('http://127.0.0.1:3000/api/mind', { method: 'HEAD' });
      expect(validateMutatingRequestOrigin(getReq)).toEqual({ ok: true });
      expect(validateMutatingRequestOrigin(headReq)).toEqual({ ok: true });
    });

    it('blocks POST/PUT/DELETE requests missing a valid loopback Origin or Referer', () => {
      const badPost = new Request('http://127.0.0.1:3000/api/mind', {
        method: 'POST',
        headers: { origin: 'https://attacker.site' },
      });
      expect(validateMutatingRequestOrigin(badPost)).toEqual({
        ok: false,
        reason: 'Forbidden: invalid or missing loopback Origin.',
      });

      const missingHeader = new Request('http://127.0.0.1:3000/api/mind', {
        method: 'DELETE',
      });
      expect(validateMutatingRequestOrigin(missingHeader).ok).toBe(false);
    });

    it('accepts mutating requests with valid Origin or fallback loopback Referer', () => {
      const validOrigin = new Request('http://127.0.0.1:3000/api/mind', {
        method: 'POST',
        headers: { origin: 'http://127.0.0.1:3000' },
      });
      expect(validateMutatingRequestOrigin(validOrigin)).toEqual({ ok: true });

      const validReferer = new Request('http://localhost:3000/api/mind', {
        method: 'PUT',
        headers: { referer: 'http://localhost:3000/mind' },
      });
      expect(validateMutatingRequestOrigin(validReferer)).toEqual({ ok: true });

      const malformedReferer = new Request('http://localhost:3000/api/mind', {
        method: 'PATCH',
        headers: { referer: ':::not-a-url:::' },
      });
      expect(validateMutatingRequestOrigin(malformedReferer).ok).toBe(false);

      const externalValidReferer = new Request('http://localhost:3000/api/mind', {
        method: 'PATCH',
        headers: { referer: 'https://evil.example.com/page' },
      });
      expect(validateMutatingRequestOrigin(externalValidReferer).ok).toBe(false);
    });
  });

  describe('resolveSafePath', () => {
    const baseDir = path.resolve(os.tmpdir(), 'megalo-safe-root');

    it('resolves valid relative child paths inside baseDir', () => {
      const resolved = resolveSafePath(baseDir, 'clips/video-01.mp4');
      expect(resolved.startsWith(baseDir)).toBe(true);
      expect(resolved).toBe(path.resolve(baseDir, 'clips/video-01.mp4'));
    });

    it('allows exact baseDir resolution when subpath is "."', () => {
      expect(resolveSafePath(baseDir, '.')).toBe(baseDir);
    });

    it('throws on path traversal attempts escaping baseDir', () => {
      expect(() => resolveSafePath(baseDir, '../../Windows/System32/cmd.exe')).toThrow(
        /Path traversal blocked/,
      );
      expect(() => resolveSafePath(baseDir, '..\\megalo-safe-root-sibling\\secret.txt')).toThrow(
        /Path traversal blocked/,
      );
    });

    it('throws on null byte injection', () => {
      expect(() => resolveSafePath(baseDir, 'clip\0.mp4')).toThrow(/Invalid path/);
    });
  });

  describe('assertAllowedMediaExtension & sanitizeUuidFilename', () => {
    it('allows whitelisted video and audio extensions case-insensitively', () => {
      expect(assertAllowedMediaExtension('My Raw Clip.MP4')).toBe('.mp4');
      expect(assertAllowedMediaExtension('podcast.mov')).toBe('.mov');
      expect(assertAllowedMediaExtension('stream.mkv')).toBe('.mkv');
      expect(assertAllowedMediaExtension('voice.wav')).toBe('.wav');
    });

    it('rejects executable or unsupported extensions', () => {
      expect(() => assertAllowedMediaExtension('payload.exe')).toThrow(/Unsupported media extension/);
      expect(() => assertAllowedMediaExtension('script.ps1')).toThrow(/Unsupported media extension/);
      expect(() => assertAllowedMediaExtension('noext')).toThrow(/Unsupported media extension/);
    });

    it('generates UUID-based safe filenames preserving only validated extension', () => {
      const safe = sanitizeUuidFilename('../../bad name; rm -rf.MOV', '123e4567-e89b-12d3-a456-426614174000');
      expect(safe).toBe('123e4567-e89b-12d3-a456-426614174000.mov');

      const autoUuid = sanitizeUuidFilename('clean.mp4');
      expect(autoUuid).toMatch(/^[0-9a-f-]{36}\.mp4$/);
    });
  });

  describe('validateYoutubeUrl', () => {
    it('accepts canonical YouTube watch, live, and shorts URLs', () => {
      expect(validateYoutubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      );
      expect(validateYoutubeUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
        'https://youtu.be/dQw4w9WgXcQ',
      );
      expect(validateYoutubeUrl('https://youtube.com/shorts/abc123XYZ_-')).toBe(
        'https://youtube.com/shorts/abc123XYZ_-',
      );
    });

    it('rejects non-HTTPS, non-YouTube, or shell-flag-like inputs', () => {
      expect(() => validateYoutubeUrl('--exec=calc.exe')).toThrow(/Invalid YouTube URL/);
      expect(() => validateYoutubeUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ')).toThrow(
        /HTTPS/,
      );
      expect(() => validateYoutubeUrl('https://evil-youtube.com/watch?v=123')).toThrow(
        /Unsupported YouTube host/,
      );
      expect(() => validateYoutubeUrl('https://www.youtube.com/watch?v=bad;id')).toThrow(
        /Invalid YouTube video identifier/,
      );
      expect(() => validateYoutubeUrl('https://youtu.be/bad;id')).toThrow(
        /Invalid YouTube video identifier/,
      );
      expect(() => validateYoutubeUrl('https://youtube.com/shorts/bad;id')).toThrow(
        /Invalid YouTube video identifier/,
      );
      expect(() => validateYoutubeUrl('https://youtube.com/shorts/')).toThrow(
        /Invalid YouTube video identifier/,
      );
      expect(() => validateYoutubeUrl('https://www.youtube.com/watch')).toThrow(
        /Invalid YouTube video identifier/,
      );
    });
  });

  describe('scanDirectoryForSecrets', () => {
    it('passes cleanly on safe files and detects leaked secret patterns', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megalo-secret-scan-'));
      try {
        fs.writeFileSync(path.join(tmpDir, 'clean.ts'), 'export const x = 42;\n');
        expect(scanDirectoryForSecrets(tmpDir)).toEqual([]);

        const fakeGoogleKey = ['AIza', 'SyD1234567890abcdefghijklmnopqrstuv'].join('');
        fs.writeFileSync(path.join(tmpDir, 'leaked.ts'), `const k = "${fakeGoogleKey}";\n`);
        const findings = scanDirectoryForSecrets(tmpDir);
        expect(findings.length).toBe(1);
        expect(findings[0]?.file).toContain('leaked.ts');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('verifies the actual project repository contains zero committed secrets', () => {
      const repoRoot = path.resolve(__dirname, '../..');
      const findings = scanDirectoryForSecrets(repoRoot);
      expect(findings).toEqual([]);
    });
  });
});
