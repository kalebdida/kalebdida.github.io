// TEMPORARY, requested by Kal: every minute, call the real /listening address the way the site does
// and write the result to this function's log. Reads only, prints no keys. Delete once confirmed.
export const config = { schedule: '* * * * *' };

export default async () => {
  const started = Date.now();
  const response = await fetch('https://regal-crostata-c1ad29.netlify.app/listening', { headers: { Origin: 'https://kalebdida.github.io' }, signal: AbortSignal.timeout(20000) });
  console.log(`[listening-check] ${response.status} in ${Date.now() - started} ms ${(await response.text()).slice(0, 300)}`);
};
