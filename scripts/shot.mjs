// Headless screenshot of a page (WebGL works via SwiftShader):
//   node scripts/shot.mjs <url> <out.png> [width=1280] [height=800] [waitMs=6000]
// The page gets `waitMs` of virtual time before the capture. Needs a running dev server for localhost URLs.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [url, out, width = '1280', height = '800', wait = '6000'] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node scripts/shot.mjs <url> <out.png> [width] [height] [waitMs]');
  process.exit(2);
}

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const chrome = candidates.find((p) => existsSync(p));
if (!chrome) {
  console.error('No Chrome/Edge found; set CHROME_PATH');
  process.exit(2);
}

const profile = mkdtempSync(join(tmpdir(), 'ws-shot-'));
const res = spawnSync(
  chrome,
  [
    '--headless=new',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--hide-scrollbars',
    '--mute-audio',
    `--window-size=${width},${height}`,
    `--virtual-time-budget=${wait}`,
    `--screenshot=${resolve(out)}`,
    `--user-data-dir=${profile}`,
    url,
  ],
  { encoding: 'utf8', timeout: 120000 },
);
try {
  rmSync(profile, { recursive: true, force: true });
} catch {}
if (!existsSync(resolve(out))) {
  console.error('screenshot failed\n', res.stderr);
  process.exit(1);
}
console.log(`saved ${resolve(out)}`);
