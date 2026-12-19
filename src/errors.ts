import type { StreamErrorPayload, StreamMeta } from './types.js';

export interface SnyderApiErrorOptions {
  httpStatus?: number;
  details?: Record<string, unknown>;
  meta?: StreamMeta;
  retryAfterSeconds?: number;
  cause?: unknown;
}

/** Error terstruktur dari SDK; membawa kode error API dan status HTTP. */
export class SnyderApiError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;
  readonly meta?: StreamMeta;
  readonly retryAfterSeconds?: number;

  constructor(code: string, message: string, options: SnyderApiErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'SnyderApiError';
    this.code = code;
    this.httpStatus = options.httpStatus ?? 0;
    this.details = options.details;
    this.meta = options.meta;
    this.retryAfterSeconds = options.retryAfterSeconds;
    Object.setPrototypeOf(this, SnyderApiError.prototype);
  }

  /** `true` saat kuota rate limit habis; tunggu `retryAfterSeconds` lalu ulangi. */
  get isRateLimited(): boolean {
    return this.code === 'RATE_LIMITED' || this.httpStatus === 429;
  }

  /** `true` untuk error sumber upstream (bukan kesalahan pemakaian SDK). */
  get isUpstreamError(): boolean {
    return this.code.startsWith('UPSTREAM_') || this.code === 'PARSE_FAILED' || this.code === 'NONCE_FAILED';
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      httpStatus: this.httpStatus,
      ...(this.details ? { details: this.details } : {}),
      ...(this.retryAfterSeconds !== undefined ? { retryAfterSeconds: this.retryAfterSeconds } : {})
    };
  }
}

export function isSnyderApiError(error: unknown): error is SnyderApiError {
  return error instanceof SnyderApiError;
}

const FRIENDLY_MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: 'Permintaan tidak valid. Periksa kembali parameter yang dikirim.',
  RATE_LIMITED: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.',
  UPSTREAM_RATE_LIMITED: 'Sumber membatasi jumlah permintaan. Tunggu sebentar lalu coba lagi.',
  FORBIDDEN_HOST: 'Host media tidak diizinkan oleh proxy API.',
  UPSTREAM_BLOCKED: 'Sumber sedang memblokir permintaan. Coba lagi nanti.',
  UPSTREAM_TIMEOUT: 'Sumber terlalu lama merespons. Coba lagi.',
  UPSTREAM_ERROR: 'Terjadi gangguan saat mengambil data dari sumber.',
  PARSE_FAILED: 'Gagal membaca data dari sumber. Format halaman mungkin berubah.',
  UPSTREAM_NOT_FOUND: 'Data tidak ditemukan di sumber.',
  NONCE_FAILED: 'Sesi server sumber kedaluwarsa. Muat ulang episode.'
};

/** Pesan bahasa Indonesia yang siap ditampilkan di UI. */
export function getFriendlyErrorMessage(error: unknown): string {
  if (error instanceof SnyderApiError) {
    return FRIENDLY_MESSAGES[error.code] ?? error.message ?? 'Terjadi kesalahan.';
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError') return 'Permintaan dibatalkan karena terlalu lama.';
    if (error.name === 'TimeoutError') return 'Permintaan melewati batas waktu.';
    if (error instanceof TypeError) return 'Tidak dapat terhubung ke API. Periksa koneksi internet.';
    return error.message;
  }
  return 'Terjadi kesalahan yang tidak diketahui.';
}

export function statusToErrorCode(status: number): string {
  if (status === 400) return 'VALIDATION_ERROR';
  if (status === 403) return 'FORBIDDEN_HOST';
  if (status === 404) return 'ENDPOINT_NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 504) return 'UPSTREAM_TIMEOUT';
  if (status >= 500) return 'UPSTREAM_ERROR';
  return 'REQUEST_ERROR';
}

export function errorFromPayload(
  payload: { error?: StreamErrorPayload | null; meta?: StreamMeta } | null,
  httpStatus: number,
  retryAfterSeconds?: number
): SnyderApiError {
  const record = payload?.error ?? null;
  const code = record?.code || statusToErrorCode(httpStatus);
  const message = record?.message || `Permintaan API gagal (HTTP ${httpStatus}).`;
  return new SnyderApiError(code, message, {
    httpStatus,
    details: record?.details,
    meta: payload?.meta,
    retryAfterSeconds
  });
}
