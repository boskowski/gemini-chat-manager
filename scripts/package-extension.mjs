import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { zipSync } from 'fflate';

const rootDir = process.cwd();
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');

if (!existsSync(distDir)) {
  throw new Error('dist/ directory not found. Run "npm run build" first.');
}

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
const manifestPath = resolve(distDir, 'manifest.json');
if (!existsSync(manifestPath)) {
  throw new Error('dist/manifest.json not found.');
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (manifest.manifest_version !== 3) {
  throw new Error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
}
if (manifest.version !== pkg.version) {
  throw new Error(`Version mismatch: manifest.json (${manifest.version}) !== package.json (${pkg.version})`);
}
if (manifest.description.length > 132) {
  throw new Error(`manifest.json description exceeds 132 chars (${manifest.description.length})`);
}

const iconPaths = new Set([
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
]);
for (const relIcon of iconPaths) {
  const absIcon = resolve(distDir, String(relIcon));
  if (!existsSync(absIcon)) {
    throw new Error(`Referenced manifest icon missing in dist/: ${relIcon}`);
  }
}

const FORBIDDEN_PATTERNS = [/\.map$/i, /\.md$/i, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /\.test\./i];
const entries = {};

function collectFiles(dir) {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) {
      collectFiles(abs);
      continue;
    }
    const rel = relative(distDir, abs).split('\\').join('/');
    if (FORBIDDEN_PATTERNS.some((re) => re.test(rel))) {
      throw new Error(`Forbidden file found in dist/: ${rel}`);
    }
    entries[rel] = new Uint8Array(readFileSync(abs));
  }
}

collectFiles(distDir);

const zipBytes = zipSync(entries, { level: 9 });
mkdirSync(releaseDir, { recursive: true });
const outFile = resolve(releaseDir, `chat-manager-for-gemini-v${manifest.version}.zip`);
writeFileSync(outFile, zipBytes);

const entryNames = Object.keys(entries).sort();
console.log(`Packaged ${outFile} (${(zipBytes.length / 1024).toFixed(1)} KiB, ${entryNames.length} files):`);
for (const name of entryNames) {
  console.log(`  - ${name}`);
}
