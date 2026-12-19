/**
 * Tipe data publik SDK SnyderAPI.
 * Bentuk envelope mengikuti kontrak API: { ok, status, source, data, error, meta }.
 */

export interface StreamMeta {
  provider?: string;
  action?: string;
  cacheTtl?: number;
  cached?: boolean;
  stale?: boolean;
  staleReason?: string;
  fetchedAt?: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface StreamErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface Envelope<T> {
  ok: boolean;
  status: boolean;
  source: string | null;
  data: T;
  error: StreamErrorPayload | null;
  meta: StreamMeta;
  /** Field kompatibilitas lama di level atas (pagination, query, genreId). */
  pagination?: unknown;
  query?: string;
  genreId?: string;
}

export interface ProviderInfo {
  id: string;
  name: string;
  description?: string;
  aliases: string[];
  baseUrl?: string;
  actions: string[];
}

export interface AnimeCard {
  title: string;
  animeId?: string;
  otakudesuUrl?: string;
  donghiveUrl?: string;
  poster?: string;
  score?: string;
  status?: string;
  genreList?: Array<{ title: string; genreId: string }>;
  [key: string]: unknown;
}

export interface EpisodeCard {
  title: string;
  episodeId: string;
  [key: string]: unknown;
}

export interface AnimeDetails {
  title?: string;
  japanese?: string;
  score?: string;
  status?: string;
  episodes?: string;
  duration?: string;
  aired?: string;
  studios?: string;
  poster?: string;
  synopsis?: { paragraphList?: string[] };
  genreList?: Array<{ title: string; genreId: string }>;
  episodeList?: EpisodeCard[];
  [key: string]: unknown;
}

export interface HomeData {
  ongoing?: { animeList: AnimeCard[] };
  complete?: { animeList: AnimeCard[] };
  [key: string]: unknown;
}

export interface SearchData {
  animeList: AnimeCard[];
}

export interface DetailData {
  details: AnimeDetails;
  recommendedAnimeList?: AnimeCard[];
}

export interface ServerEntry {
  title: string;
  serverId: string;
}

export interface QualityEntry {
  title: string;
  serverList: ServerEntry[];
}

export interface EpisodeData {
  details: AnimeDetails & {
    animeId?: string;
    defaultStreamingUrl?: string;
    hasNextEpisode?: boolean;
    server?: { qualityList: QualityEntry[] };
    download?: Record<string, unknown>;
  };
}

export interface ServerData {
  url: string;
}

export interface ListData {
  animeList: AnimeCard[];
}

export interface Pagination {
  currentPage?: number;
  hasPrevPage?: boolean;
  prevPage?: number | null;
  hasNextPage?: boolean;
  nextPage?: number | null;
  totalPage?: number;
  [key: string]: unknown;
}
