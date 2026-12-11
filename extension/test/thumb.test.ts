import { describe, expect, it } from 'vitest';
import { thumbCandidates, thumbSource } from '../src/lib/thumb';
import type { MediaItem } from '../src/lib/types';

const HTTP = 'https://cdn.example/cover.jpg';
const DATA = 'data:image/jpeg;base64,AAAA';

describe('thumbCandidates', () => {
  it('настоящая обложка (http) впереди стопкадра (data:)', () => {
    expect(thumbCandidates(DATA, HTTP)).toEqual([HTTP, DATA]);
  });

  it('стопкадр остаётся запасным: обложку CDN может не отдать попапу без Referer', () => {
    expect(thumbCandidates(DATA, undefined, HTTP)).toContain(DATA);
  });

  it('пустые и повторы выкидываются', () => {
    expect(thumbCandidates(undefined, HTTP, '', HTTP)).toEqual([HTTP]);
    expect(thumbCandidates()).toEqual([]);
  });
});

describe('thumbSource', () => {
  const base = { tabId: 1, foundAt: 0 } as const;

  it('мастер HLS: кадр снимаем с самого лёгкого варианта — вложенный плейлист ffmpeg читает с Range и спотыкается', () => {
    const item: MediaItem = {
      ...base,
      url: 'https://cdn/master.m3u8',
      kind: 'hls',
      variants: [
        { url: 'https://cdn/1080.m3u8', bandwidth: 5_000_000, label: '1080p' },
        { url: 'https://cdn/360.m3u8', bandwidth: 600_000, label: '360p' },
        { url: 'https://cdn/720.m3u8', bandwidth: 2_000_000, label: '720p' },
      ],
    };
    expect(thumbSource(item)).toEqual({ url: 'https://cdn/360.m3u8', hls: true });
  });

  it('медиаплейлист HLS — как есть', () => {
    expect(thumbSource({ ...base, url: 'https://cdn/index.m3u8', kind: 'hls' })).toEqual({
      url: 'https://cdn/index.m3u8',
      hls: true,
    });
  });

  it('прямой файл — не HLS', () => {
    expect(thumbSource({ ...base, url: 'https://cdn/v.mp4', kind: 'direct' })).toEqual({
      url: 'https://cdn/v.mp4',
      hls: false,
    });
  });
});
