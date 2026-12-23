/** The video id in any common YouTube address, or a bare id. Null for playlists, channels, other sites and nonsense. */
export function parseYouTubeId(input: string): string | null {
  const s = input.trim(), id = (v: string | null | undefined) => (v && /^[\w-]{11}$/.test(v) ? v : null);
  if (id(s)) return s;
  if (!/^(https?:)?\/\/|^[\w-]+(\.[\w-]+)+\//i.test(s)) return null;
  let u: URL;
  try { u = new URL(/^https?:/i.test(s) ? s : `https://${s.replace(/^\/\//, '')}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music|gaming)\./, ''), parts = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be') return id(parts[0]);
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  if (parts[0] === 'watch' || !parts.length) return id(u.searchParams.get('v') ?? parts[1]);
  return ['shorts', 'embed', 'live', 'v', 'e'].includes(parts[0]) ? id(parts[1]) : null;
}
