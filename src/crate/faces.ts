/** The two typefaces for the worker, which does not see the page's style sheet. Same files as the page, so nothing is fetched twice. */
import displayExt from '@fontsource-variable/anybody/files/anybody-latin-ext-wdth-normal.woff2?url';
import display from '@fontsource-variable/anybody/files/anybody-latin-wdth-normal.woff2?url';
import displayViet from '@fontsource-variable/anybody/files/anybody-vietnamese-wdth-normal.woff2?url';
import textExt from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-ext-wght-normal.woff2?url';
import text from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2?url';
import { canvasFont } from '../core/fit';

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const VIET = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
declare const fonts: FontFaceSet; // a worker has its own
let known = false;
/** Resolves when these letters can be drawn, or cannot be had right now. Then a system face takes their place. */
export async function letters(words: string): Promise<void> {
  if (!known) {
    known = true;
    for (const [url, unicodeRange] of [[displayViet, VIET], [displayExt, EXT], [display, LATIN]]) fonts.add(new FontFace('Anybody Variable', `url("${new URL(url, location.href)}")`, { weight: '100 900', stretch: '50% 150%', unicodeRange }));
    for (const [url, unicodeRange] of [[textExt, EXT], [text, LATIN]]) fonts.add(new FontFace('Instrument Sans Variable', `url("${new URL(url, location.href)}")`, { weight: '400 700', unicodeRange }));
  }
  await Promise.all([fonts.load(canvasFont(100, 'normal'), words), fonts.load('600 20px "Instrument Sans Variable"', words)]).catch(() => {});
}
