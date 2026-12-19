/**
 * Ubah URL remote menjadi URL /proxy API supaya poster/iframe/stream tidak
 * terkena CORS, hotlink protection, atau X-Frame-Options.
 */
export function toProxyUrl(
  apiBaseUrl: string,
  url?: string | null,
  referer?: string | null
): string {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  if (/^(?:data|blob|javascript|about|mailto|tel):/i.test(raw)) return raw;
  if (raw.startsWith('/proxy?')) return raw;

  const base = apiBaseUrl.replace(/\/+$/, '');
  if (raw.startsWith(`${base}/proxy?`)) return raw;

  let normalized = raw;
  if (normalized.startsWith('//')) normalized = `https:${normalized}`;
  normalized = normalized.replace(/^http:\/\//i, 'https://');

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return raw;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return raw;

  const params = new URLSearchParams({ url: parsed.toString() });
  const cleanReferer = String(referer ?? '').trim();
  if (cleanReferer) params.set('referer', cleanReferer);
  return `${base}/proxy?${params.toString()}`;
}
