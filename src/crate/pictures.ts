/**
 * The covers on the graphics card. Two shelves: small pictures of everything near the front, and large ones of the few that I look at closely.
 * What is wanted is said in one go, the most important first. Loading goes in that order, and what nobody wants any more is stopped.
 */
import type { Rec, Tones, Track } from '@shared/types';
import { displayReady, loadDisplay } from '../core/fit';
import type { GL } from '../core/gl';
import * as records from '../records';
import type { Answer, Kind, Order } from './pictures.worker';
import PictureWorker from './pictures.worker?worker';
import { sides } from './pixels';
import * as print from './print';

/** Pixels sent to the card per frame: two small pictures, or a third of a large one. */
const LOAD = 720_000;
const AT_ONCE = 6;

class Picture {
  /** Its place on the shelf. -1 = not on the card. */
  layer = -1;
  state: 'idle' | 'asked' | 'here' | 'missing' = 'idle';
  used = 0;
  px: Uint8Array | null = null; row = 0;
  constructor(readonly look: Look, readonly kind: Kind) {}
}
/** Everything there is to see of one record. */
export class Look {
  tones: Tones | null;
  /** The bare board, until more is known. */
  readonly paper: number;
  /** No picture of the cover: a designed sleeve takes its place. */
  plain: boolean;
  /** Only because there was no connection. */
  later = false;
  /** Which of its two videos has a picture: videos get taken down. -1 = not known yet. */
  which = -1;
  /** For the back. undefined = not here yet. */
  tracks: readonly Track[] | null | undefined = undefined; asking = false;
  readonly cover = new Picture(this, 'cover'); readonly large = new Picture(this, 'large'); readonly back = new Picture(this, 'back'); readonly label = new Picture(this, 'label');
  constructor(readonly rec: Rec) { this.paper = print.paperFor(rec); this.plain = !rec.video; this.tones = this.plain ? print.tonesFor(rec) : rec.tones; }
  /** The record as its working video shows it. */
  get source(): Rec { return this.which === 1 ? { ...this.rec, video: this.rec.spare, spare: null, crop: null } : this.rec; }
}

class Shelf {
  readonly tex: WebGLTexture; private owner: (Picture | null)[]; private all: number[];
  constructor(private gl: GL, readonly size: number, count: number, end: number, sharp: number) {
    this.tex = gl.createTexture()!; this.owner = new Array(count).fill(null); this.all = sides(size, end);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, this.all.length, gl.SRGB8_ALPHA8, size, size, count);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(gl.TEXTURE_2D_ARRAY, ext.TEXTURE_MAX_ANISOTROPY_EXT, sharp);
  }
  /** A free place, or the one that nobody has wanted for the longest time. */
  private place(p: Picture): number {
    let at = -1, old = Infinity;
    for (let i = 0; i < this.owner.length; i++) { const o = this.owner[i]; if (o === p) return i; if (!o) { if (old !== -1) { at = i; old = -1; } } else if (o.used < old) { at = i; old = o.used; } }
    const o = this.owner[at]; if (o) { o.layer = -1; o.state = 'idle'; o.px = null; } this.owner[at] = p; return at;
  }
  /** Sends the next part, at most `room` bytes. Returns how many it took. */
  send(p: Picture, room: number): number {
    const { gl, size, all } = this, at = this.place(p), rows = Math.min(size - p.row, Math.max(1, Math.floor(room / (size * 4)))), px = p.px!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, p.row, at, size, rows, 1, gl.RGBA, gl.UNSIGNED_BYTE, px, p.row * size * 4); p.row += rows; let took = rows * size * 4;
    if (p.row === size) {
      let from = size * size * 4; for (let l = 1; l < all.length; l++) { const s = all[l]; gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, at, s, s, 1, gl.RGBA, gl.UNSIGNED_BYTE, px, from); from += s * s * 4; took += s * s * 4; }
      p.px = null; p.row = 0; p.layer = at; p.state = 'here';
    }
    return took;
  }
}

export class Pictures {
  readonly small: Shelf; readonly big: Shelf; readonly wear: WebGLTexture;
  private worker: Worker; private looks = new Map<number, Look>();
  private wish: Picture[] = []; private asked: Picture[] = []; private ready: Picture[] = [];
  private tick = 1; private fonts = displayReady();
  /** `news` is called when something arrived, so the next frame comes. */
  constructor(private gl: GL, private news: () => void) {
    this.small = new Shelf(gl, 256, 112, 8, 8); this.big = new Shelf(gl, 720, 7, 90, 4);
    this.wear = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.wear); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 128, 128]));
    this.worker = new PictureWorker(); this.worker.onmessage = (e: MessageEvent<Answer>) => this.heard(e.data);
    this.order({ do: 'wear', size: 512 });
    if (!this.fonts) void Promise.all([loadDisplay(), document.fonts.load('600 20px "Instrument Sans Variable"')]).then(() => { this.fonts = true; news(); });
    addEventListener('online', () => { for (const l of this.looks.values()) if (l.later) { l.later = l.plain = false; l.tones = l.rec.tones; l.cover.state = l.large.state = 'idle'; if (l.cover.used === this.tick) this.wish.push(l.cover); } this.ask(); news(); });
  }
  private order(o: Order, give: Transferable[] = []): void { this.worker.postMessage(o, give); }
  /** What is known about a record's looks. */
  of(rec: Rec): Look { let l = this.looks.get(rec.id); if (!l) { l = new Look(rec); this.looks.set(rec.id, l); } return l; }

  /** Starts a new list of wishes. */
  begin(): void { this.wish.length = 0; this.tick++; }
  want(p: Picture): void { p.used = this.tick; if (p.state === 'idle') this.wish.push(p); }
  end(): void { for (const p of this.asked) if (p.used !== this.tick) { this.order({ do: 'stop', id: p.look.rec.id, what: p.kind as 'cover' | 'large' }); p.state = 'idle'; } this.asked = this.asked.filter((p) => p.state === 'asked'); this.ask(); }

  private ask(): void {
    for (const p of this.wish) {
      if (this.asked.length >= AT_ONCE) return;
      const { rec, plain, tones, which, source } = p.look; if (p.state !== 'idle' || plain || p.kind === 'back' || p.kind === 'label' || (p.kind === 'large' && which < 0)) continue;
      const url = records.pictureUrl(source)!; p.state = 'asked'; this.asked.push(p);
      if (p.kind === 'large') this.order({ do: 'large', id: rec.id, urls: records.largePictures(source), url, size: this.big.size });
      else { const spare = which < 0 ? records.spareUrl(rec) : null; this.order({ do: 'cover', id: rec.id, urls: spare ? [url, spare] : [url], crop: source.crop, tones: !tones, size: this.small.size }); }
    }
  }
  private heard(a: Answer): void {
    if (a.is === 'wear') {
      const { gl } = this, s = Math.sqrt(a.px.length / 4); gl.bindTexture(gl.TEXTURE_2D, this.wear); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, s, s, 0, gl.RGBA, gl.UNSIGNED_BYTE, a.px); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const ext = gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4); this.news(); return;
    }
    const look = this.looks.get(a.id)!, p = look[a.is === 'nothing' ? a.what : a.is];
    this.asked = this.asked.filter((x) => x !== p);
    if (a.is === 'nothing') {
      if (p.state === 'asked') { p.state = 'idle'; if (a.what === 'cover' || a.why === 'none') { look.plain = true; look.later = a.why === 'offline'; look.tones = print.tonesFor(look.rec); if (p.used === this.tick) this.wish.push(p); } else p.state = 'missing'; }
    } else if (p.state === 'asked') { p.px = a.px; p.row = 0; if (a.tones) look.tones = a.tones; if (a.is === 'cover' && look.which < 0) look.which = a.which; this.ready.push(p); }
    this.ask(); this.news();
  }
  /** The card has forgotten everything, and somebody else takes over. */
  close(): void { this.worker.terminate(); this.looks.clear(); }
  /** Once per frame: sends a little to the card, and draws at most one designed sleeve. Returns true while there is more to do. */
  step(): boolean {
    let room = LOAD;
    while (this.ready.length && room > 100_000) {
      let best = 0; for (let i = 1; i < this.ready.length; i++) if (this.ready[i].used > this.ready[best].used) best = i;
      const p = this.ready[best]; if (!p.px) { this.ready.splice(best, 1); continue; } room -= (p.kind === 'cover' || p.kind === 'label' ? this.small : this.big).send(p, room); if (!p.px) this.ready.splice(best, 1);
    }
    if (this.fonts) for (const p of this.wish) {
      const own = p.kind === 'back' || p.kind === 'label'; if (p.state !== 'idle' || !(p.look.plain || own)) continue;
      p.state = 'asked'; const c = print.draw(p.look, p.kind);
      if (c) void createImageBitmap(c).then((picture) => this.order({ do: 'drawn', id: p.look.rec.id, picture, size: p.kind === 'cover' || p.kind === 'label' ? this.small.size : this.big.size, as: p.kind }, [picture])); else p.state = 'idle';
      return true;
    }
    return this.ready.length > 0;
  }
}
