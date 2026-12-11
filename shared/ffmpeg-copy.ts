// Аргументы ffmpeg для копирования потока без перекодирования: целиком,
// отдельной дорожкой или отрезком.

import type { CutRange, StreamSelection } from './protocol';

export interface FfmpegCopySource {
  url: string;
  /** Вход — HLS-плейлист, а не файл */
  hls?: boolean;
  cut?: CutRange;
  headers?: { referer?: string; userAgent?: string };
}

export function ffmpegCopyArgs(req: FfmpegCopySource, outFile: string, streams: StreamSelection): string[] {
  const args = ['-y', '-nostdin', '-hide_banner'];
  if (req.headers?.userAgent) args.push('-user_agent', req.headers.userAgent);
  if (req.headers?.referer) args.push('-referer', req.headers.referer);
  // Плейлист — без Range. Один CDN на «Range: bytes=0-» отдаёт весь
  // плейлист, а в Content-Range пишет размер сжатого: ffmpeg верит заголовку,
  // читает половину, не видит ENDLIST и принимает ролик за эфир — начинает
  // с середины. Сегменты HLS-демуксер открывает своими запросами, им это не мешает.
  // Прямому файлу seekable нужен: отрезок там читается по http range
  if (req.hls) args.push('-seekable', '0');
  // -ss до -i — быстрый пропуск до ключевого кадра, без чтения всего начала
  if (req.cut?.fromSec) args.push('-ss', String(req.cut.fromSec));
  args.push('-i', req.url);
  // Копия без перекодирования стартует с ключевого кадра ДО точки входа, и
  // лишнее прячется отрицательной меткой времени. Многие плееры её не чтят:
  // на одном сайте отрезок с 00:03 начинался с трёхсекундного интро без звука.
  // -ss 0 на выходе выбрасывает всё до точки входа; копия видео сама ждёт
  // первого ключевого кадра, так что файл начинается чисто
  if (req.cut?.fromSec) args.push('-ss', '0');
  if (streams === 'video') args.push('-map', '0:v');
  else if (streams === 'audio') args.push('-map', '0:a');
  args.push('-c', 'copy');
  const cutDur = req.cut?.toSec != null ? req.cut.toSec - (req.cut.fromSec ?? 0) : undefined;
  if (cutDur && cutDur > 0) args.push('-t', String(cutDur));
  if (/\.(mp4|m4a|mov)$/i.test(outFile)) args.push('-movflags', '+faststart');
  args.push('-progress', 'pipe:1', outFile);
  return args;
}
