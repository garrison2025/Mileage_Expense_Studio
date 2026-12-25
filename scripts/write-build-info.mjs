import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

function resolveCommitSha() {
  const fromEnv = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || process.env.COMMIT_SHA;
  if (fromEnv && /^[0-9a-f]{40}$/i.test(fromEnv.trim())) {
    return fromEnv.trim().toLowerCase();
  }
  try {
    const sha = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{40}$/i.test(sha)) return sha.toLowerCase();
  } catch {
    // Fallback below
  }
  throw new Error('Could not resolve 40-character Git commit SHA for dist/build-info.json');
}

const commit = resolveCommitSha();
const payload = {
  commit,
  branch: process.env.CF_PAGES_BRANCH || process.env.GITHUB_REF_NAME || 'main',
  builtAt: new Date().toISOString(),
};

const outPath = path.join('dist', 'build-info.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
console.log(`BUILD-INFO WRITTEN: ${outPath} (${commit.slice(0, 12)})`);
