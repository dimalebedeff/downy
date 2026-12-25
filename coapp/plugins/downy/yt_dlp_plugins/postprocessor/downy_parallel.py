"""Подготавливаем обычные HTTP-файлы. Выбор формата и склейка остаются у yt-dlp."""

import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from yt_dlp.networking import Request
from yt_dlp.postprocessor.common import PostProcessor


class DownyParallelPP(PostProcessor):
    def run(self, info):
        try:
            self._prepare(info)
        except Exception as error:
            # В тексте сетевой ошибки может быть подписанная ссылка.
            self.to_screen(f'fallback: {type(error).__name__}')
        return [], info

    def _prepare(self, info):
        ydl = self._downloader
        if info.get('is_live') or info.get('extractor_key') not in ('Youtube', 'TikTok'):
            return
        filename = ydl.prepare_filename(info, 'temp')
        if not filename or filename == '-' or os.path.exists(filename):
            return
        formats = info.get('requested_formats') or [info]
        tracks = []
        for fmt in formats:
            size = fmt.get('filesize')
            if (not isinstance(size, int) or size <= 0 or fmt.get('has_drm')
                    or fmt.get('protocol') not in ('http', 'https') or fmt.get('fragments')):
                return
            target = filename
            if len(formats) > 1:
                if not re.fullmatch(r'\d+', fmt['format_id']) or fmt['ext'] not in ('mp4', 'm4a'):
                    return
                target = f"{os.path.splitext(filename)[0]}.f{fmt['format_id']}.{fmt['ext']}"
            if os.path.exists(target) or os.path.exists(target + '.part'):
                return  # докачку ведёт сам yt-dlp
            tracks.append((fmt, target, size))
        total = sum(track[2] for track in tracks)
        if total < 512 * 1024:
            return
        lock = threading.Lock()
        received = 0
        last = 0

        def progress(n):
            nonlocal received, last
            with lock:
                received += n
                now = time.monotonic()
                if now - last >= .4:
                    last = now
                    ydl.to_screen(f'[download] {100 * received / total:.1f}% of {total}B')

        self.to_screen(f'{len(tracks)} track(s), {total} bytes')
        with ThreadPoolExecutor(max_workers=2) as pool:
            tasks = [pool.submit(self._track, *track, progress) for track in tracks]
            for task in tasks:
                task.result()
        self.to_screen('complete')

    def _track(self, fmt, target, size, progress):
        # Ограничиваем и число запросов, и память. На диск пишем только
        # непрерывное начало файла, чтобы после паузы работал обычный resume.
        workers = 4 if size >= 512 * 1024 else 1
        chunk = min(4 * 1024 * 1024, (size + workers - 1) // workers)
        stopped = threading.Event()

        def read(start):
            end = min(start + chunk, size) - 1
            headers = dict(fmt.get('http_headers') or {})
            headers.update({'Range': f'bytes={start}-{end}', 'Accept-Encoding': 'identity'})
            req = Request(fmt['url'], headers=headers)
            with self._downloader.urlopen(req) as response:
                if (response.status != 206 or response.headers.get('Content-Range') != f'bytes {start}-{end}/{size}'
                        or response.headers.get('Content-Encoding', 'identity') != 'identity'):
                    raise ValueError('range')
                buf = bytearray()
                while not stopped.is_set():
                    block = response.read(65536)
                    if not block:
                        break
                    buf.extend(block)
                    if len(buf) > end - start + 1:
                        raise ValueError('overflow')
                    progress(len(block))
                if len(buf) != end - start + 1:
                    raise EOFError()
                return buf

        part = target + '.part'
        with open(part, 'xb') as out, ThreadPoolExecutor(max_workers=workers) as pool:
            starts = iter(range(0, size, chunk))
            pending = [pool.submit(read, start) for _, start in zip(range(workers), starts)]
            try:
                while pending:
                    out.write(pending.pop(0).result())
                    start = next(starts, None)
                    if start is not None:
                        pending.append(pool.submit(read, start))
            finally:
                stopped.set()
        os.rename(part, target)
