import { useWait } from './useWait';

/** Why nothing happens for a moment. Shown only while Discogs' limit is really what I am waiting for. */
export function WaitLine({ active, className }: { active: boolean; className?: string }) {
  const left = useWait(active);
  if (left === null) return null;
  return <span className={className} role="status">Discogs allows 60 requests a minute. <span aria-hidden>Going on in {left} {left === 1 ? 'second' : 'seconds'}.</span><span className="sr">Going on within a minute.</span></span>;
}
