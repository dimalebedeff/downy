import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { toNetscapeCookieFile } from '../../shared/cookies';

/**
 * Плагин yt-dlp для сторис гоняем на настоящем бинарнике, но без сети:
 * --load-pages читает ответы сайта из файлов, а прокси ведёт в никуда.
 * Нет бинарника (свежий клон до install.bat) — проверять нечем, пропускаем.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const YTDLP = path.join(ROOT, 'coapp', 'bin', 'yt-dlp.exe');
const PLUGINS = path.join(ROOT, 'coapp', 'plugins');

const OWNER = '1000001';
const VIEWER = '2000002';
const STORY = '4000000000000000002';
const NEIGHBOUR = '4000000000000000001';
const STORY_URL = `https://www.instagram.com/stories/some_author/${STORY}/`;
const STORY_PAGE = `${STORY}_https_-_www.instagram.com_stories_some_author_${STORY}_.dump`;
const apiPage = (displayId: string, reelId: string): string =>
  `${displayId}_https_-_www.instagram.com_api_v1_feed_reels_media_reel_ids=${reelId}.dump`;

const video = (pk: string): object => ({
  pk,
  id: `${pk}_${OWNER}`,
  taken_at: 1797600000,
  has_audio: true,
  video_duration: 12.5,
  video_versions: [{ type: 101, width: 720, height: 1280, url: `https://cdn.example/${pk}.mp4` }],
});
const photo = (pk: string): object => ({ pk, id: `${pk}_${OWNER}`, taken_at: 1797600000, video_versions: null });
const reel = (items: object[], id = OWNER): object => ({
  id,
  user: { pk: OWNER, username: 'some_author', full_name: 'Some Author' },
  items,
});

/** Страница как у инстаграма: первым в ней лежит зритель, а не автор */
function page(data: object | null, opts: { loggedIn?: boolean } = {}): string {
  const loggedIn = opts.loggedIn ?? true;
  const script = (o: object): string => `<script type="application/json" data-content-len="1" data-sjs>${JSON.stringify(o)}</script>`;
  return [
    '<html><body>',
    script({ require: [['CurrentUserInitialData', [], { USER_ID: loggedIn ? VIEWER : '0' }, 1]] }),
    script({ viewer: { user: { id: VIEWER, username: 'the_viewer' } } }),
    script({ props: { user: { id: OWNER, username: 'some_author' } } }),
    data
      ? script({
          require: [
            ['ScheduledServerJS', 'handle', null, [{ __bbox: { require: [
              ['RelayPrefetchedStreamCache', 'next', [], ['q', { __bbox: { result: { data } } }]],
            ] } }]],
          ],
        })
      : '',
    '</body></html>',
  ].join('\n');
}

const SESSION = {
  name: 'sessionid', value: 'test', domain: '.instagram.com', path: '/',
  secure: true, hostOnly: false, session: false, expirationDate: 4102444800,
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function run(url: string, pages: Record<string, string>, opts = { loggedIn: true }): { code: number | null; err: string; info: any } {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'downy-story-'));
  dirs.push(cwd);
  for (const [name, body] of Object.entries(pages)) fs.writeFileSync(path.join(cwd, name), body);
  // Вход ненастоящий: сети нет, важно лишь, что кука на месте
  const cookieFile = path.join(cwd, 'cookies.txt');
  fs.writeFileSync(cookieFile, toNetscapeCookieFile(opts.loggedIn ? [SESSION] : []) ?? '# Netscape HTTP Cookie File\n');
  const r = spawnSync(
    YTDLP,
    ['--ignore-config', '--load-pages', '--proxy', 'http://127.0.0.1:9', '--retries', '0', '--extractor-retries', '0',
      '--encoding', 'utf-8', '--cookies', cookieFile, '--plugin-dirs', PLUGINS, '--no-playlist', '-J', url],
    { cwd, encoding: 'utf8', windowsHide: true, timeout: 25_000 },
  );
  let info = null;
  try {
    info = JSON.parse(r.stdout);
  } catch {
    // ошибка — смотрим в err
  }
  return { code: r.status, err: r.stderr, info };
}

describe.skipIf(!fs.existsSync(YTDLP))('плагин yt-dlp: сторис Instagram', { timeout: 30_000 }, () => {
  it('берёт ролик прямо со страницы — именно тот, на который смотрят', () => {
    const r = run(STORY_URL, {
      [STORY_PAGE]: page({ xdt_api__v1__feed__reels_media: { reels_media: [reel([video(NEIGHBOUR), video(STORY)])] } }),
    });
    expect(r.err).not.toContain('ERROR');
    expect(r.info.formats.map((f: { url: string }) => f.url)).toEqual([`https://cdn.example/${STORY}.mp4`]);
    expect(r.info).toMatchObject({ uploader: 'Some Author', duration: 12.5 });
  });

  it('понимает и второй вид данных — список с edges', () => {
    const r = run(STORY_URL, {
      [STORY_PAGE]: page({
        xdt_api__v1__feed__reels_media__connection: { edges: [{ node: reel([video('1')], '77') }, { node: reel([video(STORY)]) }] },
      }),
    });
    expect(r.info?.formats?.[0]?.url).toBe(`https://cdn.example/${STORY}.mp4`);
  });

  it('на странице пусто — спрашивает API про автора, а не про зрителя', () => {
    const r = run(STORY_URL, {
      [STORY_PAGE]: page(null),
      [apiPage(STORY, OWNER)]: JSON.stringify({ reels: { [OWNER]: reel([video(STORY)]) }, status: 'ok' }),
    });
    expect(r.info?.formats?.[0]?.url).toBe(`https://cdn.example/${STORY}.mp4`);
  });

  it('подборку «Актуальное» отдаёт целиком', () => {
    const id = '18000000000000001';
    const r = run(`https://www.instagram.com/stories/highlights/${id}/`, {
      [`${id}_https_-_www.instagram.com_stories_highlights_${id}_.dump`]: page({
        xdt_api__v1__feed__reels_media__connection: { edges: [{ node: { ...reel([video('11'), video('12')], `highlight:${id}`), title: 'Rare' } }] },
      }),
    });
    expect(r.info?.title).toBe('Rare');
    expect(r.info?.entries).toHaveLength(2);
  });

  it('без входа просит войти — по этому слову расширение повторит с куками', () => {
    const r = run(STORY_URL, {
      [STORY_PAGE]: page(null, { loggedIn: false }),
      [apiPage(STORY, OWNER)]: JSON.stringify({ reels: {}, status: 'ok' }),
    }, { loggedIn: false });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('You need to log in');
  });

  it('вход есть, а сторис не нашлась — не врёт про вход', () => {
    const r = run(STORY_URL, {
      [STORY_PAGE]: page(null),
      [apiPage(STORY, OWNER)]: JSON.stringify({ reels: {}, status: 'ok' }),
    });
    expect(r.code).not.toBe(0);
    expect(r.err).not.toMatch(/log ?in|cookies|authentication/i);
    expect(r.err).toContain('Unable to extract');
  });

  it('фото вместо ролика — так и говорит', () => {
    const r = run(STORY_URL, {
      [STORY_PAGE]: page({ xdt_api__v1__feed__reels_media: { reels_media: [reel([photo(STORY)])] } }),
    });
    expect(r.err).toContain('There is no video in this story');
  });
});
