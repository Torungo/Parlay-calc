/** Every keyboard shortcut in one table. The help sheet draws this same table. */
export type Action = 'toggle' | 'left' | 'right' | 'pull' | 'back' | 'save' | 'dig' | 'search' | 'help';
export type Layer = 'help' | 'filters' | 'palette' | 'save' | 'setup' | 'record' | 'playlist' | 'shelf' | 'crate' | 'map';

type Row = { action: Action; keys: string[]; show: string[]; does: string; in?: Layer[] };
const CRATES: Layer[] = ['crate', 'playlist'];
const OPEN: Layer[] = ['map', 'crate', 'shelf', 'playlist', 'record'];
export const SHORTCUTS: Row[] = [
  { action: 'toggle', keys: [' '], show: ['Space'], does: 'Play or pause', in: OPEN },
  { action: 'left', keys: ['ArrowLeft'], show: ['Left'], does: 'Previous record in the crate', in: CRATES },
  { action: 'right', keys: ['ArrowRight'], show: ['Right'], does: 'Next record in the crate', in: CRATES },
  { action: 'pull', keys: ['Enter', 'ArrowUp'], show: ['Enter', 'Up'], does: 'Pull the record out', in: CRATES },
  { action: 'back', keys: ['ArrowDown'], show: ['Down'], does: 'Put the record back', in: ['record'] },
  { action: 'back', keys: ['Escape'], show: ['Esc'], does: 'Go back one step' },
  { action: 'save', keys: ['s'], show: ['S'], does: 'Save to one of your crates', in: OPEN },
  { action: 'dig', keys: ['d'], show: ['D'], does: 'Dig one random record', in: OPEN },
  { action: 'search', keys: [], show: ['Ctrl', 'K'], does: 'Find a country' },
  { action: 'help', keys: ['?'], show: ['?'], does: 'Show this list' },
];

/** What has the focus: free = nothing that wants keys. */
export type Focus = 'free' | 'typing' | 'button' | 'slider' | 'choice' /* listbox, radio, checkbox */;
export type Press = { key: string; ctrl: boolean; meta: boolean; alt: boolean; repeat: boolean; handled: boolean; focus: Focus };

export function route(p: Press, layer: Layer): Action | null {
  if (p.handled) return null;
  if ((p.ctrl || p.meta) && !p.alt && p.key.toLowerCase() === 'k') return 'search'; // the one that also works while typing
  if (p.ctrl || p.meta || p.alt || p.focus === 'typing') return null;
  if ((p.focus === 'button' || p.focus === 'choice') && (p.key === ' ' || p.key === 'Enter')) return null; // presses the button
  if ((p.focus === 'slider' || p.focus === 'choice') && p.key.startsWith('Arrow')) return null;
  const key = p.key.length === 1 ? p.key.toLowerCase() : p.key;
  const row = SHORTCUTS.find((r) => r.keys.includes(key) && (!r.in || r.in.includes(layer)));
  if (!row || (p.repeat && row.action !== 'left' && row.action !== 'right')) return null; // holding an arrow keeps flipping
  return row.action;
}

export function focusOf(t: EventTarget | null): Focus {
  if (!(t instanceof HTMLElement)) return 'free';
  if (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return 'typing';
  if (t instanceof HTMLInputElement) return t.type === 'range' ? 'slider' : /^(checkbox|radio)$/.test(t.type) ? 'choice' : /^(button|submit|reset|file|color)$/.test(t.type) ? 'button' : 'typing';
  const role = t.getAttribute('role') ?? '';
  if (/^(textbox|searchbox|combobox)$/.test(role)) return 'typing';
  if (role === 'slider') return 'slider';
  if (/^(option|radio|tab|menuitem|menuitemradio|switch)$/.test(role) || t.closest('[role="menu"]')) return 'choice';
  return t.closest('button, a[href], summary, [role="button"], [role="link"]') ? 'button' : 'free';
}
