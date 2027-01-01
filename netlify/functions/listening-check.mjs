// TEMPORARY, requested by Kal: every minute, check the song feature and write the result to this
// function's log. Reads only, prints no keys. Delete once the song card is confirmed.
export const config = { schedule: '* * * * *' };

export default async () => {
  const user = 'kalebdida';
  const same = (process.env.LISTENBRAINZ_USER || '').trim().toLowerCase() === user;
  // can a browser on the site ask ListenBrainz directly? (needs status 200 and an allow-origin header)
  const response = await fetch(`https://api.listenbrainz.org/1/user/${user}/listens?count=1`, { headers: { Origin: 'https://kalebdida.github.io' }, signal: AbortSignal.timeout(8000) });
  const listen = (await response.json())?.payload?.listens?.[0];
  console.log(`[listening-check] user matches=${same} direct status=${response.status} allow-origin=${response.headers.get('access-control-allow-origin')} last="${listen?.track_metadata?.track_name}" at=${listen?.listened_at}`);
};
