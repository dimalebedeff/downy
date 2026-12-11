import { describe, expect, it } from 'vitest';
import { thumbCandidates } from '../src/lib/thumb';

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
