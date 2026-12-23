import { isTelegramMediaUrl } from './telegram';

interface Size { type: string; w?: number; h?: number }
interface Photo { sizes: Size[] }
interface WebK {
  apiManagerProxy: {
    getMessageByPeer(peer: number, mid: number): { media?: { photo?: Photo } } | undefined;
    getCacheContext(photo: Photo, type: string): { url?: string };
  };
  appDownloadManager: {
    downloadMediaURL(options: { media: Photo; thumb: Size }): Promise<string>;
  };
}

export async function largerKPhoto(
  photo: Photo, preview: string, cached: (type: string) => string | undefined,
  download: (size: Size) => Promise<string>,
): Promise<string | undefined> {
  const area = (s: Size) => (s.w ?? 0) * (s.h ?? 0);
  const sizes = photo.sizes.filter(s => area(s) > 0);
  const current = sizes.find(s => cached(s.type) === preview);
  if (!current) return;
  const best = sizes.reduce((a, b) => area(b) > area(a) ? b : a, current);
  if (best !== current) return cached(best.type) || download(best);
}

async function fromK(img: HTMLImageElement, url: string, signal: AbortSignal) {
  // У каждой плитки альбома свой mid. Ответы и аватарки тоже бывают внутри bubble.
  const item = img.closest<HTMLElement>('.grouped-item[data-mid], .bubble[data-mid]');
  const mid = Number(item?.dataset.mid);
  const peer = Number(item?.closest<HTMLElement>('[data-peer-id]')?.dataset.peerId);
  if (!mid || !peer) return;
  const { apiManagerProxy: api, appDownloadManager } = window as unknown as WebK;
  const photo = api?.getMessageByPeer(peer, mid)?.media?.photo;
  if (!photo?.sizes) return;
  const full = await largerKPhoto(photo, url, type => api.getCacheContext(photo, type)?.url,
    thumb => appDownloadManager.downloadMediaURL({ media: photo, thumb }));
  if (!full?.startsWith('blob:') || !isTelegramMediaUrl(full)) return;
  const response = await fetch(full, { signal });
  if (response.ok) return response.blob();
}

// Web A хранит превью под ключом photo<id>?size=x, а полный снимок без size.
export async function matchingPhotoKey(
  keys: string[], preview: Blob, read: (key: string) => Promise<Blob | undefined>,
) {
  const bytes = new Uint8Array(await preview.arrayBuffer());
  // Не читаем всю историю чатов ради одного клика.
  let match: string | undefined;
  for (const key of keys.filter(k => /^photo\d+\?size=[xm]$/.test(k)).slice(-32).reverse()) {
    const blob = await read(key);
    if (blob?.size !== bytes.length) continue;
    const candidate = new Uint8Array(await blob.arrayBuffer());
    if (!bytes.every((byte, i) => byte === candidate[i])) continue;
    const id = key.split('?')[0];
    if (match && match !== id) return;
    match = id;
  }
  return match;
}

// У фото Web A не сообщает общий размер. Конец JPEG проверяем до передачи помощнику.
export async function readPhotoParts(
  read: (start: number) => Promise<Uint8Array<ArrayBuffer>>, chunk = 512 * 1024,
) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let start = 0; start < 16 * 1024 * 1024; start += chunk) {
    const part = await read(start);
    if (!start && (part[0] !== 255 || part[1] !== 216)) return;
    if (!part.length || part.length > chunk) return;
    const prev = part.length === 1 ? parts.at(-1)?.at(-1) : part.at(-2);
    parts.push(part);
    if (prev === 255 && part.at(-1) === 217) return new Blob(parts, { type: 'image/jpeg' });
    if (part.length < chunk) return;
  }
}

async function fromA(preview: Blob, signal: AbortSignal) {
  const slot = Number(new URL(location.href).searchParams.get('account'));
  const name = slot ? 'tt-media_' + slot : 'tt-media';
  if (!await caches.has(name)) return;
  const cache = await caches.open(name);
  const keys = (await cache.keys()).filter(req => req.url.startsWith(location.origin + '/photo'))
    .map(req => decodeURIComponent(new URL(req.url).pathname.slice(1)));
  const read = async (key: string) => {
    signal.throwIfAborted();
    return (await cache.match(location.origin + '/' + encodeURIComponent(key)))?.blob();
  };
  const id = await matchingPhotoKey(keys, preview, read);
  if (!id) return;
  const cached = await read(id);
  if (cached) return cached;
  const url = new URL('./progressive/' + id, location.href);
  if (slot) url.searchParams.set('account', String(slot));
  return readPhotoParts(async start => {
    const res = await fetch(url, { signal, headers: { Range: 'bytes=' + start + '-' } });
    if (res.status !== 206 || !res.headers.get('Content-Range')?.startsWith('bytes ' + start + '-')) {
      throw new Error('Telegram не отдал часть фото');
    }
    return new Uint8Array(await res.arrayBuffer());
  });
}

export async function chatPhoto(url: string, preview: Blob): Promise<Blob> {
  const isK = location.pathname.startsWith('/k/');
  const selector = isK ? '.bubble[data-mid] img.media-photo' : '.media-inner img.full-media';
  const img = Array.from(document.querySelectorAll<HTMLImageElement>(selector))
    .find(el => (el.currentSrc || el.src) === url);
  if (!img || !img.naturalWidth) return preview;
  const area = img.naturalWidth * img.naturalHeight;
  const signal = AbortSignal.timeout(12000);
  try {
    const request = isK ? fromK(img, url, signal) : fromA(preview, signal);
    const full = await Promise.race([request, new Promise<undefined>(resolve =>
      signal.addEventListener('abort', () => resolve(undefined), { once: true }))]);
    if (full) {
      const bitmap = await createImageBitmap(full);
      const larger = bitmap.width * bitmap.height > area;
      bitmap.close();
      if (larger) return full;
    }
  } catch {
    // Версия клиента, кэш или сеть изменились. Превью уже в памяти.
  }
  return preview;
}
