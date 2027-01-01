import { useEffect, useState } from 'react';
import { Music } from 'lucide-react';
import { PROFILE_URL, recallTrack, rememberTrack, whatIsPlaying, type Track } from '../utils/listening';

function ago(at: number) {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** What Kal is playing. Always shows something: the live song, the last one seen, or a link to his profile. */
export function NowListening({ relayUrl, className = '' }: { relayUrl: string; className?: string }) {
  const [track, setTrack] = useState<Track | null>(recallTrack);
  const [waiting, setWaiting] = useState(true);
  // kalebdida.github.io/?debug prints what happened under the song (handy on a phone, with no console)
  const [debug] = useState(() => new URLSearchParams(location.search).has('debug'));
  const [status, setStatus] = useState('asking…');
  useEffect(() => {
    if (!relayUrl || window.location.hostname !== 'kalebdida.github.io') { setWaiting(false); setStatus('only runs on the live site'); return; }
    const stop = new AbortController();
    const load = () => {
      if (document.hidden) return;
      const started = Date.now();
      whatIsPlaying(relayUrl, stop.signal).then(({ track: next, via }) => {
        if (stop.signal.aborted) return;
        setStatus(`${next ? 'song' : 'no song on record'} via ${via} in ${Date.now() - started} ms`);
        // tell the 3D scene, so the particles can pulse while music plays
        (window as unknown as { __kalListening?: boolean }).__kalListening = Boolean(next?.playing);
        window.dispatchEvent(new CustomEvent('kal:listening', { detail: Boolean(next?.playing) }));
        if (next) { setTrack(next); rememberTrack(next); }
      }).catch(error => {
        if (stop.signal.aborted) return;
        setStatus(`failed: ${error.message}`);
        console.warn('[listening]', error.message);
      }).finally(() => { if (!stop.signal.aborted) setWaiting(false); });
    };
    load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => { stop.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [relayUrl]);

  const label = track ? (track.playing ? 'Listening now' : `Last played${track.at ? `, ${ago(track.at)}` : ''}`) : 'What I’m listening to';
  return <div className={`contact-card listening-card ${className}`}>
    <dt className="t-meta text-ash flex items-center gap-2">
      {track?.playing ? <span className="listening-bars" aria-hidden="true"><i /><i /><i /></span> : <Music size={19} strokeWidth={1.5} aria-hidden="true" />}
      {label}
    </dt>
    <dd className="mt-2 flex items-center gap-3 min-w-0">
      {track?.image && <img src={track.image} alt="" width={40} height={40} loading="lazy" className="w-10 h-10 rounded-[4px] object-cover shrink-0" onError={event => { event.currentTarget.style.display = 'none'; }} />}
      {track
        /* the full title wraps onto a second line instead of being cut off with "..." */
        ? <a href={track.url} target="_blank" rel="noopener noreferrer" className="listening-title min-w-0" title={`${track.name} by ${track.artist}`}>
            <span className="t-ui text-bone">{track.name}</span>
            <span className="block t-meta text-ash mt-1">{track.artist}</span>
          </a>
        : waiting ? <span className="t-ui text-ash">Checking…</span>
        : <a href={PROFILE_URL} target="_blank" rel="noopener noreferrer" className="t-ui link">See it on Last.fm</a>}
    </dd>
    {debug && <dd className="t-meta text-ash mt-3">{status}</dd>}
  </div>;
}
