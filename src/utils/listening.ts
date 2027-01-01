// What Kal is listening to. Two routes to the same answer:
//   1. the Netlify relay
//   2. ListenBrainz itself (public, no key), for networks where netlify.app is blocked or slow
export interface Track { name: string; artist: string; url: string; image: string | null; playing: boolean; at: number | null }

const LISTENBRAINZ_USER = 'kalebdida';
const LB = `https://api.listenbrainz.org/1/user/${LISTENBRAINZ_USER}`;
export const PROFILE_URL = 'https://www.last.fm/user/kalebdida';
const STORE = 'kal-last-track';

async function getJson(url: string, ms: number, signal: AbortSignal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, ms);
  signal.addEventListener('abort', stop);
  try {
    const response = await fetch(url, { credentials: 'omit', signal: controller.signal });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

async function fromRelay(relayUrl: string, signal: AbortSignal): Promise<Track | null> {
  const data = await getJson(`${relayUrl.replace(/\/$/, '')}/listening`, 15000, signal);
  if (!data?.ok) throw new Error(data?.error ?? 'relay has no answer');
  return data.track?.name ? data.track : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseListen(listen: any, playing: boolean): Track | null {
  const meta = listen?.track_metadata;
  if (!meta?.track_name) return null;
  const info = meta.additional_info ?? {}, map = meta.mbid_mapping ?? {};
  const url = [info.origin_url, [].concat(info.spotify_id ?? [])[0]].find(u => typeof u === 'string' && /^https:\/\//.test(u)) as string | undefined;
  return {
    name: String(meta.track_name),
    artist: String(meta.artist_name ?? ''),
    url: url ?? PROFILE_URL,
    image: map.caa_release_mbid && map.caa_id ? `https://coverartarchive.org/release/${map.caa_release_mbid}/${map.caa_id}-250.jpg` : null,
    playing,
    at: listen.listened_at ? Number(listen.listened_at) * 1000 : null,
  };
}

async function fromListenBrainz(signal: AbortSignal): Promise<Track | null> {
  const [now, recent] = await Promise.allSettled([
    getJson(`${LB}/playing-now`, 15000, signal),
    getJson(`${LB}/listens?count=1`, 15000, signal),
  ]);
  const current = now.status === 'fulfilled' ? parseListen(now.value?.payload?.listens?.[0], true) : null;
  if (current) return current;
  if (recent.status === 'fulfilled') return parseListen(recent.value?.payload?.listens?.[0], false);
  throw recent.reason;
}

/** Ask the relay; if it fails, or stays quiet for a few seconds, ask ListenBrainz too. First good answer wins. */
export async function whatIsPlaying(relayUrl: string, signal: AbortSignal, patience = 3500): Promise<{ track: Track | null; via: string }> {
  let answered = false;
  const relay = fromRelay(relayUrl, signal).then(track => { answered = true; return { track, via: 'relay' }; });
  const direct = Promise.race([relay.then(() => {}, () => {}), new Promise<void>(done => setTimeout(done, patience))]).then(async () => {
    if (answered) return relay;
    return { track: await fromListenBrainz(signal), via: 'ListenBrainz' };
  });
  try {
    return await Promise.any([relay, direct]);
  } catch (error) {
    const reasons = (error as AggregateError).errors?.map(e => (e instanceof Error ? e.message : String(e)));
    throw new Error(reasons?.join(' / ') || 'no answer');
  }
}

export function rememberTrack(track: Track) {
  try { localStorage.setItem(STORE, JSON.stringify({ ...track, playing: false, at: track.at ?? Date.now() })); } catch { /* private mode */ }
}
export function recallTrack(): Track | null {
  try { const t = JSON.parse(localStorage.getItem(STORE) ?? 'null'); return t?.name ? t : null; } catch { return null; }
}
