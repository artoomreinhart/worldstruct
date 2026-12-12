// Vite plugin: lets the game ask the Arnis world generator (https://github.com/louis-e/arnis, Apache-2.0)
// on this machine to build a real place, and hands the resulting Minecraft world back to the browser,
// which converts it (src/earth/arnis.ts). Arnis is downloaded into .cache/arnis on first use.
//
//   GET  /api/arnis/status                        -> { available, installed, version }
//   POST /api/arnis/generate { lat, lon, size, scale } -> { id, meta, regions: [file names] }
//   GET  /api/arnis/world/<id>/<region file>      -> the bytes
//
// Only present while `npm run dev` / `npm run preview` runs: a static build has no generator behind it.

import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Plugin } from 'vite';

const VERSION = 'v3.5.0';
const ASSET = process.platform === 'win32' ? 'arnis-windows.exe' : process.platform === 'darwin' ? 'arnis-mac-universal.tar.gz' : 'arnis-linux.tar.gz';
const HOME = resolve('.cache/arnis');
const BINARY = join(HOME, process.platform === 'win32' ? 'arnis-windows.exe' : process.platform === 'darwin' ? 'arnis-mac-universal' : 'arnis-linux');
const WORLDS = join(HOME, 'worlds');
/** Relief (in blocks) the game's height scale can follow one block per metre; taller land is flattened to fit. */
const MAX_RELIEF = 16;

let installing: Promise<void> | null = null;
function install(): Promise<void> {
  if (existsSync(BINARY)) return Promise.resolve();
  installing ??= (async () => {
    mkdirSync(HOME, { recursive: true });
    const url = `https://github.com/louis-e/arnis/releases/download/${VERSION}/${ASSET}`;
    console.log(`[arnis] downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Could not download Arnis (${res.status}).`);
    const target = join(HOME, ASSET);
    await pipeline(Readable.fromWeb(res.body as any), createWriteStream(target + '.part'));
    renameSync(target + '.part', target);
    if (ASSET.endsWith('.tar.gz')) {
      await new Promise<void>((done, fail) => {
        const tar = spawn('tar', ['-xzf', target, '-C', HOME]);
        tar.on('error', fail);
        tar.on('exit', (code) => (code === 0 ? done() : fail(new Error('Could not unpack Arnis.'))));
      });
    }
    if (!existsSync(BINARY)) throw new Error('Arnis was downloaded but its program was not found.');
  })().finally(() => (installing = null));
  return installing;
}

function run(args: string[]): Promise<string> {
  return new Promise((done, fail) => {
    let out = '';
    const child = spawn(BINARY, args, { windowsHide: true });
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      fail(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) done(out);
      else fail(new Error(`Arnis stopped with an error:\n${out.split('\n').slice(-6).join('\n')}`));
    });
  });
}

/** The world folder Arnis made inside `dir` (it picks the name), or null. */
function worldIn(dir: string): string | null {
  if (!existsSync(dir)) return null;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory() && existsSync(join(p, 'metadata.json')) && existsSync(join(p, 'region'))) return p;
  }
  return null;
}

let busy: Promise<unknown> = Promise.resolve();

async function generate(lat: number, lon: number, size: number, scale: number): Promise<{ id: string; meta: unknown; regions: string[] }> {
  const id = `${lat.toFixed(5)}_${lon.toFixed(5)}_${size}_${scale}_L2`.replace(/-/g, 'm');
  const dir = join(WORLDS, id);
  let world = worldIn(dir);
  if (!world) {
    await install();
    const metres = size / scale;
    const dLat = metres / 2 / 111_320;
    const dLon = dLat / Math.cos((lat * Math.PI) / 180);
    const bbox = `${lat - dLat},${lon - dLon},${lat + dLat},${lon + dLon}`;
    // Where a region publishes airborne laser scans (much of the USA and western Europe), Arnis measures
    // building heights, roof shapes, trees and gardens from them instead of guessing. The cap keeps a
    // large area from downloading gigabytes; past it Arnis carries on without the scans. (Its garden
    // detail is left off: on country plots it reads bare ground as paving and greys out whole yards.)
    const args = ['--bbox', bbox, '--output-dir', dir, '--scale', String(scale), '--map-item', 'false', '--lidar', 'true', '--lidar-max-mb', '400', '--garden-detail', 'false'];
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    console.log(`[arnis] generating ${bbox} at ${scale} blocks/m`);
    let log = await run(args);
    // land that rises further than the game's height scale reaches is generated again, flattened to fit
    const relief = Number(/elevation:\s*([\d.]+)\s*m range/i.exec(log)?.[1]) * scale;
    if (relief > MAX_RELIEF) {
      console.log(`[arnis] ${relief.toFixed(0)} blocks of relief: flattening to ${MAX_RELIEF}`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      log = await run([...args, '--height-multiplier', (MAX_RELIEF / relief).toFixed(4)]);
    }
    world = worldIn(dir);
    if (!world) throw new Error(`Arnis finished without writing a world.\n${log.split('\n').slice(-6).join('\n')}`);
  }
  const meta = JSON.parse(readFileSync(join(world, 'metadata.json'), 'utf8'));
  const regions = readdirSync(join(world, 'region')).filter((f) => /^r\.-?\d+\.-?\d+\.mca$/.test(f));
  return { id, meta, regions };
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function body(req: IncomingMessage): Promise<string> {
  return new Promise((done, fail) => {
    let text = '';
    req.on('data', (d) => {
      text += d;
      if (text.length > 4096) req.destroy();
    });
    req.on('end', () => done(text));
    req.on('error', fail);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
  const url = (req.url ?? '').split('?')[0];
  if (url === '/status') return json(res, 200, { available: true, installed: existsSync(BINARY), version: VERSION });
  if (url === '/generate' && req.method === 'POST') {
    try {
      const q = JSON.parse(await body(req)) as Record<string, unknown>;
      const lat = Number(q.lat);
      const lon = Number(q.lon);
      const size = Math.round(Number(q.size));
      const scale = Number(q.scale);
      if (!(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180) || !(size >= 64 && size <= 1024) || !(scale === 1 || scale === 0.5 || scale === 0.25)) {
        return json(res, 400, { error: 'Bad request.' });
      }
      // one generation at a time: Arnis uses every core it finds
      const job = busy.then(() => generate(lat, lon, size, scale));
      busy = job.catch(() => {});
      return json(res, 200, await job);
    } catch (err) {
      console.error('[arnis]', err);
      return json(res, 500, { error: (err as Error)?.message ?? String(err) });
    }
  }
  const m = /^\/world\/([\w.]+)\/(r\.-?\d+\.-?\d+\.mca)$/.exec(url);
  if (m) {
    const world = worldIn(join(WORLDS, m[1]));
    const file = world ? join(world, 'region', m[2]) : '';
    if (!file || !existsSync(file)) return json(res, 404, { error: 'No such file.' });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(statSync(file).size));
    createReadStream(file).pipe(res);
    return;
  }
  next();
}

export function arnisBridge(): Plugin {
  const mount = (server: { middlewares: { use(path: string, fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void): void } }): void => {
    server.middlewares.use('/api/arnis', (req, res, next) => void handle(req, res, next));
  };
  return { name: 'worldstruct-arnis', configureServer: mount, configurePreviewServer: mount };
}
