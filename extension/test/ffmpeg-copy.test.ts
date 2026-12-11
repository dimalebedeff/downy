import { describe, expect, it } from 'vitest';
import { ffmpegCopyArgs } from '../../shared/ffmpeg-copy';

const M3U8 = 'https://cdn.example/v/index.m3u8?h=1';
const MP4 = 'https://cdn.example/v/file.mp4';

describe('ffmpegCopyArgs', () => {
  it('HLS: плейлист без Range — CDN врёт в Content-Range и ffmpeg читает полплейлиста', () => {
    const args = ffmpegCopyArgs({ url: M3U8, hls: true }, 'out.mp4', 'both');
    const i = args.indexOf('-i');
    expect(args.slice(0, i)).toEqual(expect.arrayContaining(['-seekable', '0']));
    expect(args[i + 1]).toBe(M3U8);
  });

  it('прямой файл остаётся seekable: отрезок читается по http range', () => {
    const args = ffmpegCopyArgs({ url: MP4 }, 'out.mp4', 'both');
    expect(args).not.toContain('-seekable');
  });

  it('отрезок: -ss до входа, -t — длина отрезка', () => {
    const args = ffmpegCopyArgs({ url: M3U8, hls: true, cut: { fromSec: 3, toSec: 214 } }, 'out.mp4', 'both');
    const i = args.indexOf('-i');
    expect(args.slice(0, i).join(' ')).toContain('-ss 3');
    expect(args.slice(i).join(' ')).toContain('-t 211');
  });

  it('отрезок: всё до точки входа выбрасывается, а не прячется меткой времени', () => {
    // Копия без перекодирования начинается с ключевого кадра ДО -ss: на
    // одном сайте с 00:03 в файл ехало всё трёхсекундное интро без звука
    const args = ffmpegCopyArgs({ url: M3U8, hls: true, cut: { fromSec: 3 } }, 'out.mp4', 'both');
    const i = args.indexOf('-i');
    expect(args.slice(i).join(' ')).toContain('-ss 0');
  });

  it('без начала отрезка обрезать нечего', () => {
    const args = ffmpegCopyArgs({ url: M3U8, hls: true, cut: { toSec: 60 } }, 'out.mp4', 'both');
    expect(args).not.toContain('-ss');
  });

  it('заголовки и выбор дорожки', () => {
    const args = ffmpegCopyArgs(
      { url: MP4, headers: { userAgent: 'UA', referer: 'https://site/' } },
      'out.m4a',
      'audio',
    );
    expect(args.join(' ')).toContain('-user_agent UA -referer https://site/');
    expect(args.join(' ')).toContain('-map 0:a');
    expect(args.at(-1)).toBe('out.m4a');
  });
});
