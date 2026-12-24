/** The colors a record without a picture gets, and the board all sleeves are made of. */
import type { Rec, Tones } from '@shared/types';
import { toLch } from '../core/mood';

/** Paper, ink, second ink. */
const SETS: readonly (readonly [paper: number, ink: number, second: number])[] = [
  [0xe8dcc4, 0x1d1815, 0xd4452c], [0xd9a13b, 0x231a14, 0xb23320], [0xef8e74, 0x1f2c58, 0xf7e7d3], [0x8dbdc2, 0x5c1820, 0xf4ead6], [0x1f5a46, 0xf1e6ce, 0xee8a3a], [0x24439b, 0xf4ead4, 0xf2b632], [0x171412, 0xe3a63f, 0xf1e7d2], [0xc5351f, 0xf5ead5, 0x1c1513],
  [0xc79c69, 0x2b1b13, 0xf3e6cd], [0xe7692b, 0x1c2033, 0xf7ead2], [0xefe8d9, 0x0e6468, 0xec7f37], [0x74803a, 0xf3ead2, 0x2a2414], [0xf0c53a, 0xb52a20, 0x1e1712], [0x3a2a25, 0xe98f6b, 0xf0e2cb], [0xb9d0b2, 0x20352c, 0xcf4a2e], [0x6d1f28, 0xf0b7a0, 0xf6ead7],
];
export const seedOf = (id: number): number => Math.imul(id ^ (id >>> 13), 0x9e3779b1) >>> 0;
export const setOf = (rec: Rec) => SETS[seedOf(rec.id) % SETS.length];
/** What the room takes from a designed sleeve. */
export const tonesFor = (rec: Rec): Tones => { const [paper, ink, second] = setOf(rec), strong = [paper, second, ink].sort((a, b) => toLch(b)[1] - toLch(a)[1]); return [strong[0], strong[1], strong[2]]; };

/** Plain board, as it comes from the mill: what a sleeve looks like before its picture is there. */
const BOARDS = [0xb9a78a, 0xcdbf9f, 0xa8977c, 0xc4b7a2, 0x9d917f, 0xbca27c, 0xd2c6ad] as const;
export const paperFor = (rec: Rec): number => BOARDS[seedOf(rec.id) % BOARDS.length];
