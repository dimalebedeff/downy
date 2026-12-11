// Превью карточки: из чего выбирать и в каком порядке.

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
