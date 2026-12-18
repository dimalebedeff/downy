import { describe, expect, it } from 'vitest';
import { qualityOptions } from '../src/lib/ytdlp-formats';
import { qualityHeight, ytdlpCommonArgs, ytdlpFormatArgs } from '../../shared/ytdlp';
import { variantLabel } from '../src/lib/m3u8';
import type { ProbeFormat } from '../../shared/protocol';

const MB = 1024 * 1024;

function video(height: number, over: Partial<ProbeFormat> = {}): ProbeFormat {
  return { height, hasVideo: true, hasAudio: false, ...over };
}

function audio(sizeBytes?: number): ProbeFormat {
  return { hasVideo: false, hasAudio: true, sizeBytes };
}

describe('qualityOptions', () => {
  it('схлопывает форматы по высоте, сортирует по убыванию', () => {
    const opts = qualityOptions([video(720), video(1080), video(720), video(360)]);
    expect(opts.map((o) => o.maxHeight)).toEqual([1080, 720, 360]);
    expect(opts.map((o) => o.label)).toEqual(['1080p', '720p', '360p']);
  });

  it('оценка веса: лучший видеоформат высоты + лучшее аудио', () => {
    const opts = qualityOptions([
      video(1080, { sizeBytes: 300 * MB }),
      video(1080, { sizeBytes: 200 * MB }),
      video(720, { sizeBytes: 100 * MB }),
      audio(50 * MB),
      audio(30 * MB),
    ]);
    expect(opts[0].label).toBe('1080p · ~350,0 МБ');
    expect(opts[1].label).toBe('720p · ~150,0 МБ');
  });

  it('муксованный формат (видео+звук) не добавляет аудио к весу', () => {
    const opts = qualityOptions([video(480, { hasAudio: true, sizeBytes: 80 * MB }), audio(50 * MB)]);
    expect(opts[0].label).toBe('480p · ~80,0 МБ');
  });

  it('60fps попадает в метку, дробный fps округляется', () => {
    const opts = qualityOptions([
      video(1080, { fps: 59.94 }),
      video(1080, { fps: 30 }),
      video(720, { fps: 25 }),
    ]);
    expect(opts[0].label).toBe('1080p60');
    expect(opts[1].label).toBe('720p');
  });

  it('без размера — метка без веса', () => {
    const opts = qualityOptions([video(720), audio(50 * MB)]);
    expect(opts[0].label).toBe('720p');
  });

  it('аудио-форматы и форматы без высоты не создают пунктов', () => {
    expect(qualityOptions([audio(50 * MB), { hasVideo: true, hasAudio: false }])).toEqual([]);
    expect(qualityOptions([])).toEqual([]);
  });
});

describe('качество меряем по короткой стороне', () => {
  it('вертикальный ролик 1080×1920 — это 1080p, как и горизонтальный', () => {
    expect(qualityHeight(1080, 1920)).toBe(1080);
    expect(qualityHeight(1920, 1080)).toBe(1080);
  });

  it('известна одна сторона — берём её, ничего — ничего', () => {
    expect(qualityHeight(null, 720)).toBe(720);
    expect(qualityHeight(undefined, null)).toBeUndefined();
  });

  it('потолок не режет вертикальное видео по высоте', () => {
    const args = ytdlpFormatArgs('both', 1080);
    expect(args.join(' ')).not.toContain('height<=');
    expect(args.slice(-2)).toEqual(['-S', 'res:1080']);
  });

  it('без потолка и для звука ограничения нет', () => {
    expect(ytdlpFormatArgs('both')).not.toContain('-S');
    expect(ytdlpFormatArgs('audio', 1080)).not.toContain('-S');
  });

  it('подписи HLS-вариантов считают так же', () => {
    expect(variantLabel('1080x1920')).toBe('1080p');
    expect(variantLabel('1920x1080')).toBe('1080p');
  });
});

describe('ytdlpCommonArgs', () => {
  it('без поддержки флага отдаёт только базовое', () => {
    // Неизвестный флаг для yt-dlp — это exit 2, то есть разом мёртвые
    // разведка и загрузка. Не нашли в справке — не передаём
    const args = ytdlpCommonArgs('C:\нет\такого\yt-dlp.exe');
    expect(args).toEqual(['--newline', '--encoding', 'utf-8']);
  });

  it('решение кешируется: справку спрашиваем один раз на путь', () => {
    const first = ytdlpCommonArgs('C:\нет\такого\yt-dlp.exe');
    const second = ytdlpCommonArgs('C:\нет\такого\yt-dlp.exe');
    expect(second).toBe(first);
  });
});
