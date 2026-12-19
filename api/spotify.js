#!/usr/bin/env node

/*
# Name : Spotify Download, Play, Search
# Type : CJS
# Url : https://spotify.com, https://spotidown.org
# Source : https://whatsapp.com/channel/0029VbDWBmtA89MamPba8q3f
*/

/* Example
# node spotify.js -search lean on(judul)
# node spotify.js -play lean on(judul)
# node spotify.js -download https://open.spotify.com/intl-id/track/xxx (track url)
*/
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const axios = require('axios');
const FormData = require('form-data');

const UPLOAD_URL = 'https://rizkyrohan.ai.id/uploads';

const MIME = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
};

const ENDPOINT = "https://spotidown.org/wp-json/test-spotify-downloader/v1/download";

function isValidSpotifyUrl(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (host === "spotify.com" || host.endsWith(".spotify.com")) &&
      (parsed.protocol === "https:" || parsed.protocol === "http:");
  } catch (_) {
    return false;
  }
}

function extractUrlCandidate(raw, responseData) {
  if (typeof raw === "string" && raw.trim()) {
    const str = raw.trim();
    if (/^https?:\/\//i.test(str) || str.startsWith("/") || str.startsWith("data:")) {
      return str;
    }
  }
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) {
    const keys = ["url", "download_url", "downloadUrl", "stream_url", "streamUrl", "link", "file", "src"];
    for (const k of keys) {
      if (typeof raw[k] === "string" && raw[k].trim()) {
        return raw[k].trim();
      }
    }
    if (raw.data && typeof raw.data === "object") {
      return extractUrlCandidate(raw.data, responseData);
    }
  }
  if (responseData && typeof responseData === "object" && !Buffer.isBuffer(responseData)) {
    const keys = ["url", "download_url", "downloadUrl", "stream_url", "streamUrl", "link", "file"];
    for (const k of keys) {
      if (typeof responseData[k] === "string" && responseData[k].trim()) {
        return responseData[k].trim();
      }
    }
  }
  return null;
}

async function dlScrape(input) {
  const spotifyUrl = typeof input === "string" ? input.trim() : "";

  if (!isValidSpotifyUrl(spotifyUrl)) {
    return {
      ok: false,
      error: "Input harus berupa URL Spotify yang valid.",
      status: 400,
      responseData: null
    };
  }

  try {
    const response = await axios.post(
      ENDPOINT,
      { spotify_url: spotifyUrl },
      {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, application/octet-stream, */*",
          Origin: "https://spotidown.org",
          Referer: "https://spotidown.org/",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        },
        responseType: "arraybuffer",
        timeout: 30000,
        validateStatus: () => true
      }
    );

    const status = response.status;
    const contentType = String(response.headers["content-type"] || "");
    const contentDisposition = String(response.headers["content-disposition"] || "");
    const rawBuffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || "");
    const textBody = rawBuffer.toString("utf8");

    let parsedJson = null;
    try {
      parsedJson = JSON.parse(textBody);
    } catch (_) {
      parsedJson = null;
    }

    if (status < 200 || status >= 300) {
      return {
        ok: false,
        error: `Request gagal dengan status HTTP ${status}.`,
        status,
        responseData: parsedJson !== null ? parsedJson : textBody.slice(0, 2000)
      };
    }

    const isBinaryAudioOrStream =
      contentType.includes("audio/") ||
      contentType.includes("application/octet-stream") ||
      contentDisposition.toLowerCase().includes("attachment");

    let downloadUrl = null;
    let dataPayload = null;

    if (parsedJson !== null) {
      dataPayload = parsedJson;
      downloadUrl = extractUrlCandidate(parsedJson, parsedJson);
    } else if (isBinaryAudioOrStream) {
      const base64Audio = rawBuffer.toString("base64");
      const mime = contentType.split(";")[0].trim() || "application/octet-stream";
      downloadUrl = `data:${mime};base64,${base64Audio}`;
      dataPayload = {
        contentType,
        contentDisposition: contentDisposition || null,
        sizeBytes: rawBuffer.length,
        base64: base64Audio
      };
    } else {
      downloadUrl = extractUrlCandidate(textBody, null);
      dataPayload = {
        contentType,
        raw: textBody
      };
    }

    const result = {
      spotify_url: spotifyUrl,
      downloadUrl,
      contentType,
      contentDisposition: contentDisposition || null
    };

    const output = {
      ok: true,
      source: ENDPOINT,
      input: spotifyUrl,
      status,
      data: dataPayload,
      result
    };

    if (downloadUrl) {
      output.media = [
        {
          type: contentType.includes("audio/") ? "audio" : "file",
          url: downloadUrl,
          contentType
        }
      ];
    }

    return output;
  } catch (err) {
    const res = err && err.response ? err.response : null;
    return {
      ok: false,
      error: err && err.message ? err.message : "Terjadi kesalahan saat menghubungi endpoint downloader.",
      status: res ? res.status : 0,
      responseData: res ? res.data : null
    };
  }
}


function parseJsonSafe(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    return null;
  }
}

function decodeHtmlEntities(str) {
  if (typeof str !== "string") return "";
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractSetCookies(setCookieHeader) {
  if (!setCookieHeader) return "";
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return list
    .map((entry) => String(entry || "").split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

function mergeCookies(existing, incoming) {
  const map = new Map();
  for (const src of [existing, incoming]) {
    if (!src || typeof src !== "string") continue;
    for (const part of src.split(";")) {
      const idx = part.indexOf("=");
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) map.set(k, v);
      }
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function extractTokenFromHtml(html) {
  if (typeof html !== "string" || !html) return null;

  const nextDataMatch = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (nextDataMatch && nextDataMatch[1]) {
    const nextData = parseJsonSafe(decodeHtmlEntities(nextDataMatch[1]));
    const sessionToken = nextData?.props?.pageProps?.state?.settings?.session?.accessToken;
    if (typeof sessionToken === "string" && sessionToken) {
      return sessionToken;
    }
  }

  const patterns = [
    /<script[^>]*id="session"[^>]*>([\s\S]*?)<\/script>/i,
    /<script[^>]*id="config"[^>]*>([\s\S]*?)<\/script>/i,
    /<script[^>]*id="initial-state"[^>]*>([\s\S]*?)<\/script>/i,
    /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi
  ];

  for (let i = 0; i < patterns.length; i++) {
    const re = patterns[i];
    if (re.global) {
      let m;
      while ((m = re.exec(html)) !== null) {
        const parsed = parseJsonSafe(decodeHtmlEntities(m[1]));
        if (parsed && typeof parsed === "object") {
          if (typeof parsed.accessToken === "string" && parsed.accessToken) return parsed.accessToken;
          if (parsed.session && typeof parsed.session.accessToken === "string" && parsed.session.accessToken) {
            return parsed.session.accessToken;
          }
        }
      }
    } else {
      const match = html.match(re);
      if (match && match[1]) {
        const parsed = parseJsonSafe(decodeHtmlEntities(match[1]));
        if (parsed && typeof parsed === "object") {
          if (typeof parsed.accessToken === "string" && parsed.accessToken) return parsed.accessToken;
          if (parsed.session && typeof parsed.session.accessToken === "string" && parsed.session.accessToken) {
            return parsed.session.accessToken;
          }
        }
      }
    }
  }

  const inlineMatch = html.match(/"accessToken"\s*:\s*"([A-Za-z0-9._-]{20,})"/);
  return inlineMatch && inlineMatch[1] ? inlineMatch[1] : null;
}

function extractClientIdFromHtml(html) {
  if (typeof html !== "string" || !html) return null;
  const nextDataMatch = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (nextDataMatch && nextDataMatch[1]) {
    const nextData = parseJsonSafe(decodeHtmlEntities(nextDataMatch[1]));
    const cid =
      nextData?.props?.pageProps?.state?.settings?.clientId ||
      nextData?.props?.pageProps?.state?.config?.clientId;
    if (typeof cid === "string" && cid) return cid;
  }
  const m = html.match(/"clientId"\s*:\s*"([a-f0-9]{32})"/i) || html.match(/client_id=([a-f0-9]{32})/i);
  return m && m[1] ? m[1] : null;
}

function pickCover(sources) {
  if (!Array.isArray(sources)) return null;
  const valid = sources.filter((s) => s && typeof s.url === "string" && s.url);
  if (!valid.length) return null;
  const sorted = [...valid].sort(
    (a, b) => (Number(b.width || b.height) || 0) - (Number(a.width || a.height) || 0)
  );
  return sorted[0].url;
}

function normalizeSearchItem(node) {
  if (!node || typeof node !== "object") return null;
  const data = node.data && typeof node.data === "object" ? node.data : node;
  const uri = typeof data.uri === "string" ? data.uri : typeof node.uri === "string" ? node.uri : "";
  const name = typeof data.name === "string" ? data.name : typeof node.name === "string" ? node.name : "";

  if (!uri || !name || !uri.startsWith("spotify:")) return null;

  const rawType = data.__typename || node.__typename || "";
  const type =
    rawType ||
    (uri.includes(":track:")
      ? "Track"
      : uri.includes(":album:")
        ? "Album"
        : uri.includes(":artist:")
          ? "Artist"
          : uri.includes(":playlist:")
            ? "Playlist"
            : uri.includes(":episode:")
              ? "Episode"
              : uri.includes(":show:")
                ? "Show"
                : "Item");

  let artists = [];
  if (Array.isArray(data.artists?.items)) {
    artists = data.artists.items
      .map((a) => a?.profile?.name || a?.name)
      .filter(Boolean);
  } else if (Array.isArray(data.artists)) {
    artists = data.artists.map((a) => a?.name).filter(Boolean);
  } else if (data.ownerV2?.data?.name) {
    artists = [data.ownerV2.data.name];
  } else if (data.publisher?.name) {
    artists = [data.publisher.name];
  }

  let cover = null;
  if (Array.isArray(data.albumOfTrack?.coverArt?.sources)) {
    cover = pickCover(data.albumOfTrack.coverArt.sources);
  } else if (Array.isArray(data.coverArt?.sources)) {
    cover = pickCover(data.coverArt.sources);
  } else if (Array.isArray(data.visuals?.avatarImage?.sources)) {
    cover = pickCover(data.visuals.avatarImage.sources);
  } else if (Array.isArray(data.images?.items)) {
    cover = pickCover(data.images.items.flatMap((img) => img?.sources || []));
  }

  const parts = uri.split(":");
  const id = parts[parts.length - 1] || "";
  const entitySegment = parts[1] || "track";
  const url = id ? `https://open.spotify.com/${entitySegment}/${id}` : "";

  return {
    type: String(type).toLowerCase(),
    id,
    name,
    artists,
    url,
    uri,
    cover
  };
}

function collectSearchItemsFromGraphql(payload, limit = 5) {
  const results = [];
  const seen = new Set();

  function pushItem(candidate) {
    if (results.length >= limit) return;
    const normalized = normalizeSearchItem(candidate);
    if (!normalized) return;
    if (seen.has(normalized.uri)) return;
    seen.add(normalized.uri);
    results.push(normalized);
  }

  const searchV2 = payload?.data?.searchV2;
  if (searchV2 && typeof searchV2 === "object") {
    if (Array.isArray(searchV2.topResultsV2?.itemsV2)) {
      for (const entry of searchV2.topResultsV2.itemsV2) {
        pushItem(entry?.item || entry);
      }
    }
    const buckets = ["tracksV2", "artists", "albumsV2", "playlists", "episodes", "podcasts"];
    for (const bucket of buckets) {
      const list = searchV2[bucket]?.items;
      if (Array.isArray(list)) {
        for (const entry of list) {
          pushItem(entry?.item || entry);
        }
      }
    }
  }

  function walk(node, depth = 0) {
    if (!node || typeof node !== "object" || depth > 9 || results.length >= limit) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (results.length >= limit) break;
        walk(item, depth + 1);
      }
      return;
    }
    pushItem(node);
    for (const key of Object.keys(node)) {
      if (results.length >= limit) break;
      walk(node[key], depth + 1);
    }
  }

  if (results.length < limit) {
    walk(payload, 0);
  }

  return results.slice(0, limit);
}

async function getAnonymousSession(userAgent) {
  let cookieString = "";
  let accessToken = null;
  let clientId = null;

  try {
    await axios.get("https://open.spotifycdn.com/api/server-time", {
      headers: {
        "User-Agent": userAgent,
        Accept: "application/json,text/plain,*/*"
      },
      timeout: 6000,
      validateStatus: () => true
    });
  } catch (_) {}

  const pageCandidates = [
    "https://open.spotify.com/embed/track/7qiZfU4dY1lWllzX7mPBI3",
    "https://open.spotify.com/"
  ];

  for (const pageUrl of pageCandidates) {
    try {
      const pageRes = await axios.get(pageUrl, {
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        },
        timeout: 10000,
        validateStatus: () => true
      });
      cookieString = mergeCookies(cookieString, extractSetCookies(pageRes.headers?.["set-cookie"]));
      const html = typeof pageRes.data === "string" ? pageRes.data : "";
      if (!clientId) clientId = extractClientIdFromHtml(html);
      if (!accessToken) accessToken = extractTokenFromHtml(html);
      if (accessToken) break;
    } catch (_) {}
  }

  if (!accessToken) {
    const tokenEndpoints = [
      "https://open.spotify.com/api/token?reason=init&productType=web-player",
      "https://open.spotify.com/get_access_token?reason=transport&productType=web-player",
      "https://open.spotifycdn.com/api/token"
    ];

    for (const endpoint of tokenEndpoints) {
      try {
        const res = await axios.get(endpoint, {
          headers: {
            "User-Agent": userAgent,
            Accept: "application/json, text/plain, */*",
            Referer: "https://open.spotify.com/",
            Origin: "https://open.spotify.com",
            ...(cookieString ? { Cookie: cookieString } : {})
          },
          timeout: 8000,
          validateStatus: () => true
        });
        cookieString = mergeCookies(cookieString, extractSetCookies(res.headers?.["set-cookie"]));
        const body = parseJsonSafe(res.data);
        if (body && typeof body === "object") {
          if (!accessToken && typeof body.accessToken === "string" && body.accessToken) {
            accessToken = body.accessToken;
          }
          if (!clientId && typeof body.clientId === "string" && body.clientId) {
            clientId = body.clientId;
          }
          if (accessToken) break;
        }
      } catch (_) {}
    }
  }

  let clientToken = null;
  if (clientId) {
    try {
      const ctRes = await axios.post(
        "https://clienttoken.spotify.com/v1/clienttoken",
        {
          client_data: {
            client_version: "1.2.50.0",
            client_id: clientId,
            js_sdk_data: {
              device_brand: "unknown",
              device_model: "unknown",
              os: "windows",
              os_version: "NT 10.0",
              device_id: "00000000-0000-4000-8000-000000000000",
              device_type: "computer"
            }
          }
        },
        {
          headers: {
            "User-Agent": userAgent,
            Accept: "application/json",
            "Content-Type": "application/json",
            Origin: "https://open.spotify.com",
            Referer: "https://open.spotify.com/"
          },
          timeout: 8000,
          validateStatus: () => true
        }
      );
      const ctBody = parseJsonSafe(ctRes.data);
      if (ctBody?.granted_token?.token) {
        clientToken = ctBody.granted_token.token;
      }
    } catch (_) {}
  }

  return { accessToken, clientToken, cookieString };
}

async function searchScrape(input) {
  const query = typeof input === "string" ? input.trim() : String(input || "").trim();
  const pathfinderEndpoint = "https://api-partner.spotify.com/pathfinder/v1/query";
  const limit = 5;

  if (!query) {
    return {
      ok: false,
      status: 400,
      input,
      error: "Query pencarian tidak boleh kosong."
    };
  }

  const userAgent =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  try {
    const session = await getAnonymousSession(userAgent);
    let lastStatus = 401;
    let items = [];

    if (session.accessToken) {
      const graphqlHeaders = {
        "User-Agent": userAgent,
        Accept: "application/json",
        "Content-Type": "application/json;charset=UTF-8",
        Authorization: `Bearer ${session.accessToken}`,
        "app-platform": "WebPlayer",
        "spotify-app-version": "1.2.50.0",
        Origin: "https://open.spotify.com",
        Referer: "https://open.spotify.com/",
        ...(session.clientToken ? { "client-token": session.clientToken } : {}),
        ...(session.cookieString ? { Cookie: session.cookieString } : {})
      };

      const variables = {
        searchTerm: query,
        offset: 0,
        limit,
        numberOfTopResults: limit,
        includeAudiobooks: false,
        includeArtistHasConcertsField: false,
        includePreReleases: false,
        includeLocalConcertsField: false
      };

      const extensions = {
        persistedQuery: {
          version: 1,
          sha256Hash: "fcad5a3e0d5af727fb76966f06971c19cfa2275e6ff7671196753e008611873c"
        }
      };

      let apiRes = await axios.post(
        pathfinderEndpoint,
        {
          operationName: "searchDesktop",
          variables,
          extensions
        },
        {
          headers: graphqlHeaders,
          timeout: 12000,
          validateStatus: () => true
        }
      );

      if (apiRes.status < 200 || apiRes.status >= 300 || !parseJsonSafe(apiRes.data)?.data) {
        const getUrl = `${pathfinderEndpoint}?operationName=searchDesktop&variables=${encodeURIComponent(
          JSON.stringify(variables)
        )}&extensions=${encodeURIComponent(JSON.stringify(extensions))}`;

        apiRes = await axios.get(getUrl, {
          headers: graphqlHeaders,
          timeout: 12000,
          validateStatus: () => true
        });
      }

      lastStatus = apiRes.status || lastStatus;
      const lastPayload = parseJsonSafe(apiRes.data) || null;
      if (lastPayload && typeof lastPayload === "object") {
        items = collectSearchItemsFromGraphql(lastPayload, limit);
      }

      if (items.length === 0) {
        const webApiUrl = `https://api.spotify.com/v1/search?q=${encodeURIComponent(
          query
        )}&type=track,artist,album,playlist&limit=${limit}`;

        const fallbackRes = await axios.get(webApiUrl, {
          headers: {
            "User-Agent": userAgent,
            Accept: "application/json",
            Authorization: `Bearer ${session.accessToken}`,
            Origin: "https://open.spotify.com",
            Referer: "https://open.spotify.com/"
          },
          timeout: 12000,
          validateStatus: () => true
        });

        lastStatus = fallbackRes.status || lastStatus;
        const fbData = parseJsonSafe(fallbackRes.data);

        if (fbData && typeof fbData === "object") {
          const collected = [];
          const seen = new Set();
          const groups = ["tracks", "artists", "albums", "playlists"];

          for (const group of groups) {
            const list = fbData[group]?.items;
            if (!Array.isArray(list)) continue;
            for (const entry of list) {
              if (!entry || !entry.uri || !entry.name) continue;
              if (seen.has(entry.uri)) continue;
              seen.add(entry.uri);

              const parts = String(entry.uri).split(":");
              const id = entry.id || parts[parts.length - 1] || "";
              const entitySegment = parts[1] || "track";
              const url = id ? `https://open.spotify.com/${entitySegment}/${id}` : "";
              const artists = Array.isArray(entry.artists)
                ? entry.artists.map((a) => a?.name).filter(Boolean)
                : entry.owner?.display_name
                  ? [entry.owner.display_name]
                  : [];
              const cover = Array.isArray(entry.album?.images)
                ? pickCover(entry.album.images)
                : Array.isArray(entry.images)
                  ? pickCover(entry.images)
                  : null;

              collected.push({
                type: String(entry.type || "item").toLowerCase(),
                id,
                name: entry.name,
                artists,
                url,
                uri: entry.uri,
                cover
              });
              if (collected.length >= limit) break;
            }
            if (collected.length >= limit) break;
          }
          items = collected.slice(0, limit);
        }
      }
    }

    if (items.length === 0) {
      return {
        ok: false,
        status: session.accessToken ? lastStatus || 404 : 401,
        query,
        error: session.accessToken
          ? "Hasil pencarian kosong atau endpoint Pathfinder membutuhkan pembaruan token/hash."
          : "Gagal mendapatkan accessToken sesi Web Player Spotify untuk melakukan pencarian."
      };
    }

    return {
      ok: true,
      status: lastStatus || 200,
      query,
      count: items.length,
      items: items.slice(0, limit)
    };
  } catch (err) {
    return {
      ok: false,
      status: err?.response?.status || 500,
      query,
      error: err?.message || "Terjadi kesalahan saat melakukan pencarian Spotify."
    };
  }
}

async function uploadFile(filePath) {
  try {
    const form = new FormData();
    const ext = path.extname(filePath).toLowerCase();

    form.append('file', fs.createReadStream(filePath), {
      filename: path.basename(filePath),
      contentType: MIME[ext] || 'application/octet-stream',
    });

    const { data } = await axios.post(UPLOAD_URL, form, {
      headers: {
        ...form.getHeaders(),
        Accept: 'application/json, text/plain, */*',
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    });

    if (data && data.success === false) throw new Error(data.message || 'Upload gagal');
    return data;
  } catch (err) {
    if (err.response) {
      throw new Error(
        `Upload gagal (${err.response.status}): ${err.response.data?.message || JSON.stringify(err.response.data)}`
      );
    }
    throw new Error(err.message.startsWith('Upload gagal') ? err.message : 'Upload gagal: ' + err.message);
  }
}

function extractUrl(data) {
  if (!data) return null;
  if (typeof data === 'string') return /^https?:\/\//.test(data) ? data : null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = extractUrl(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof data === 'object') {
    for (const k of ['url', 'directUrl', 'fileUrl', 'file', 'link']) {
      if (typeof data[k] === 'string' && /^https?:\/\//.test(data[k])) return data[k];
    }
    for (const k of Object.keys(data)) {
      const found = extractUrl(data[k]);
      if (found) return found;
    }
  }
  return null;
}

function extFromMime(mime) {
  mime = (mime || '').toLowerCase();
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  if (mime.includes('mp4') || mime.includes('m4a')) return '.m4a';
  if (mime.includes('aac')) return '.aac';
  if (mime.includes('ogg')) return '.ogg';
  if (mime.includes('wav')) return '.wav';
  if (mime.includes('flac')) return '.flac';
  return '.m4a';
}

async function getAudioBuffer(result) {
  const b64 = result.data && result.data.base64;
  if (b64) return Buffer.from(b64, 'base64');

  const url = result.result && result.result.downloadUrl;
  if (!url) throw new Error('Scraper tidak mengembalikan audio atau URL download.');

  if (url.startsWith('data:')) {
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  }
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 60000 });
  return Buffer.from(res.data);
}

function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function trackId(url) {
  const m = url.match(/track\/([A-Za-z0-9]+)/);
  return m ? m[1] : Date.now().toString();
}

async function downloadAndUpload(url, { wantMp3 = false, keep = false } = {}) {
  const result = await dlScrape(url);
  if (!result.ok) {
    throw new Error(`${result.error}${result.responseData ? ' -> ' + JSON.stringify(result.responseData) : ''}`);
  }

  const buffer = await getAudioBuffer(result);
  const mime = (result.result.contentType || 'audio/mp4').split(';')[0].trim();
  const baseName = `spotify-${trackId(url)}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spotifydl-'));

  try {
    let audioPath = path.join(tmpDir, baseName + extFromMime(mime));
    fs.writeFileSync(audioPath, buffer);

    if (wantMp3 && !audioPath.endsWith('.mp3') && hasFfmpeg()) {
      const mp3Path = path.join(tmpDir, baseName + '.mp3');
      execFileSync('ffmpeg', ['-y', '-i', audioPath, '-vn', '-codec:a', 'libmp3lame', '-b:a', '192k', mp3Path], {
        stdio: 'ignore',
      });
      audioPath = mp3Path;
    }

    const data = await uploadFile(audioPath);

    let localFile = null;
    if (keep) {
      localFile = path.join(process.cwd(), path.basename(audioPath));
      fs.copyFileSync(audioPath, localFile);
    }

    return {
      ok: true,
      input: url,
      file: path.basename(audioPath),
      contentType: MIME[path.extname(audioPath)] || mime,
      sizeBytes: fs.statSync(audioPath).size,
      url: extractUrl(data),
      upload: data,
      localFile,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}


function extFromMime(mime) {
  mime = String(mime || '').toLowerCase();
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  if (mime.includes('aac')) return '.aac';
  if (mime.includes('ogg')) return '.ogg';
  if (mime.includes('wav')) return '.wav';
  if (mime.includes('flac')) return '.flac';
  return '.m4a';
}

async function uploadAudioBuffer(buffer, mime, filename) {
  const form = new FormData();
  form.append('file', buffer, {
    filename,
    contentType: mime || 'application/octet-stream'
  });
  const response = await axios.post(UPLOAD_URL, form, {
    headers: { ...form.getHeaders(), Accept: 'application/json, text/plain, */*' },
    timeout: 55000,
    maxContentLength: Infinity,
    maxBodyLength: Infinity
  });
  if (response.data?.success === false) throw new Error(response.data.message || 'Upload audio gagal.');
  const url = extractUrl(response.data);
  if (!url) throw new Error('Layanan upload tidak mengembalikan URL file.');
  return { url, upload: response.data };
}

async function downloadTrack(url) {
  if (!isValidSpotifyUrl(url) || !/(?:\/intl-[a-z]{2}(?:-[a-z]{2})?)?\/track\/[A-Za-z0-9]+(?:[/?#]|$)/i.test(url)) {
    throw new Error('Masukkan URL track Spotify yang valid (open.spotify.com/track/...).');
  }
  const result = await dlScrape(url);
  if (!result.ok) throw new Error(result.error || 'Gagal mengambil audio Spotify.');
  let buffer;
  const b64 = result.data?.base64;
  const mediaUrl = result.result?.downloadUrl;
  if (b64) buffer = Buffer.from(b64, 'base64');
  else if (mediaUrl?.startsWith('data:')) buffer = Buffer.from(mediaUrl.slice(mediaUrl.indexOf(',') + 1), 'base64');
  else if (mediaUrl) {
    const audioResponse = await axios.get(mediaUrl, {
      responseType: 'arraybuffer', timeout: 50000,
      maxContentLength: 30 * 1024 * 1024
    });
    buffer = Buffer.from(audioResponse.data);
  } else throw new Error('Scraper tidak mengembalikan audio.');
  if (!buffer.length || buffer.length > 30 * 1024 * 1024) throw new Error('Ukuran audio kosong atau melebihi batas 30 MB.');
  const mime = String(result.result?.contentType || 'audio/mp4').split(';')[0];
  const ext = extFromMime(mime);
  const uploaded = await uploadAudioBuffer(buffer, mime, `spotify-${Date.now()}${ext}`);
  return { ok: true, url: uploaded.url, filename: `spotify${ext}`, mime, sizeBytes: buffer.length };
}

module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST', 'OPTIONS']);
  try {
    checkRateLimit(req, 'spotify');
    await assertSiteOpen();
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const action = String(body.action || '').toLowerCase();
    let output;
    if (action === 'search') {
      output = await searchScrape(String(body.query || ''));
      if (!output.ok) return sendJson(res, output.status || 502, { status: false, message: output.error, data: output });
      await recordRequest({ req, platform: 'spotify-search', success: true });
      return sendJson(res, 200, { status: true, action, data: output });
    }
    if (action === 'download') {
      output = await downloadTrack(String(body.url || ''));
      await recordRequest({ req, platform: 'spotify-download', success: true });
      return sendJson(res, 200, { status: true, action, data: output });
    }
    return sendJson(res, 400, { status: false, message: 'Action harus search atau download.' });
  } catch (error) {
    if (error.code !== 'RATE_LIMITED') {
      await recordError({ req, platform: 'spotify', error });
      await recordRequest({ req, platform: 'spotify', success: false, error: error.message });
    }
    if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
    const status = error.statusCode || (error.code === 'SITE_CLOSED' ? 503 : 500);
    return sendJson(res, status, { status: false, message: error.message || 'Spotify API gagal diproses.' });
  }
};
