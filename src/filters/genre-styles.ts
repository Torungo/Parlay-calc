import type { GENRES } from '@shared/types';

type Genre = (typeof GENRES)[number];

/**
 * Which Discogs styles usually sit under which genre, most useful for digging first.
 * It only decides what the style picker shows on top: any style can be combined with any genre.
 * Every name is checked against shared/styles.json in the test.
 */
export const GENRE_STYLES: Record<Genre, readonly string[]> = {
  Blues: ['Electric Blues', 'Rhythm & Blues', 'Country Blues', 'Chicago Blues', 'Delta Blues', 'Jump Blues', 'Piano Blues', 'Texas Blues', 'Louisiana Blues', 'Harmonica Blues', 'Modern Electric Blues', 'Boogie Woogie', 'Blues Rock'],
  'Brass & Military': ['Brass Band', 'Marches', 'Military'],
  "Children's": ['Nursery Rhymes', 'Story', 'Educational'],
  Classical: ['Contemporary', 'Modern Classical', 'Neo-Classical', 'Classical', 'Romantic', 'Baroque', 'Impressionist', 'Renaissance', 'Medieval', 'Modern', 'Neo-Romantic', 'Choral', 'Opera', 'Operetta', 'Chamber Music', 'Orchestra', 'Symphony', 'Concerto', 'Sonata', 'Suite', 'Overture', 'Mass', 'Cantata', 'Lied', 'Ballet', 'String Ensemble', 'String Instrument', 'Piano', 'Organ', 'Light Music', 'Electroacoustic', 'Musique Concrète', 'Indian Classical', 'Hindustani', 'Carnatic', 'Chinese Classical'],
  Electronic: ['Synth-pop', 'Disco', 'Electro', 'House', 'Deep House', 'Techno', 'Ambient', 'Downtempo', 'Experimental', 'Italo-Disco', 'Leftfield', 'Trip Hop', 'Broken Beat', 'Future Jazz', 'Drum n Bass', 'Jungle', 'Breakbeat', 'Breaks', 'Big Beat', 'Dub', 'Dub Techno', 'IDM', 'Glitch', 'Minimal', 'Minimal Techno', 'Tech House', 'Acid', 'Acid House', 'Garage House', 'UK Garage', 'Hip-House', 'Italo House', 'Tribal House', 'Tribal', 'Progressive House', 'Electro House', 'Hard House', 'Euro House', 'Eurodance', 'Euro-Disco', 'Eurobeat', 'Italodance', 'Hi NRG', 'Freestyle', 'Nu-Disco', 'Balearic', 'New Beat', 'EBM', 'Industrial', 'Darkwave', 'Coldwave', 'Ethereal', 'Trance', 'Progressive Trance', 'Hard Trance', 'Psy-Trance', 'Goa Trance', 'Hard Techno', 'Hardcore', 'Happy Hardcore', 'Gabber', 'Hardstyle', 'Breakcore', 'Dubstep', 'Grime', 'Berlin-School', 'New Age', 'Drone', 'Dark Ambient', 'Noise', 'Abstract', 'Musique Concrète', 'Sound Collage', 'Synthwave', 'Vaporwave', 'Chiptune', 'Dance-pop', 'Jazzdance'],
  'Folk, World, & Country': ['African', 'Highlife', 'Soukous', 'Séga', 'Raï', 'Folk', 'Celtic', 'Nordic', 'Fado', 'Flamenco', 'Copla', 'Rebetiko', 'Laïkó', 'Éntekhno', 'Klezmer', 'Romani', 'Polka', 'Volksmusik', 'Népzene', 'Musette', 'Catalan Music', 'Canzone Napoletana', 'Sea Shanties', 'Indian Classical', 'Hindustani', 'Carnatic', 'Bhangra', 'Luk Thung', "Min'yō", 'Enka', 'Chinese Classical', 'Pacific', 'Hawaiian', 'Aboriginal', 'Andean Music', 'Huayno', 'Nueva Cancion', 'Música Criolla', 'Zydeco', 'Cajun', 'Country', 'Bluegrass', 'Honky Tonk', 'Hillbilly', 'Western Swing', 'Gospel'],
  'Funk / Soul': ['Funk', 'Soul', 'Disco', 'Boogie', 'Rhythm & Blues', 'Afrobeat', 'P.Funk', 'Psychedelic', 'Gospel', 'Minneapolis Sound', 'New Jack Swing', 'Contemporary R&B', 'Neo Soul', 'RnB/Swing'],
  'Hip Hop': ['Boom Bap', 'Conscious', 'Instrumental', 'Jazzy Hip-Hop', 'Gangsta', 'G-Funk', 'Hardcore Hip-Hop', 'Pop Rap', 'Trap', 'Trip Hop', 'Turntablism', 'Cut-up/DJ', 'Electro', 'Grime', 'RnB/Swing', 'Hip Hop'],
  Jazz: ['Soul-Jazz', 'Jazz-Funk', 'Fusion', 'Jazz-Rock', 'Modal', 'Hard Bop', 'Post Bop', 'Bop', 'Cool Jazz', 'Latin Jazz', 'Afro-Cuban Jazz', 'Bossa Nova', 'Free Jazz', 'Avant-garde Jazz', 'Free Improvisation', 'Contemporary Jazz', 'Big Band', 'Swing', 'Dixieland', 'Ragtime', 'Gypsy Jazz', 'Smooth Jazz', 'Acid Jazz', 'Future Jazz', 'Space-Age', 'Easy Listening'],
  Latin: ['Cumbia', 'Salsa', 'Bolero', 'Descarga', 'Boogaloo', 'Guaguancó', 'Guaracha', 'Son', 'Son Montuno', 'Mambo', 'Cha-Cha', 'Rumba', 'Afro-Cuban', 'Pachanga', 'Charanga', 'Guajira', 'Danzon', 'Cubano', 'Porro', 'Vallenato', 'Merengue', 'Bachata', 'Samba', 'Bossa Nova', 'Bossanova', 'MPB', 'Forró', 'Batucada', 'Tango', 'Música Criolla', 'Nueva Cancion', 'Ranchera', 'Mariachi', 'Norteño', 'Corrido', 'Conjunto', 'Tejano', 'Compas', 'Beguine', 'Latin Jazz', 'Latin Pop', 'Reggaeton', 'Flamenco', 'Pasodoble', 'Latin'],
  'Non-Music': ['Field Recording', 'Spoken Word', 'Special Effects', 'Poetry', 'Comedy', 'Radioplay', 'Educational', 'Political', 'Religious', 'Story'],
  Pop: ['Ballad', 'Vocal', 'City Pop', 'Kayōkyoku', 'Yé-Yé', 'Chanson', 'Schlager', 'Bollywood', 'Enka', 'J-pop', 'K-pop', 'Mandopop', 'Cantopop', 'Hokkien Pop', 'Indo-Pop', 'Russian Pop', 'Ethno-pop', 'Europop', 'Indie Pop', 'Light Music', 'Easy Listening', 'Lounge', 'Bubblegum', 'Dansband', 'Music Hall', 'Novelty', 'Parody', 'Holiday', 'Anison', 'Karaoke'],
  Reggae: ['Dub', 'Roots Reggae', 'Rocksteady', 'Ska', 'Lovers Rock', 'Dancehall', 'Ragga', 'Reggae', 'Reggae-Pop', 'Calypso', 'Soca'],
  Rock: ['Psychedelic Rock', 'Prog Rock', 'Folk Rock', 'Garage Rock', 'Krautrock', 'Beat', 'Surf', 'Space Rock', 'Acid Rock', 'Art Rock', 'Jazz-Rock', 'Blues Rock', 'Hard Rock', 'Classic Rock', 'Pop Rock', 'Soft Rock', 'Symphonic Rock', 'Country Rock', 'Southern Rock', 'Rock & Roll', 'Rockabilly', 'Doo Wop', 'Twist', 'AOR', 'Arena Rock', 'Glam', 'Pub Rock', 'Power Pop', 'Punk', 'Post-Punk', 'New Wave', 'No Wave', 'Coldwave', 'Goth Rock', 'Alternative Rock', 'Indie Rock', 'Lo-Fi', 'Shoegaze', 'Dream Pop', 'Post Rock', 'Math Rock', 'Noise Rock', 'Britpop', 'Grunge', 'Emo', 'Hardcore', 'Post-Hardcore', 'Pop Punk', 'Oi', 'Psychobilly', 'Stoner Rock', 'Funk Metal', 'Heavy Metal', 'Speed Metal', 'Thrash', 'Power Metal', 'Progressive Metal', 'Doom Metal', 'Death Metal', 'Black Metal', 'Grindcore', 'Metalcore', 'Nu Metal', 'Neofolk', 'Acoustic', 'Avantgarde', 'Experimental', 'J-Rock'],
  'Stage & Screen': ['Soundtrack', 'Score', 'Theme', 'Musical', 'Bollywood', 'Video Game Music'],
};

export type StyleGroup = { title: string; styles: string[] };
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Styles for the picker: those that go with the genre first, then every other one by name. Searching ignores accents and punctuation. */
export function groupStyles(all: readonly string[], genre: string | null, query: string): StyleGroup[] {
  const q = plain(query);
  const hit = (s: string) => !q || plain(s).includes(q) || plain(s).replaceAll(' ', '').includes(q.replaceAll(' ', ''));
  const first = (genre && GENRE_STYLES[genre as Genre]) || [];
  const rest = all.filter((s) => !first.includes(s)).sort((a, b) => a.localeCompare(b));
  const rank = (s: string) => (q && plain(s).startsWith(q) ? 0 : 1);
  const pick = (l: readonly string[]) => l.filter(hit).sort((a, b) => rank(a) - rank(b));
  return [
    { title: `Goes with ${genre}`, styles: pick(first) },
    { title: first.length ? 'Every other style' : 'Every style', styles: pick(rest) },
  ].filter((g) => g.styles.length > 0);
}

/** When the genre changes, a style that belongs to another genre would leave an empty crate, so it is dropped. */
export const keepStyle = (genre: string | null, style: string | null): string | null =>
  !style || !genre || GENRE_STYLES[genre as Genre]?.includes(style) ? style : null;
