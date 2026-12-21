# snyderapi

SDK TypeScript kecil untuk [SnyderAPI Stream Scraper](https://github.com/adamdev20/stream-scraper-api): REST API anime (Otakudesu) dan donghua (Donghive).

## Install

```bash
npm install snyderapi
```

## Pemakaian

```ts
import { createSnyderApi, getFriendlyErrorMessage } from 'snyderapi';

const api = createSnyderApi(); // default https://apiv2.adamsnyder.my.id

// Cari anime
const hasil = await api.search('anime', { q: 'one piece' });
console.log(hasil.data.animeList[0].title);

// Detail → episode → server → URL player
const detail = await api.detail('anime', { id: '1piece-sub-indo' });
const episodeId = detail.details.episodeList?.[0]?.episodeId;
const episode = await api.episode('anime', { id: episodeId! });
const serverId = episode.details.server?.qualityList[0]?.serverList[0]?.serverId;
const server = await api.server('anime', { id: serverId! });
console.log(server.url);

// Poster lewat proxy API
const poster = api.proxyUrl(detail.details.poster);
```

Alias provider `anime`/`donghua` otomatis dipetakan ke `otakudesu`/`donghive`.

## Error handling

```ts
try {
  await api.home('anime');
} catch (error) {
  if (isSnyderApiError(error)) {
    console.log(error.code, error.httpStatus, error.details);
    if (error.isRateLimited) {
      await new Promise((r) => setTimeout(r, (error.retryAfterSeconds ?? 30) * 1000));
    }
    alert(getFriendlyErrorMessage(error));
  }
}
```

## Opsi

| Opsi | Default | Fungsi |
| --- | --- | --- |
| `baseUrl` | `https://apiv2.adamsnyder.my.id` | Base URL API |
| `timeoutMs` | `30000` | Timeout per request |
| `apiKey` | - | API key opsional; dikirim sebagai header `X-API-Key` agar kuota lebih tinggi |
| `headers` | `{ Accept: 'application/json' }` | Header tambahan |
| `fetch` | `globalThis.fetch` | Implementasi fetch kustom |

## Method

`providers`, `health`, `keyStatus`, `home`, `ongoing`, `completed`, `schedule`, `search`, `list`, `genres`, `genre`, `detail`, `episode`, `server`, `batch`, `proxyUrl`, dan `request()` generik.

`server()` menerima `{ id, episodeId? }`; bila `episodeId` diisi dan resolve server gagal (nonce/sesi sementara), SDK memuat ulang episode lalu mencoba sekali lagi.

## Development

```bash
npm install
npm run check   # typecheck + build + test
```
