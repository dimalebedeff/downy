import { describe, expect, it, vi } from 'vitest';
import { largerKPhoto, readPhotoParts, matchingPhotoKey } from '../src/lib/telegram-photo';

const preview = 'blob:https://web.telegram.org/small';
const small = { type: 'm', w: 320, h: 240 };
const big = { type: 'y', w: 1600, h: 1200 };
const photo = { sizes: [small, big, { type: 'i' }, { type: 'x', w: 800, h: 600 }] };

describe('Фото Telegram из чата', () => {
  it('Web K запрашивает самый большой размер именно выбранного снимка', async () => {
    const download = vi.fn(async () => 'blob:https://web.telegram.org/large');
    await largerKPhoto(photo, preview, type => type === 'm' ? preview : undefined, download);
    expect(download).toHaveBeenCalledExactlyOnceWith(big);
  });

  it('не качает соседнее фото альбома или уже открытый максимум', async () => {
    const download = vi.fn();
    for (const match of ['y', 'unknown']) {
      await largerKPhoto(photo, preview, type => type === match ? preview : undefined, download);
    }
    expect(download).not.toHaveBeenCalled();
  });

  it('Web A сверяет байты, а не только размер миниатюры', async () => {
    const cache = new Map([['photo123?size=x', 'abc'], ['photo456?size=x', 'abd']]);
    const key = await matchingPhotoKey([...cache.keys()], new Blob(['abc']),
      async k => new Blob([cache.get(k)!]));
    expect(key).toBe('photo123');
  });

  it('не угадывает снимок по одинаковым превью двух разных фото', async () => {
    const blob = new Blob(['abc']);
    expect(await matchingPhotoKey(['photo1?size=x', 'photo2?size=x'], blob, async () => blob))
      .toBeUndefined();
  });

  it('склеивает части JPEG и отбрасывает обрыв', async () => {
    const first = new Uint8Array([255, 216, 1, 2]);
    const last = new Uint8Array([255, 217]);
    const blob = await readPhotoParts(async start => start ? last : first, 4);
    expect(blob?.size).toBe(6);
    expect(await readPhotoParts(async () => first.slice(0, 3), 4)).toBeUndefined();
  });
});
