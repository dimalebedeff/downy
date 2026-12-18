"""Плагин yt-dlp: скачивание сторис Instagram."""

import json
import re

from yt_dlp.extractor.instagram import InstagramStoryIE
from yt_dlp.utils import ExtractorError, urlencode_postdata

_REELS_DOC_ID = '29341065465524437'
_REELS_KEY = 'xdt_api__v1__feed__reels_media'


def _walk(node):
    """Все словари внутри JSON. Без рекурсии: вложенность у сайта глубокая"""
    stack = [node]
    while stack:
        cur = stack.pop()
        if isinstance(cur, dict):
            yield cur
            stack.extend(reversed(list(cur.values())))
        elif isinstance(cur, list):
            stack.extend(reversed(cur))


def _page_dicts(webpage):
    """Все словари из JSON, вложенного в страницу"""
    for raw in re.findall(r'(?s)<script\b[^>]*\bdata-sjs\b[^>]*>\s*(\{.+?\})\s*</script>', webpage):
        try:
            yield from _walk(json.loads(raw))
        except ValueError:
            continue


def _reels_in(dicts):
    """Ленты сторис: у сайта они лежат либо списком, либо через edges/node"""
    for d in dicts:
        for key, value in d.items():
            if not key.startswith(_REELS_KEY) or not isinstance(value, dict):
                continue
            nodes = [e.get('node') for e in value.get('edges') or [] if isinstance(e, dict)]
            for reel in [*(value.get('reels_media') or []), *nodes]:
                if isinstance(reel, dict) and reel.get('items'):
                    yield reel


def _media_pk(item):
    return str(item.get('pk') or item.get('id') or '').split('_')[0]


def _pick(reels, username, story_id):
    """(лента, нужные записи) или None"""
    for reel in reels:
        items = [i for i in reel.get('items') or [] if isinstance(i, dict)]
        if username == 'highlights':
            if str(reel.get('id')) in (story_id, f'highlight:{story_id}'):
                return reel, items
        elif story_id:
            items = [i for i in items if _media_pk(i) == story_id]
        elif (reel.get('user') or {}).get('username') != username:
            continue
        if username != 'highlights' and items:
            return reel, items
    return None


def _owner_id(dicts, username):
    """Автор сторис. Ищем по имени: первым на странице часто идёт зритель"""
    for d in dicts:
        if d.get('username') == username:
            user_id = d.get('pk') or d.get('id')
            if user_id:
                return str(user_id)
    return None


class DownyInstagramStoryIE(InstagramStoryIE, plugin_name='downy'):
    def _real_extract(self, url):
        try:
            return self._extract_story(url)
        except ExtractorError:
            raise
        except Exception as e:
            # Плагин не подошёл к этой версии yt-dlp — работает штатный путь
            self.report_warning(f'Downy story plugin failed ({e!r}), using the built-in extractor')
            return super()._real_extract(url)

    def _extract_story(self, url):
        username, story_id = self._match_valid_url(url).group('user', 'id')
        if username == 'highlights' and not story_id:
            raise ExtractorError('Input URL is missing a highlight ID', expected=True)
        display_id = story_id or username
        impersonate = self._can_impersonate and self._is_web_app

        webpage = self._download_webpage(url, display_id, impersonate=impersonate)
        dicts = list(_page_dicts(webpage))

        found = _pick(_reels_in(dicts), username, story_id)
        if not found:
            reel_id = f'highlight:{story_id}' if username == 'highlights' else _owner_id(dicts, username)
            if reel_id:
                found = (
                    _pick(self._api_reels(reel_id, display_id, impersonate), username, story_id)
                    or _pick(self._graphql_reels(reel_id, display_id, webpage, impersonate), username, story_id))
        if not found:
            if not self._is_logged_in or re.search(r'"USER_ID"\s*:\s*"0"', webpage):
                self.raise_login_required('You need to log in to access this content')
            raise ExtractorError(
                'Unable to extract this story: it has expired or Instagram has changed its page', expected=True)

        reel, items = found
        owner = reel.get('user') or {}
        entries = []
        for item in items:
            info = self._extract_product({**item, 'user': {**owner, **(item.get('user') or {})}})
            if info.get('formats'):
                info['uploader'] = info.get('uploader') or owner.get('full_name') or owner.get('username')
                entries.append(info)

        if not entries:
            self.raise_no_formats('There is no video in this story', expected=True, video_id=display_id)
            return {'id': display_id, 'title': f'Story by {username}', 'formats': []}
        if username != 'highlights' and story_id:
            return entries[0]
        return self.playlist_result(entries, display_id, reel.get('title') or f'Story by {username}')

    def _api_reels(self, reel_id, display_id, impersonate):
        data = self._download_json(
            f'{self._API_BASE_URL}/feed/reels_media/?reel_ids={reel_id}', display_id,
            note='Downloading story info', errnote=False, fatal=False,
            headers=self._api_headers, impersonate=impersonate) or {}
        reels = data.get('reels')
        return list(reels.values()) if isinstance(reels, dict) else []

    def _graphql_reels(self, reel_id, display_id, webpage, impersonate):
        token = self._search_regex(
            r'"DTSGInit(?:ial)?Data"\s*,\s*\[\]\s*,\s*\{\s*"token"\s*:\s*"([^"]+)"',
            webpage, 'session token', default=None)
        if not token:  # без входа сайт его не выдаёт, и спрашивать незачем
            return []
        data = self._download_json(
            'https://www.instagram.com/graphql/query', display_id,
            note='Downloading story info via GraphQL', errnote=False, fatal=False,
            headers={**self._api_headers, 'X-Root-Field-Name': _REELS_KEY},
            data=urlencode_postdata({
                'fb_dtsg': token,
                'doc_id': _REELS_DOC_ID,
                'variables': json.dumps({
                    'reel_ids_arr': [reel_id],
                    '__relay_internal__pv__PolarisCommunityNoteStoriesLabelEnabledrelayprovider': True,
                }, separators=(',', ':')),
            }), impersonate=impersonate)
        return list(_reels_in(_walk(data or {})))
