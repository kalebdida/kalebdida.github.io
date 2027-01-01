import test from 'node:test';
import assert from 'node:assert/strict';
import { listening, forgetLastTrack } from './functions/listening.mjs';

const req = (origin = 'https://kalebdida.github.io') => new Request('https://x/listening', { headers: { Origin: origin } });

test('reports not configured without leaking anything', async () => {
  const r = await listening(req(), {});
  assert.deepEqual(await r.json(), { ok: false, configured: false });
});

test('rejects other origins', async () => {
  assert.equal((await listening(req('https://evil.example'), { LASTFM_API_KEY: 'k', LASTFM_USER: 'u' })).status, 403);
});

test('returns the latest track and never the key', async () => {
  const upstream = async url => {
    assert.equal(url.searchParams.get('api_key'), 'secret');
    return new Response(JSON.stringify({ recenttracks: { track: [{ name: 'Song', artist: { '#text': 'Artist' }, url: 'https://www.last.fm/x', image: [{ size: 'large', '#text': 'https://img' }], '@attr': { nowplaying: 'true' } }] } }));
  };
  const r = await listening(req(), { LASTFM_API_KEY: 'secret', LASTFM_USER: 'kal' }, upstream);
  const text = await r.text();
  assert.ok(!text.includes('secret'));
  assert.deepEqual(JSON.parse(text).track, { name: 'Song', artist: 'Artist', url: 'https://www.last.fm/x', image: 'https://img', playing: true, at: null });
});

const lbReply = listens => new Response(JSON.stringify({ payload: { count: listens.length, listens } }));

test('ListenBrainz: playing now wins, with the Spotify link and cover art', async () => {
  const seen = [];
  const upstream = async url => {
    seen.push(url.pathname);
    assert.equal(url.host, 'api.listenbrainz.org');
    return lbReply([{ playing_now: true, track_metadata: { track_name: 'Song', artist_name: 'Artist',
      additional_info: { origin_url: 'https://open.spotify.com/track/abc' },
      mbid_mapping: { caa_release_mbid: 'rel-1', caa_id: 42 } } }]);
  };
  forgetLastTrack();
  const r = await listening(req(), { LISTENBRAINZ_USER: 'kal dida' }, upstream);
  assert.equal(r.status, 200);
  assert.deepEqual(seen.sort(), ['/1/user/kal%20dida/listens', '/1/user/kal%20dida/playing-now']);
  assert.deepEqual((await r.json()).track, { name: 'Song', artist: 'Artist', url: 'https://open.spotify.com/track/abc',
    image: 'https://coverartarchive.org/release/rel-1/42-250.jpg', playing: true, at: null });
});

test('ListenBrainz: nothing playing falls back to the last listen', async () => {
  const upstream = async url => url.pathname.endsWith('/playing-now')
    ? lbReply([])
    : lbReply([{ listened_at: 1796860000, track_metadata: { track_name: 'Old', artist_name: 'Band', additional_info: {} } }]);
  const body = await (await listening(req(), { LISTENBRAINZ_USER: 'kal' }, upstream)).json();
  assert.deepEqual(body.track, { name: 'Old', artist: 'Band', url: 'https://listenbrainz.org/user/kal/', image: null, playing: false, at: 1796860000000 });
});

test('ListenBrainz: no listens at all is a quiet empty answer', async () => {
  forgetLastTrack();
  const body = await (await listening(req(), { LISTENBRAINZ_USER: 'kal' }, async () => lbReply([]))).json();
  assert.deepEqual(body, { ok: true, track: null });
});

test('ListenBrainz is used before Last.fm, and errors say which service failed', async () => {
  forgetLastTrack();
  const upstream = async url => {
    assert.equal(url.host, 'api.listenbrainz.org');
    return new Response(JSON.stringify({ code: 404, error: 'Cannot find user: nobody' }), { status: 404 });
  };
  const r = await listening(req(), { LISTENBRAINZ_USER: 'nobody', LASTFM_API_KEY: 'k', LASTFM_USER: 'u' }, upstream);
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { ok: false, source: 'listenbrainz', error: 'ListenBrainz unavailable', status: 404, message: 'Cannot find user: nobody' });
});

test('Last.fm Pro error is passed through plainly', async () => {
  const upstream = async () => new Response(JSON.stringify({ error: 33, message: 'Pro Required' }), { status: 403 });
  const body = await (await listening(req(), { LASTFM_API_KEY: 'k', LASTFM_USER: 'u' }, upstream)).json();
  assert.equal(body.lastfmCode, 33);
  assert.equal(body.source, 'lastfm');
});

test('ListenBrainz: a slow moment shows the last track instead of an error', async () => {
  forgetLastTrack();
  const good = async url => url.pathname.endsWith('/playing-now') ? lbReply([]) :
    lbReply([{ listened_at: 1796860000, track_metadata: { track_name: 'Kept', artist_name: 'Band', additional_info: {} } }]);
  await listening(req(), { LISTENBRAINZ_USER: 'kal' }, good);
  const slow = async () => { throw new DOMException('timed out', 'TimeoutError'); };
  const r = await listening(req(), { LISTENBRAINZ_USER: 'kal' }, slow);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.stale, true);
  assert.equal(body.track.name, 'Kept');
  assert.equal(body.track.playing, false);
});

test('ListenBrainz: slow with nothing remembered is a clean 502', async () => {
  forgetLastTrack();
  const r = await listening(req(), { LISTENBRAINZ_USER: 'kal' }, async () => { throw new DOMException('timed out', 'TimeoutError'); });
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { ok: false, error: 'ListenBrainz unavailable' });
});

test('ListenBrainz requests say who is asking', async () => {
  forgetLastTrack();
  await listening(req(), { LISTENBRAINZ_USER: 'kal' }, async (url, init) => {
    assert.match(init.headers['User-Agent'], /listening-pill/);
    return lbReply([]);
  });
});

test('ListenBrainz: a dropped connection is retried once', async () => {
  forgetLastTrack();
  const failed = new Set();
  const upstream = async url => {
    if (!failed.has(url.pathname)) { failed.add(url.pathname); throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }); }
    return url.pathname.endsWith('playing-now') ? lbReply([]) : lbReply([{ listened_at: 1796860000, track_metadata: { track_name: 'Second try', artist_name: 'Band', additional_info: {} } }]);
  };
  const r = await listening(req(), { LISTENBRAINZ_USER: 'kal' }, upstream);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).track.name, 'Second try');
});
