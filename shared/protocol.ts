import type { ProbedMedia } from './ffmpeg-info';

// Протокол сообщений между расширением и CoApp (Native Messaging).

/** Какие дорожки сохранять: всё, только видео или только аудио */
export type StreamSelection = 'both' | 'video' | 'audio';

/** Отрезок видео в секундах; нет поля — от начала / до конца.
 *  Рез быстрый, по ключевым кадрам: начало может захватить лишнюю
 *  пару секунд, но момент не теряется. */
export interface CutRange {
  fromSec?: number;
  toSec?: number;
}

/** Скачивание стрима (HLS или DASH) — yt-dlp понимает оба формата */
export interface HlsJobRequest {
  type: 'download_hls';
  jobId: string;
  /** URL m3u8-плейлиста (или варианта из мастера) либо mpd-манифеста */
  url: string;
  /** Имя файла с расширением, уже безопасное для файловой системы */
  filename: string;
  /** Папка сохранения; пусто — Downloads\downy */
  outDir?: string;
  /** По умолчанию 'both' */
  streams?: StreamSelection;
  /** Резюм после паузы: точный путь недокачанного файла (без uniquePath) */
  resumePath?: string;
  /** Скачать только отрезок (режет ffmpeg без перекодирования) */
  cut?: CutRange;
  headers?: {
    referer?: string;
    userAgent?: string;
  };
  /**
   * Куки в формате Netscape — содержимое файла, а не путь. Хост пишет его во
   * временный файл на время загрузки и стирает сразу после: файл равен входу
   * на сайт, лежать ему на диске незачем.
   */
  cookies?: string;
}

export interface DirectJobRequest {
  type: 'download_direct';
  jobId: string;
  /** Прямой URL файла (mp4/webm/mp3 и т.п.) */
  url: string;
  /** Имя файла с расширением, уже безопасное для файловой системы */
  filename: string;
  /** Папка сохранения; пусто — Downloads\downy */
  outDir?: string;
  /** По умолчанию 'both' */
  streams?: StreamSelection;
  /** Резюм после паузы: докачиваем этот файл через HTTP Range */
  resumePath?: string;
  /** Скачать только отрезок — файл поедет через ffmpeg, а не напрямую */
  cut?: CutRange;
  headers?: {
    referer?: string;
    userAgent?: string;
  };
  /**
   * Куки в формате Netscape — содержимое файла, а не путь. Хост пишет его во
   * временный файл на время загрузки и стирает сразу после: файл равен входу
   * на сайт, лежать ему на диске незачем.
   */
  cookies?: string;
}

export interface YtdlpJobRequest {
  type: 'download_ytdlp';
  jobId: string;
  pageUrl: string;
  outDir?: string;
  /** По умолчанию 'both' */
  streams?: StreamSelection;
  /**
   * Имя файла без расширения (уже безопасное). Задано — хост сам подберёт
   * контейнер (.mp4/.m4a) и защитит от перезаписи как uniquePath;
   * не задано — yt-dlp именует по своему шаблону.
   */
  filenameStem?: string;
  /** Планка качества по короткой стороне (720, 1080, …). Нет — лучшее. */
  maxHeight?: number;
  /** Резюм после паузы: точный путь недокачанного файла (без uniquePath) */
  resumePath?: string;
  /** Скачать только отрезок: yt-dlp --download-sections */
  cut?: CutRange;
  /**
   * Куки в формате Netscape — содержимое файла, а не путь. Хост пишет его во
   * временный файл на время загрузки и стирает сразу после: файл равен входу
   * на сайт, лежать ему на диске незачем.
   */
  cookies?: string;
}

/**
 * Файл, который умеет читать только вкладка (Telegram Web: поток плеера через
 * его service worker). Хост открывает файл и ждёт куски: каждый приезжает
 * отдельным page_chunk, на каждый хост отвечает page_ack. Без подтверждения
 * следующий кусок не шлём — иначе гигабайт ролика встал бы в память фона.
 */
export interface PageJobRequest {
  type: 'download_page';
  jobId: string;
  /** Имя файла с расширением, уже безопасное для файловой системы */
  filename: string;
  outDir?: string;
  /** Резюм: дописываем этот файл с его текущего размера */
  resumePath?: string;
  /** Полный размер, если адрес его знает */
  totalBytes?: number;
  /** Для фона, хосту не нужны: откуда читать и в какой вкладке */
  mediaUrl: string;
  tabId: number;
}

export interface PageChunkRequest {
  type: 'page_chunk';
  jobId: string;
  /** С какого байта кусок — хост сверяет со своим счётом */
  offset: number;
  /** Сами байты в base64: Native Messaging возит только JSON */
  data: string;
  totalBytes?: number;
}

/** Вкладка дочитала файл (или сдалась — тогда error) */
export interface PageEndRequest {
  type: 'page_end';
  jobId: string;
  error?: string;
}

/** Скачать только обложку страницы (yt-dlp --write-thumbnail, конверт в jpg) */
export interface ThumbnailJobRequest {
  type: 'download_thumbnail';
  jobId: string;
  pageUrl: string;
  /** Имя файла без расширения, уже безопасное */
  filenameStem: string;
  outDir?: string;
}

/** Разведка форматов страницы: yt-dlp -J */
export interface ProbeRequest {
  type: 'probe';
  reqId: string;
  pageUrl: string;
  /** Куки в формате Netscape — сайт может не отдать даже список качеств */
  cookies?: string;
}

/** Один формат из разведки — только то, что нужно для выбора качества */
export interface ProbeFormat {
  /** Качество: короткая сторона кадра, у вертикального ролика — ширина */
  height?: number;
  fps?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Точный или примерный размер в байтах */
  sizeBytes?: number;
}

export interface ProbeEvent {
  type: 'probe';
  reqId: string;
  ok: boolean;
  error?: string;
  title?: string;
  thumbnailUrl?: string;
  /** Длительность ролика в секундах, если yt-dlp её знает */
  durationSec?: number;
  formats?: ProbeFormat[];
}

export interface CancelRequest {
  type: 'cancel';
  jobId: string;
}

/** Пауза: убить процесс, но оставить недокачанное на диске для резюма */
export interface PauseRequest {
  type: 'pause';
  jobId: string;
}

/** Прибрать хвосты отменённой паузы (.part, .ytdl и сам файл) */
export interface CleanupPartialsRequest {
  type: 'cleanup_partials';
  path: string;
}

export interface PingRequest {
  type: 'ping';
}

/** Открыть нативный диалог выбора папки */
export interface PickDirRequest {
  type: 'pick_dir';
  reqId: string;
  /** Текущая папка — стартовая точка диалога */
  current?: string;
}

/** Открыть Проводник с выделенным скачанным файлом */
export interface ShowInFolderRequest {
  type: 'show_in_folder';
  path: string;
}

/** Открыть скачанный файл дефолтным приложением (плеер, просмотрщик) */
export interface OpenFileRequest {
  type: 'open_file';
  path: string;
}

/** Обновить Downy до релиза с GitHub: скачать zipball, пересобрать */
export interface UpdateRequest {
  type: 'update';
  reqId: string;
  /** Тег релиза, например "v0.4" */
  tag: string;
}

/** Вытащить кадр-превью из видео/потока */
export interface ThumbRequest {
  type: 'thumb';
  reqId: string;
  url: string;
  /** Вход — HLS-плейлист: читать без Range (см. ffmpegCopyArgs) */
  hls?: boolean;
  headers?: {
    referer?: string;
    userAgent?: string;
  };
}

/** Событие из расширения — ложится в общий coapp.log, чтобы вся цепочка
 *  «клик в попапе → фон → хост → yt-dlp» читалась одним файлом по порядку. */
export interface LogRequest {
  type: 'log';
  /** Откуда прилетело: попап, фоновый скрипт или прицел на странице */
  source: 'popup' | 'bg' | 'page';
  message: string;
}

/** Что внутри у кандидатов: имя файла не отличает ролик от немого превью */
export interface ProbeMediaRequest {
  type: 'probe_media';
  reqId: string;
  urls: string[];
  headers?: {
    referer?: string;
    userAgent?: string;
  };
}

export type CoAppRequest =
  | HlsJobRequest
  | DirectJobRequest
  | YtdlpJobRequest
  | ThumbnailJobRequest
  | PageJobRequest
  | PageChunkRequest
  | PageEndRequest
  | ProbeRequest
  | CancelRequest
  | PauseRequest
  | CleanupPartialsRequest
  | PingRequest
  | LogRequest
  | ProbeMediaRequest
  | PickDirRequest
  | ThumbRequest
  | ShowInFolderRequest
  | OpenFileRequest
  | UpdateRequest;

export interface PongEvent {
  type: 'pong';
  version: string;
  ffmpeg: boolean;
  ytdlp: boolean;
  /** Папка сохранения по умолчанию (полный путь) */
  defaultOutDir: string;
}

export interface PickDirEvent {
  type: 'pick_dir';
  reqId: string;
  /** null — пользователь закрыл диалог без выбора */
  dir: string | null;
}

/**
 * Пустое событие «я жив». CoApp шлёт его, пока открыт диалог выбора папки:
 * входящие сообщения сбрасывают таймер простоя MV3 service worker'а,
 * иначе Chrome усыпит его и ответ диалога потеряется.
 */
export interface HeartbeatEvent {
  type: 'heartbeat';
}

export type JobState = 'running' | 'done' | 'error' | 'canceled' | 'paused';

export interface JobEvent {
  type: 'job';
  jobId: string;
  state: JobState;
  /** 0..1 или null, если прогресс неизвестен */
  progress: number | null;
  /** Сколько байт уже скачано/записано */
  bytes?: number;
  /** Полный размер в байтах, если известен */
  totalBytes?: number;
  message?: string;
  outFile?: string;
}

export interface ThumbEvent {
  type: 'thumb';
  reqId: string;
  /** data:image/jpeg;base64,… или null, если кадр вытащить не удалось */
  dataUrl: string | null;
}

/** Прогресс обновления Downy */
export interface UpdateEvent {
  type: 'update';
  reqId: string;
  state: 'downloading' | 'installing' | 'done' | 'error';
  message?: string;
}

export interface ProbeMediaEvent {
  type: 'probe_media';
  reqId: string;
  results: ProbedMedia[];
}

/** Кусок записан (или файл открыт) — давай следующий с этого байта */
export interface PageAckEvent {
  type: 'page_ack';
  jobId: string;
  bytes: number;
}

export type CoAppEvent =
  | PongEvent
  | JobEvent
  | PickDirEvent
  | ThumbEvent
  | HeartbeatEvent
  | UpdateEvent
  | ProbeEvent
  | ProbeMediaEvent
  | PageAckEvent;
