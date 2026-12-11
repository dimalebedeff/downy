// Превью карточки: из чего выбирать и в каком порядке.

import type { MediaItem } from './types';

/**
 * Кандидаты на превью по очереди показа. Настоящая обложка (http: poster,
 * og:image) идёт впереди нашего стопкадра (data:): на ютубе плеер без poster
 * давал кадр вместо обложки. Но стопкадр не выбрасываем — один CDN отдаёт
 * обложку только с Referer своего сайта, попапу она отвечает 403.
 */
export function thumbCandidates(...cands: (string | undefined)[]): string[] {
  const all = cands.filter((u): u is string => Boolean(u));
  const ordered = [...all.filter((u) => u.startsWith('http')), ...all.filter((u) => !u.startsWith('http'))];
  return [...new Set(ordered)];
}

/**
 * Откуда ffmpeg снимет кадр. У мастер-плейлиста — с самого лёгкого варианта:
 * вложенный плейлист ffmpeg запрашивает с Range, а один CDN на это врёт
 * в Content-Range, и плейлист обрывается посреди имени сегмента. Заодно
 * лёгкий вариант быстрее отдаёт первый кадр.
 */
export function thumbSource(item: MediaItem): { url: string; hls: boolean } {
  if (item.kind !== 'hls') return { url: item.url, hls: false };
  const lightest = item.variants
    ?.slice()
    .sort((a, b) => (a.bandwidth ?? Infinity) - (b.bandwidth ?? Infinity))[0];
  return { url: lightest?.url ?? item.url, hls: true };
}
