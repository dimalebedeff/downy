import { describe, expect, it } from 'vitest';
import { isReducedImage, largestSameImage } from '../src/lib/instagram-image';

const CDN = 'https://scontent-ams4-1.cdninstagram.com/v/t51.1-15/';
const url = (file: string, stp: string): string => `${CDN}${file}?stp=${stp}&_nc_cat=1&oh=sig_${stp}&oe=1`;
/** Адрес внутри JSON страницы: слэши и амперсанды экранированы */
const inJson = (u: string): string => `{"url":"${u.replace(/\//g, '\\/').replace(/&/g, '\\u0026')}"}`;

const SMALL = url('10_20_n.jpg', 'dst-jpg_e35_p640x640_tt6');
const MIDDLE = url('10_20_n.jpg', 'dst-jpg_e35_p1080x1080_tt6');
const FULL = url('10_20_n.jpg', 'dst-jpg_e35_tt6');
const CROP = url('10_20_n.jpg', 'c0.280.720.720a_dst-jpg_e35_tt6');
const OTHER = url('99_99_n.jpg', 'dst-jpg_e35_tt6');

describe('isReducedImage', () => {
  it('узнаёт ужатый и обрезанный вариант', () => {
    expect(isReducedImage(SMALL)).toBe(true);
    expect(isReducedImage(CROP)).toBe(true);
  });

  it('полный размер, чужой сайт и мусор не трогает', () => {
    expect(isReducedImage(FULL)).toBe(false);
    expect(isReducedImage('https://example.com/a.jpg?stp=dst-jpg_p640x640')).toBe(false);
    expect(isReducedImage('не адрес')).toBe(false);
  });
});

describe('largestSameImage', () => {
  it('берёт полный размер той же картинки, подпись адреса цела', () => {
    expect(largestSameImage([SMALL, OTHER, CROP, FULL, MIDDLE].map(inJson).join(','), SMALL)).toBe(FULL);
  });

  it('полного нет — берёт самый крупный из ужатых', () => {
    expect(largestSameImage([SMALL, MIDDLE].map(inJson).join(','), SMALL)).toBe(MIDDLE);
  });

  it('обрезок не подсовывает, даже если он крупнее', () => {
    expect(largestSameImage([SMALL, CROP].map(inJson).join(','), SMALL)).toBeNull();
  });

  it('крупнее ничего нет или картинка чужая — null', () => {
    expect(largestSameImage(inJson(SMALL), SMALL)).toBeNull();
    expect(largestSameImage(inJson(OTHER), SMALL)).toBeNull();
  });
});
