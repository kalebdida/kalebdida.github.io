// TEMPORARY, requested by Kal: every minute, run the same logic as /listening and write what it
// found to this function's log. Reads only, prints no keys. Delete once the song card works.
import { listening } from './listening.mjs';

export const config = { schedule: '* * * * *' };

export default async () => {
  const set = name => (process.env[name] ? 'set' : 'missing');
  const response = await listening(new Request('https://regal-crostata-c1ad29.netlify.app/listening', { headers: { Origin: 'https://kalebdida.github.io' } }));
  const body = await response.text();
  console.log(`[listening-check] LISTENBRAINZ_USER=${set('LISTENBRAINZ_USER')} LASTFM_API_KEY=${set('LASTFM_API_KEY')} LASTFM_USER=${set('LASTFM_USER')} status=${response.status} body=${body.slice(0, 500)}`);
};
