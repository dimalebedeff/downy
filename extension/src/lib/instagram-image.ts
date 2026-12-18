/**
 * Instagram показывает на странице ужатую картинку, а полную держит рядом,
 * в данных страницы. Размер зашит в подписанный адрес: поменять его руками
 * нельзя, зато можно взять готовый адрес той же картинки покрупнее.
 */

interface ImageSize {
  file: string;
  /** Ширина из адреса; нет ограничения — Infinity */
  width: number;
  cropped: boolean;
}

function parse(url: string): ImageSize | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname)) return null;
  const file = u.pathname.split('/').pop();
  if (!file) return null;
  const stp = u.searchParams.get('stp') ?? '';
  const size = stp.match(/(?:^|_)[ps](\d+)x\d+/);
  return { file, width: size ? Number(size[1]) : Infinity, cropped: /(?:^|_)c\d/.test(stp) };
}

/** Картинка ужата или обрезана — есть смысл искать покрупнее */
export function isReducedImage(url: string): boolean {
  const p = parse(url);
  return p != null && (p.cropped || p.width !== Infinity);
}

/** Самый крупный необрезанный адрес той же картинки в тексте страницы */
export function largestSameImage(text: string, url: string): string | null {
  const own = parse(url);
  if (!own) return null;
  let best: string | null = null;
  let bestWidth = own.cropped ? 0 : own.width;
  for (const m of text.matchAll(/"(https:[^"\s]+)"/g)) {
    if (!m[1].includes(own.file)) continue;
    const candidate = m[1].replace(/\\\//g, '/').replace(/\\u0026/gi, '&').replace(/&amp;/g, '&');
    const p = parse(candidate);
    if (!p || p.file !== own.file || p.cropped || p.width <= bestWidth) continue;
    best = candidate;
    bestWidth = p.width;
  }
  return best;
}
