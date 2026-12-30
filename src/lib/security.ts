import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ALLOWED_LOOPBACK_ORIGINS = new Set([
  'http://localhost:3420',
  'http://127.0.0.1:3420',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.wav',
  '.mp3',
  '.m4a',
]);

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Google API Key', regex: /AIza[0-9A-Za-z_-]{35}/ },
  { label: 'Anthropic API Key', regex: /sk-ant-[0-9A-Za-z_-]{20,}/ },
  { label: 'OpenAI API Key', regex: /sk-(?:proj-)?[0-9A-Za-z]{32,}/ },
  { label: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: 'GitHub PAT', regex: /ghp_[0-9A-Za-z]{36}/ },
];

const IGNORED_SCAN_DIRS = new Set([
  '.git',
  '.next',
  'node_modules',
  'coverage',
  '.venv',
  'data',
  'media',
  'exports',
  'proxies',
]);

export function isLoopbackOriginAllowed(origin: string | null | undefined): boolean {
  if (!origin) {
    return false;
  }
  return ALLOWED_LOOPBACK_ORIGINS.has(origin.trim());
}

export function validateMutatingRequestOrigin(
  req: Request,
): { ok: true } | { ok: false; reason: string } {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return { ok: true };
  }

  const origin = req.headers.get('origin');
  if (isLoopbackOriginAllowed(origin)) {
    return { ok: true };
  }

  const referer = req.headers.get('referer');
  if (referer) {
    try {
      const parsed = new URL(referer);
      if (isLoopbackOriginAllowed(parsed.origin)) {
        return { ok: true };
      }
    } catch {
      return { ok: false, reason: 'Forbidden: invalid or missing loopback Origin.' };
    }
  }

  return { ok: false, reason: 'Forbidden: invalid or missing loopback Origin.' };
}

export function resolveSafePath(baseDir: string, userSubPath: string): string {
  if (userSubPath.includes('\0')) {
    throw new Error('Invalid path: null byte detected.');
  }
  const canonicalBase = path.resolve(baseDir);
  const resolved = path.resolve(canonicalBase, userSubPath);
  const relative = path.relative(canonicalBase, resolved);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Path traversal blocked outside ${canonicalBase}`);
  }
  return resolved;
}

export function assertAllowedMediaExtension(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (!ext || !ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported media extension: ${ext || '(none)'}`);
  }
  return ext;
}

export function sanitizeUuidFilename(originalFilename: string, explicitUuid?: string): string {
  const ext = assertAllowedMediaExtension(originalFilename);
  const id = explicitUuid ?? crypto.randomUUID();
  return `${id}${ext}`;
}

export function validateYoutubeUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid YouTube URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('YouTube URL must use HTTPS.');
  }

  if (!ALLOWED_YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Unsupported YouTube host: ${parsed.hostname}`);
  }

  const videoIdPattern = /^[A-Za-z0-9_-]{6,20}$/;
  if (parsed.hostname.toLowerCase() === 'youtu.be') {
    const slug = parsed.pathname.replace(/^\//, '');
    if (!videoIdPattern.test(slug)) {
      throw new Error('Invalid YouTube video identifier.');
    }
    return parsed.toString();
  }

  if (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/live/')) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const idPart = parts[1] ?? '';
    if (!videoIdPattern.test(idPart)) {
      throw new Error('Invalid YouTube video identifier.');
    }
    return parsed.toString();
  }

  const vParam = parsed.searchParams.get('v') ?? '';
  if (!videoIdPattern.test(vParam)) {
    throw new Error('Invalid YouTube video identifier.');
  }

  return parsed.toString();
}

export interface SecretFinding {
  file: string;
  label: string;
}

export function scanDirectoryForSecrets(rootDir: string): SecretFinding[] {
  const findings: SecretFinding[] = [];

  function walk(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_SCAN_DIRS.has(entry.name)) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx|js|mjs|json|md|py|ps1|css|yml|yaml)$/i.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        for (const pattern of SECRET_PATTERNS) {
          if (pattern.regex.test(content)) {
            findings.push({ file: fullPath, label: pattern.label });
          }
        }
      }
    }
  }

  walk(path.resolve(rootDir));
  return findings;
}
