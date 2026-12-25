import { describe, expect, it } from 'vitest';
import {
  applyReorder,
  isUnfinished,
  MAX_AUTO_RESUMES,
  mergeVisibleOrder,
  nextToStart,
  normalizeOrder,
  pausedLabel,
  probeRetryDelay,
} from '../src/lib/queue';
import type { JobInfo } from '../src/lib/types';

function job(jobId: string, state: JobInfo['state'], pausedBy?: JobInfo['pausedBy']): JobInfo {
  return { jobId, label: jobId, state, progress: null, pausedBy };
}

function jobsMap(...list: JobInfo[]): Map<string, JobInfo> {
  return new Map(list.map((j) => [j.jobId, j]));
}

it('два TikTok одновременно, без обгона следующего фильма', () => {
  const tt = (id: string, state: JobInfo['state']) => ({
    ...job(id, state), sourceUrl: 'https://www.tiktok.com/@a/video/123',
  });
  const jobs = jobsMap(tt('a', 'running'), tt('b', 'queued'), tt('c', 'queued'), job('d', 'queued'));
  expect(nextToStart(['a', 'b', 'c'], jobs)).toBe('b');
  expect(nextToStart(['a', 'd', 'b'], jobs)).toBeUndefined();
  jobs.get('b')!.state = 'starting';
  expect(nextToStart(['a', 'b', 'c'], jobs)).toBeUndefined();
  expect(applyReorder(['a', 'b', 'c'], ['c', 'a', 'b'], jobs).preemptIds).toEqual(['b']);
  expect(applyReorder(['a', 'b', 'd'], ['d', 'a', 'b'], jobs).preemptIds).toEqual(['a', 'b']);
});

describe('isUnfinished', () => {
  it('очередь — это queued/starting/running/paused', () => {
    expect(isUnfinished('queued')).toBe(true);
    expect(isUnfinished('starting')).toBe(true);
    expect(isUnfinished('running')).toBe(true);
    expect(isUnfinished('paused')).toBe(true);
    expect(isUnfinished('done')).toBe(false);
    expect(isUnfinished('error')).toBe(false);
    expect(isUnfinished('canceled')).toBe(false);
  });
});

describe('normalizeOrder', () => {
  it('выкидывает завершённые и незнакомые, дописывает новые в хвост', () => {
    const jobs = jobsMap(job('a', 'running'), job('b', 'done'), job('c', 'queued'), job('d', 'queued'));
    expect(normalizeOrder(['b', 'a', 'ghost', 'c'], jobs)).toEqual(['a', 'c', 'd']);
  });

  it('пустой порядок — все незавершённые по порядку появления', () => {
    const jobs = jobsMap(job('a', 'queued'), job('b', 'done'), job('c', 'paused'));
    expect(normalizeOrder([], jobs)).toEqual(['a', 'c']);
  });

  it('noQueue (обложки) в очередь не попадают', () => {
    const cover: JobInfo = { ...job('t', 'running'), noQueue: true };
    const jobs = new Map([['t', cover], ['a', job('a', 'queued')]]);
    expect(normalizeOrder(['t'], jobs)).toEqual(['a']);
  });
});

describe('nextToStart', () => {
  it('ничего, пока есть активная', () => {
    const jobs = jobsMap(job('a', 'running'), job('b', 'queued'));
    expect(nextToStart(['a', 'b'], jobs)).toBeUndefined();
    const jobs2 = jobsMap(job('a', 'starting'), job('b', 'queued'));
    expect(nextToStart(['a', 'b'], jobs2)).toBeUndefined();
  });

  it('первый queued по порядку', () => {
    const jobs = jobsMap(job('a', 'paused', 'user'), job('b', 'queued'), job('c', 'queued'));
    expect(nextToStart(['a', 'b', 'c'], jobs)).toBe('b');
  });

  it('ручную паузу не трогает, вытесненную возобновляет', () => {
    const user = jobsMap(job('a', 'paused', 'user'));
    expect(nextToStart(['a'], user)).toBeUndefined();
    const preempt = jobsMap(job('a', 'paused', 'preempt'), job('b', 'queued'));
    expect(nextToStart(['a', 'b'], preempt)).toBe('a');
  });

  it('пустая очередь — некого стартовать', () => {
    expect(nextToStart([], jobsMap())).toBeUndefined();
  });
});

describe('mergeVisibleOrder', () => {
  it('видимые строки встают в новом порядке, скрытые не двигаются', () => {
    // a скрыта (её прогресс на карточке), b и c поменяли местами
    expect(mergeVisibleOrder(['a', 'b', 'c'], ['c', 'b'])).toEqual(['a', 'c', 'b']);
  });

  it('скрытая активная остаётся во главе — реордер хвоста её не вытесняет', () => {
    expect(mergeVisibleOrder(['active', 'b', 'c', 'd'], ['d', 'b', 'c'])).toEqual(['active', 'd', 'b', 'c']);
  });

  it('все видимы — просто новый порядок', () => {
    expect(mergeVisibleOrder(['a', 'b'], ['b', 'a'])).toEqual(['b', 'a']);
  });

  it('незнакомые видимые id выкидываются, порядок остальных соблюдается', () => {
    expect(mergeVisibleOrder(['a', 'b'], ['ghost', 'b', 'a'])).toEqual(['b', 'a']);
  });
});

describe('applyReorder', () => {
  it('принимает новый порядок ждущих', () => {
    const jobs = jobsMap(job('a', 'running'), job('b', 'queued'), job('c', 'queued'));
    const res = applyReorder(['a', 'b', 'c'], ['a', 'c', 'b'], jobs);
    expect(res.order).toEqual(['a', 'c', 'b']);
    expect(res.preemptIds).toEqual([]);
  });

  it('queued выше активной — вытеснение', () => {
    const jobs = jobsMap(job('a', 'running'), job('b', 'queued'));
    const res = applyReorder(['a', 'b'], ['b', 'a'], jobs);
    expect(res.order).toEqual(['b', 'a']);
    expect(res.preemptIds).toEqual(['a']);
  });

  it('пауза юзера выше активной — вытеснения нет', () => {
    const jobs = jobsMap(job('a', 'running'), job('b', 'paused', 'user'));
    const res = applyReorder(['a', 'b'], ['b', 'a'], jobs);
    expect(res.order).toEqual(['b', 'a']);
    expect(res.preemptIds).toEqual([]);
  });

  it('фильтрует чужие id и дописывает пропавшие из желаемого', () => {
    const jobs = jobsMap(job('a', 'running'), job('b', 'queued'), job('c', 'queued'));
    // Попап не знал про свежий c — тот остаётся в хвосте; ghost выкидываем
    const res = applyReorder(['a', 'b', 'c'], ['ghost', 'b', 'a'], jobs);
    expect(res.order).toEqual(['b', 'a', 'c']);
  });
});

describe('nextToStart: оборвавшаяся загрузка', () => {
  it('обрыв связи очередь поднимает сама — человек кнопку не нажимал', () => {
    const jobs = jobsMap(job('a', 'paused', 'dropped'), job('b', 'queued'));
    expect(nextToStart(['a', 'b'], jobs)).toBe('a');
  });

  it('ручная пауза так и ждёт ▶, даже стоя первой', () => {
    const jobs = jobsMap(job('a', 'paused', 'user'), job('b', 'queued'));
    expect(nextToStart(['a', 'b'], jobs)).toBe('b');
  });

  it('после потолка попыток перестаём дёргать: хост валится не случайно', () => {
    const dead = job('a', 'paused', 'dropped');
    dead.autoResumes = MAX_AUTO_RESUMES;
    const jobs = jobsMap(dead, job('b', 'queued'));
    expect(nextToStart(['a', 'b'], jobs)).toBe('b');
  });

  it('пока попытки не исчерпаны — поднимаем', () => {
    const shaky = job('a', 'paused', 'dropped');
    shaky.autoResumes = MAX_AUTO_RESUMES - 1;
    expect(nextToStart(['a'], jobsMap(shaky))).toBe('a');
  });
});

describe('pausedLabel', () => {
  it('обрыв связи — не пауза человека', () => {
    expect(pausedLabel('dropped')).toBe('оборвалось');
  });

  it('своя пауза и вытеснение зовутся паузой', () => {
    expect(pausedLabel('user')).toBe('пауза');
    expect(pausedLabel('preempt')).toBe('пауза');
    expect(pausedLabel(undefined)).toBe('пауза');
  });
});

describe('probeRetryDelay', () => {
  it('первый отказ перепробуем скоро — вдруг сеть моргнула', () => {
    expect(probeRetryDelay(1)).toBe(60_000);
  });

  it('дальше ждём дольше: сайт уже сказал «нет» дважды', () => {
    expect(probeRetryDelay(2)).toBeGreaterThan(probeRetryDelay(1));
    expect(probeRetryDelay(3)).toBeGreaterThan(probeRetryDelay(2));
  });

  it('есть потолок: попап открыт часами, а мы не долбим сайт вечно чаще него', () => {
    expect(probeRetryDelay(99)).toBe(probeRetryDelay(50));
    expect(probeRetryDelay(99)).toBeLessThanOrEqual(30 * 60_000);
  });
});
