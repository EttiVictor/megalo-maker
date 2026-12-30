import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { optimize } from 'svgo';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const brandDir = path.join(repoRoot, 'brand-assets');
const siteAssetsDir = path.join(repoRoot, 'site', 'assets');
const publicAssetsDir = path.join(repoRoot, 'public', 'assets');

fs.mkdirSync(brandDir, { recursive: true });
fs.mkdirSync(siteAssetsDir, { recursive: true });
fs.mkdirSync(publicAssetsDir, { recursive: true });

// 1. Optimize raw brand SVG logo -> site/assets & public/assets
const logoRawPath = path.join(brandDir, 'megalo-logo.svg');
const logoRawSvg = fs.readFileSync(logoRawPath, 'utf8');
const optimizedLogo = optimize(logoRawSvg, { multipass: true }).data;
fs.writeFileSync(path.join(siteAssetsDir, 'megalo-logo.svg'), optimizedLogo, 'utf8');
fs.writeFileSync(path.join(publicAssetsDir, 'megalo-logo.svg'), optimizedLogo, 'utf8');

// 2. Optimize vector afternoon sky wallpaper -> AVIF + WebP in site/assets & public/assets
const skySourcePath = path.join(brandDir, 'hero-cloud-source.svg');

const reelPlaceholderSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960">
  <defs>
    <linearGradient id="reelGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1E3A8A"/>
      <stop offset="55%" stop-color="#312E81"/>
      <stop offset="100%" stop-color="#581C87"/>
    </linearGradient>
  </defs>
  <rect width="540" height="960" rx="32" fill="url(#reelGrad)"/>
  <circle cx="270" cy="420" r="88" fill="#93C5FD" fill-opacity="0.32"/>
  <polygon points="250,384 250,456 312,420" fill="#F8FAFC"/>
</svg>`;

const rawReelPath = path.join(brandDir, 'reel-placeholder-source.svg');
fs.writeFileSync(rawReelPath, reelPlaceholderSvg.trim(), 'utf8');

async function buildRasterPair(inputPath, baseName, width, height, avifQuality, webpQuality) {
  const buf = fs.readFileSync(inputPath);
  const avifBuf = await sharp(buf)
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .avif({ quality: avifQuality })
    .toBuffer();
  const webpBuf = await sharp(buf)
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .webp({ quality: webpQuality })
    .toBuffer();

  for (const dir of [siteAssetsDir, publicAssetsDir]) {
    fs.writeFileSync(path.join(dir, `${baseName}.avif`), avifBuf);
    fs.writeFileSync(path.join(dir, `${baseName}.webp`), webpBuf);
  }
}

await buildRasterPair(skySourcePath, 'hero-backdrop', 1600, 900, 68, 82);
await buildRasterPair(rawReelPath, 'reel-placeholder', 540, 960, 62, 76);

console.log('Optimized brand-assets (painterly lo-fi sky + logo) -> site/assets & public/assets.');
