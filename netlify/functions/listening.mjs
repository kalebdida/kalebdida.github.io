// What Kal is listening to. ListenBrainz first (free, open, no key: LISTENBRAINZ_USER),
// Last.fm only as a fallback (LASTFM_API_KEY + LASTFM_USER; Last.fm now answers code 33,
// "Pro Required", unless the key's owner pays for Pro). Keys live only in Netlify env vars.
export const config = {
  path: '/listening',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip'] },
};

const ORIGIN = 'https://kalebdida.github.io';
const LB = 'https://api.listenbrainz.org/1/user/';

// ListenBrainz asks clients to say who they are; a slow answer must not outlast Netlify's 10 s limit
const LB_HEADERS = { Accept: 'application/json', 'User-Agent': 'kalebdida.github.io listening-pill/1.0' };
let lastGood = null;      // the last track this warm instance saw, shown if ListenBrainz is slow

// fetch hides the real cause one level down (ECONNRESET, ETIMEDOUT...)
const why = error => [error?.name, error?.message, error?.cause?.code ?? error?.cause?.message].filter(Boolean).join(' ');

async function fromListenBrainz(user, requestUpstream, timeoutMs = 7000) {
  const get = async path => {
    const ask = () => requestUpstream(new URL(LB + encodeURIComponent(user) + path), { signal: AbortSignal.timeout(timeoutMs), headers: LB_HEADERS });
    // a dropped connection fails in well under a second, so there is time to try once more; a real timeout is not retried
    const started = Date.now();
    const response = await ask().catch(async error => {
      if (Date.now() - started > 2500 || error?.name === 'TimeoutError') throw error;
      console.log(`[listening] retrying ${path}: ${why(error)}`);
      await new Promise(done => setTimeout(done, 250));
      return ask();
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      return { failed: { error: 'ListenBrainz unavailable', status: response.status, message: typeof problem.error === 'string' ? problem.error.slice(0, 200) : null } };
    }
    return { listens: [].concat((await response.json())?.payload?.listens ?? []) };
  };
  // ask for both at once: one slow wait instead of two in a row
  const [now, recent] = await Promise.allSettled([get('/playing-now'), get('/listens?count=1')]);
  const nowOk = now.status === 'fulfilled' && !now.value.failed;
  let playing = false, listen = null;
  if (nowOk && now.value.listens.length) { playing = true; listen = now.value.listens[0]; }
  else if (recent.status === 'fulfilled' && !recent.value.failed) listen = recent.value.listens[0] ?? null;
  else {
    const failed = [now, recent].map(r => r.status === 'fulfilled' ? r.value.failed : null).find(Boolean);
    if (lastGood) return { track: { ...lastGood, playing: false }, stale: true };
    if (failed) return { failed };
    throw new Error([now, recent].map(r => why(r.reason)).join(' / '));
  }
  if (!listen) return { track: null };
  const meta = listen.track_metadata ?? {};
  const info = meta.additional_info ?? {};
  const map = meta.mbid_mapping ?? {};
  const spotify = [].concat(info.spotify_id ?? [])[0];
  const url = [info.origin_url, spotify, map.recording_mbid && `https://musicbrainz.org/recording/${map.recording_mbid}`]
    .find(u => typeof u === 'string' && /^https:\/\//.test(u)) || `https://listenbrainz.org/user/${encodeURIComponent(user)}/`;
  const image = map.caa_release_mbid && map.caa_id ? `https://coverartarchive.org/release/${map.caa_release_mbid}/${map.caa_id}-250.jpg` : null;
  const track = {
    name: String(meta.track_name ?? ''),
    artist: String(meta.artist_name ?? ''),
    url,
    image,
    playing: playing || listen.playing_now === true,
    at: listen.listened_at ? Number(listen.listened_at) * 1000 : null,
  };
  lastGood = track;
  return { track };
}

export function forgetLastTrack() { lastGood = null; }   // for tests

async function fromLastFm(key, user, requestUpstream) {
  const url = new URL('https://ws.audioscrobbler.com/2.0/');
  url.search = new URLSearchParams({ method: 'user.getrecenttracks', user, api_key: key, format: 'json', limit: '1' });
  const response = await requestUpstream(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    // Last.fm explains failures with a code (6 = user not found, 10 = invalid key, 33 = Pro required); never contains the key
    const problem = await response.json().catch(() => ({}));
    return { failed: { error: 'Last.fm unavailable', status: response.status, lastfmCode: problem.error ?? null, lastfmMessage: typeof problem.message === 'string' ? problem.message.slice(0, 200) : null } };
  }
  const data = await response.json();
  const track = [].concat(data?.recenttracks?.track ?? [])[0];
  if (!track) return { track: null };
  // last.fm sends a grey star placeholder when it has no cover art; treat that as no image
  const art = [].concat(track.image ?? []).find(i => i.size === 'large')?.['#text'] || null;
  const image = art && !art.includes('2a96cbd8b46e442fc41c2b86b821562f') ? art : null;
  return {
    track: {
      name: String(track.name ?? ''),
      artist: String(track.artist?.['#text'] ?? track.artist?.name ?? ''),
      url: String(track.url ?? ''),
      image,
      playing: track['@attr']?.nowplaying === 'true',
      at: track.date?.uts ? Number(track.date.uts) * 1000 : null,
    },
  };
}

export async function listening(request, env = process.env, requestUpstream = fetch) {
  const headers = { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
  const origin = request.headers.get('Origin');
  if (origin && origin !== ORIGIN) return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), { status: 403, headers });
  headers['Access-Control-Allow-Origin'] = ORIGIN;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET' } });
  if (request.method !== 'GET') return new Response(JSON.stringify({ ok: false }), { status: 405, headers });
  const reply = (body, status = 200, cache = 'public, max-age=30') => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Cache-Control': cache } });

  const lbUser = (env.LISTENBRAINZ_USER || '').trim();
  const key = env.LASTFM_API_KEY, fmUser = env.LASTFM_USER;
  if (!lbUser && !(key && fmUser)) { console.log('[listening] not configured'); return reply({ ok: false, configured: false }, 200, 'no-store'); }
  try {
    const result = lbUser ? await fromListenBrainz(lbUser, requestUpstream) : await fromLastFm(key, fmUser, requestUpstream);
    // one line per request in Netlify's function logs (no keys, just what happened)
    console.log(`[listening] source=${lbUser ? 'listenbrainz' : 'lastfm'} ${result.failed ? `failed status=${result.failed.status} ${result.failed.message ?? result.failed.lastfmMessage ?? ''}` : result.track ? `track playing=${result.track.playing}` : 'no track on record'}`);
    if (result.failed) return reply({ ok: false, source: lbUser ? 'listenbrainz' : 'lastfm', ...result.failed }, 502, 'no-store');
    return reply({ ok: true, track: result.track, ...(result.stale ? { stale: true } : {}) });
  } catch (error) {
    console.log(`[listening] source=${lbUser ? 'listenbrainz' : 'lastfm'} error ${error instanceof Error ? error.message : ''}`);
    return reply({ ok: false, error: lbUser ? 'ListenBrainz unavailable' : 'Last.fm unavailable' }, 502, 'no-store');
  }
}

export default request => listening(request);
