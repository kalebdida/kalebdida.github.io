import { useEffect, useState } from 'react';
import { Music } from 'lucide-react';

interface Track { name: string; artist: string; url: string; image: string | null; playing: boolean; at: number | null }

function ago(at: number) {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** Live from Last.fm through the relay. Renders nothing until it has a real track. */
export function NowListening({ relayUrl, className = '', compact = false }: { relayUrl: string; className?: string; compact?: boolean }) {
  const [track, setTrack] = useState<Track | null>(null);
  // kalebdida.github.io/?debug shows what happened instead of hiding the card (handy on a phone, with no console)
  const debug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
  const [status, setStatus] = useState('starting');
  useEffect(() => {
    if (!relayUrl || window.location.hostname !== 'kalebdida.github.io') { setStatus(`not on the live site (${window.location.hostname})`); return; }
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      setStatus('asking the relay…');
      const started = Date.now();
      fetch(`${relayUrl.replace(/\/$/, '')}/listening`, { credentials: 'omit' })
        .then(r => { if (!r.ok) setStatus(`relay answered ${r.status}`); return r.ok ? r.json() : null; })
                .then(data => {
          if (!alive) return;
          setStatus(!data ? 'no usable answer' : !data.ok ? `relay said: ${data.configured === false ? 'not configured' : data.error ?? 'failed'}` : data.track ? `found “${data.track.name}” in ${Date.now() - started} ms` : 'relay said: no song on record');
          if (!data?.ok) { console.warn('[listening]', data?.configured === false ? 'not configured' : (data?.error ?? 'no answer')); return; }
          if (!data.track) console.info('[listening] no recent track on record yet');
          const playing = Boolean(data.track?.playing);
          // tell the 3D scene, so the particles can pulse while music plays
          (window as unknown as { __kalListening?: boolean }).__kalListening = playing;
          window.dispatchEvent(new CustomEvent('kal:listening', { detail: playing }));
          if (data.track?.name) setTrack(data.track);
        })
        .catch(error => { setStatus(`request blocked or failed: ${error instanceof Error ? error.message : error}`); console.warn('[listening]', error instanceof Error ? error.message : error); });
    };
    load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [relayUrl]);
  if (!track) return debug ? <div className="contact-card"><dt className="t-meta text-ash">Song (debug)</dt><dd className="t-ui mt-2">{status}</dd></div> : null;
  if (compact) return <a href={track.url} target="_blank" rel="noopener noreferrer" className={`listening-pill t-meta ${className}`} title={`${track.playing ? 'Listening now' : 'Last played'}: ${track.name} by ${track.artist}`}>
    {track.playing ? <span className="listening-bars" aria-hidden="true"><i /><i /><i /></span> : <Music size={14} strokeWidth={1.5} aria-hidden="true" />}
    <span className="text-ash">{track.playing ? 'Listening to' : 'Last played'}</span>
    <span className="text-bone">{track.name}</span><span className="text-ash">· {track.artist}</span>
  </a>;
  return <div className={`contact-card listening-card ${className}`}>
    <dt className="t-meta text-ash flex items-center gap-2">
      {track.playing ? <span className="listening-bars" aria-hidden="true"><i /><i /><i /></span> : <Music size={19} strokeWidth={1.5} aria-hidden="true" />}
      {track.playing ? 'Listening now' : `Last played${track.at ? `, ${ago(track.at)}` : ''}`}
    </dt>
    <dd className="mt-2 flex items-center gap-3 min-w-0">
      {track.image && <img src={track.image} alt="" width={40} height={40} loading="lazy" className="w-10 h-10 rounded-[4px] object-cover shrink-0" />}
      {/* the full title wraps onto a second line instead of being cut off with "..." */}
      <a href={track.url} target="_blank" rel="noopener noreferrer" className="listening-title min-w-0" title={`${track.name} by ${track.artist}`}>
        <span className="t-ui text-bone">{track.name}</span>
        <span className="block t-meta text-ash mt-1">{track.artist}</span>
      </a>
    </dd>
  </div>;
}
