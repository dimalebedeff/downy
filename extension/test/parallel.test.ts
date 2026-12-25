import { expect, it } from 'vitest';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { forgetYtdlpArgs, uniquePath, ytdlpCommonArgs } from '../../shared/ytdlp';

it('параллельная загрузка не занимает имя активной или недокачанной', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downy-name-'));
  try {
    const active = path.join(dir, 'video.mp4').toLowerCase();
    fs.writeFileSync(path.join(dir, 'Video (2).mp4.part'), '');
    expect(uniquePath(dir, 'Video.mp4', new Set([active]))).toBe(path.join(dir, 'Video (3).mp4'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it('после перезапуска читаем флаги с диска только для той же сборки', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downy-flags-'));
  try {
    const file = path.join(dir, 'stub.exe');
    fs.writeFileSync(file, '');
    fs.writeFileSync(file + '.flags.json', JSON.stringify({
      key: `1:0:${fs.statSync(file).mtimeMs}`, flags: '--js-runtimes',
    }));
    expect(ytdlpCommonArgs(file)).toContain('--js-runtimes');
    forgetYtdlpArgs();
    fs.appendFileSync(file, 'changed');
    expect(ytdlpCommonArgs(file)).not.toContain('--js-runtimes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const bin = path.resolve('coapp/bin/yt-dlp.exe');
const data = Buffer.alloc(1491621);
for (let i = 0; i < data.length; i++) data[i] = i % 251;

it.skipIf(!fs.existsSync(bin)).each(['ranges', 'ignored', 'wrong', 'truncated'])('parallel %s', async mode => {
  let active = 0, peak = 0;
  const server = createServer((req, res) => {
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
    if (!range || mode === 'ignored') return res.end(data);
    const start = +range[1], end = +range[2];
    peak = Math.max(peak, ++active);
    res.writeHead(206, { 'Content-Range': `bytes ${mode === 'wrong' ? start + 1 : start}-${end}/${data.length}` });
    setTimeout(() => {
      active--;
      res.end(data.subarray(start, mode === 'truncated' ? end : end + 1));
    }, 80);
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downy-parallel-'));
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error();
    const out = path.join(dir, 'test.mp4');
    const proc = spawn(bin, ['--ignore-config', '--plugin-dirs', path.resolve('coapp/plugins'),
      '--use-postprocessor', 'DownyParallel:when=before_dl', '--load-info-json', '-', '-o', out]);
    let log = '';
    proc.stderr.on('data', d => log += d);
    proc.stdout.on('data', d => log += d);
    proc.stdin.on('error', () => {});
    proc.stdin.end(JSON.stringify({id: '123', title: 'test', extractor_key: 'TikTok', extractor: 'TikTok',
      webpage_url: 'https://www.tiktok.com/@a/video/123', formats: [{format_id: 'one', ext: 'mp4',
      url: `http://127.0.0.1:${addr.port}/file.mp4`, filesize: data.length}]}));
    expect(await new Promise(resolve => proc.on('close', resolve)), log).toBe(0);
    expect(fs.readFileSync(out).equals(data), log).toBe(true);
    if (mode === 'ranges') expect(peak, log).toBeGreaterThan(1);
    if (mode !== 'ranges') expect(log).toContain('[DownyParallel] fallback');
    expect(fs.readdirSync(dir)).toEqual(['test.mp4']);
  } finally {
    server.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
}, 30000);
