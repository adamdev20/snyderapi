import { SnyderApiError, errorFromPayload } from './errors.js';
import { toProxyUrl } from './proxy-url.js';
import type {
  DetailData,
  Envelope,
  EpisodeData,
  HomeData,
  ListData,
  ProviderInfo,
  SearchData,
  ServerData
} from './types.js';

export const DEFAULT_BASE_URL = 'https://apiv2.adamsnyder.my.id';

export type ProviderKey = 'otakudesu' | 'donghive';
export type ProviderAlias = ProviderKey | 'anime' | 'donghua';

export interface SnyderApiOptions {
  /** Base URL API, default https://apiv2.adamsnyder.my.id */
  baseUrl?: string;
  /** Timeout per request dalam ms (default 30000). */
  timeoutMs?: number;
  /** API key opsional; dikirim sebagai header X-API-Key agar kuota lebih tinggi. */
  apiKey?: string;
  /** Header tambahan (mis. Authorization khusus). */
  headers?: Record<string, string>;
  /** Implementasi fetch kustom (berguna untuk test atau runtime non-browser). */
  fetch?: typeof fetch;
}

export interface RequestOptions {
  signal?: AbortSignal;
  cache?: RequestCache;
}

export interface ListParams {
  page?: number;
}

export interface SearchParams {
  q: string;
  page?: number;
}

export interface GenreParams {
  id: string;
  page?: number;
}

export interface DetailParams {
  id: string;
}

export interface EpisodeParams {
  id: string;
}

export interface ServerParams {
  id: string;
  /** Episode pemilik serverId; bila diisi, SDK bisa memuat ulang episode saat resolve gagal. */
  episodeId?: string;
}

const PROVIDER_ALIASES: Record<string, ProviderKey> = {
  otakudesu: 'otakudesu',
  anime: 'otakudesu',
  donghive: 'donghive',
  donghua: 'donghive'
};

/** Normalisasi alias provider (`anime` → `otakudesu`, `donghua` → `donghive`). */
export function resolveProvider(provider: ProviderAlias | string): ProviderKey {
  const key = String(provider ?? '').trim().toLowerCase();
  const resolved = PROVIDER_ALIASES[key];
  if (!resolved) {
    throw new SnyderApiError('VALIDATION_ERROR', `Provider "${provider}" tidak dikenal.`, {
      details: { provider, availableProviders: ['otakudesu', 'donghive', 'anime', 'donghua'] }
    });
  }
  return resolved;
}

function buildQuery(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function readRetryAfter(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (!raw) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export class SnyderApi {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly apiKey?: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly fetchImpl: typeof fetch;

  constructor(options: SnyderApiOptions = {}) {
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.apiKey = options.apiKey?.trim() || undefined;
    this.defaultHeaders = {
      Accept: 'application/json',
      ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}),
      ...(options.headers ?? {})
    };
    const impl = options.fetch ?? globalThis.fetch;
    if (typeof impl !== 'function') {
      throw new SnyderApiError('ENVIRONMENT_ERROR', 'fetch tidak tersedia; teruskan opsi fetch.');
    }
    this.fetchImpl = impl;
  }

  /** Path lengkap untuk sebuah endpoint (berguna untuk debug atau <a href>). */
  url(provider: ProviderAlias | string, action: string, params: Record<string, string | number | null | undefined> = {}): string {
    const id = resolveProvider(provider);
    return `${this.baseUrl}/api/stream/${encodeURIComponent(id)}/${encodeURIComponent(action)}${buildQuery(params)}`;
  }

  /** Panggilan generik ke endpoint provider apa pun. */
  async request<T>(
    provider: ProviderAlias | string,
    action: string,
    params: Record<string, string | number | null | undefined> = {},
    options: RequestOptions = {}
  ): Promise<Envelope<T>> {
    return this.send<T>(this.url(provider, action, params), options);
  }

  private async send<T>(url: string, options: RequestOptions): Promise<Envelope<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const external = options.signal;
    const onAbort = () => controller.abort();
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onAbort, { once: true });
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: this.defaultHeaders,
        signal: controller.signal,
        ...(options.cache ? { cache: options.cache } : {})
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new SnyderApiError('REQUEST_TIMEOUT', 'Permintaan melewati batas waktu.', {
          cause: error
        });
      }
      throw new SnyderApiError('NETWORK_ERROR', 'Gagal terhubung ke API. Periksa koneksi internet.', {
        cause: error
      });
    } finally {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    }

    const rawText = await response.text().catch(() => '');
    let payload: unknown = null;
    if (rawText) {
      try {
        payload = JSON.parse(rawText);
      } catch {
        payload = null;
      }
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new SnyderApiError('PARSE_FAILED', `Respons API bukan JSON yang valid (HTTP ${response.status}).`, {
        httpStatus: response.status
      });
    }

    const record = payload as Envelope<T> & Record<string, unknown>;
    if (record.ok === false || record.error || !response.ok) {
      throw errorFromPayload(record, response.status || 500, readRetryAfter(response));
    }

    return record;
  }

  private data<T>(envelope: Envelope<T>): T {
    return envelope.data;
  }

  // ---------------------------------------------------------------------------
  // Provider & kesehatan
  // ---------------------------------------------------------------------------

  async providers(options: RequestOptions = {}): Promise<ProviderInfo[]> {
    const envelope = await this.send<{ providers?: ProviderInfo[] }>(
      `${this.baseUrl}/api/stream/providers`,
      options
    );
    return Array.isArray(envelope.data?.providers) ? envelope.data.providers : [];
  }

  async health(options: RequestOptions = {}): Promise<Record<string, unknown>> {
    const envelope = await this.send<Record<string, unknown>>(`${this.baseUrl}/health`, options);
    return envelope.data;
  }

  // ---------------------------------------------------------------------------
  // Aksi umum
  // ---------------------------------------------------------------------------

  async home(provider: ProviderAlias, options: RequestOptions = {}): Promise<HomeData> {
    return this.data(await this.request<HomeData>(provider, 'home', {}, options));
  }

  async ongoing(provider: ProviderAlias, params: ListParams = {}, options: RequestOptions = {}) {
    return this.request<ListData>(provider, 'ongoing', { page: params.page }, options);
  }

  async completed(provider: ProviderAlias, params: ListParams = {}, options: RequestOptions = {}) {
    return this.request<ListData>(provider, 'completed', { page: params.page }, options);
  }

  async schedule(provider: ProviderAlias, options: RequestOptions = {}): Promise<unknown> {
    return this.data(await this.request<unknown>(provider, 'schedule', {}, options));
  }

  async search(provider: ProviderAlias, params: SearchParams, options: RequestOptions = {}) {
    const q = String(params.q ?? '').trim();
    if (!q) {
      throw new SnyderApiError('VALIDATION_ERROR', 'Parameter "q" wajib diisi untuk pencarian.');
    }
    return this.request<SearchData>(provider, 'search', { q, page: params.page }, options);
  }

  async list(provider: ProviderAlias, options: RequestOptions = {}): Promise<ListData> {
    return this.data(await this.request<ListData>(provider, 'list', {}, options));
  }

  async genres(provider: ProviderAlias, options: RequestOptions = {}): Promise<unknown> {
    return this.data(await this.request<unknown>(provider, 'genres', {}, options));
  }

  async genre(provider: ProviderAlias, params: GenreParams, options: RequestOptions = {}) {
    return this.request<ListData>(provider, 'genre', { id: params.id, page: params.page }, options);
  }

  // ---------------------------------------------------------------------------
  // Detail → episode → server
  // ---------------------------------------------------------------------------

  async detail(provider: ProviderAlias, params: DetailParams, options: RequestOptions = {}): Promise<DetailData> {
    return this.data(await this.request<DetailData>(provider, 'detail', { id: params.id }, options));
  }

  async episode(provider: ProviderAlias, params: EpisodeParams, options: RequestOptions = {}): Promise<EpisodeData> {
    return this.data(
      await this.request<EpisodeData>(provider, 'episode', { id: params.id }, {
        // Resolusi server berisi token/nonce sementara: jangan di-cache.
        cache: 'no-store',
        ...options
      })
    );
  }

  async server(provider: ProviderAlias, params: ServerParams, options: RequestOptions = {}): Promise<ServerData> {
    // serverId bersifat sesi sementara; bila gagal, muat ulang episode sekali
    // agar nonce/session baru terbentuk lalu ulangi resolve server.
    try {
      return await this.resolveServer(provider, params, options);
    } catch (error) {
      const retryable =
        error instanceof SnyderApiError &&
        !error.isRateLimited &&
        (error.isUpstreamError ||
          error.code === 'NONCE_FAILED' ||
          error.httpStatus === 404 ||
          error.httpStatus === 0);
      if (!retryable) throw error;

      await this.episode(provider, { id: params.episodeId ?? params.id }, options);
      return this.resolveServer(provider, params, options);
    }
  }

  private async resolveServer(
    provider: ProviderAlias,
    params: ServerParams,
    options: RequestOptions
  ): Promise<ServerData> {
    return this.data(
      await this.request<ServerData>(provider, 'server', { id: params.id }, {
        cache: 'no-store',
        ...options
      })
    );
  }

  /** Status API key yang dipakai (atau info anonim). */
  async keyStatus(options: RequestOptions = {}): Promise<Record<string, unknown>> {
    const envelope = await this.send<Record<string, unknown>>(`${this.baseUrl}/api/keys/me`, options);
    return envelope.data;
  }

  async batch(provider: ProviderAlias, params: { id: string }, options: RequestOptions = {}): Promise<unknown> {
    return this.data(await this.request<unknown>(provider, 'batch', { id: params.id }, options));
  }

  /** URL proxy untuk media (poster, iframe player, video). */
  proxyUrl(url?: string | null, referer?: string | null): string {
    return toProxyUrl(this.baseUrl, url, referer);
  }
}

/** Factory singkat: `const api = createSnyderApi({ baseUrl })`. */
export function createSnyderApi(options: SnyderApiOptions = {}): SnyderApi {
  return new SnyderApi(options);
}
