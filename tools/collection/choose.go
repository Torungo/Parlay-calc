package main

import (
	"math"
	"strings"
	"unicode"
)

// What makes a record a candidate, and how good it is for someone who digs for songs and samples.

// The same order as GENRES in shared/types.ts.
var genres = []string{"Funk / Soul", "Jazz", "Latin", "Rock", "Reggae", "Folk, World, & Country", "Stage & Screen", "Hip Hop", "Electronic", "Pop", "Blues", "Classical", "Brass & Military", "Children's", "Non-Music"}
var genreNumber = func() map[string]int {
	m := map[string]int{}
	for i, g := range genres {
		m[g] = i
	}
	return m
}()

// How much a genre says about whether he will like it. Classical, marches, fairy tales and speeches are there, but not in front.
var genreWorth = []float64{0.5, 0.45, 0.45, 0.2, 0.4, 0.2, 0.35, 0.3, 0.15, -0.1, 0.25, -0.9, -1.1, -1.3, -1.6}

var styleWorth = map[string]float64{
	"Afrobeat": 1.5, "Highlife": 1.3, "Afro-Cuban": 1.2, "Afro-Cuban Jazz": 1.3, "African": 1, "Soukous": 1, "Mbalax": 1.1, "Ethio-jazz": 1.5, "Benga": 1, "Juju": 1, "Mbaqanga": 1.1, "Gnawa": 1, "Raï": 0.8, "Zouk": 0.9, "Compas": 1.1,
	"Funk": 1.4, "Soul": 1.1, "Soul-Jazz": 1.4, "Jazz-Funk": 1.5, "Boogaloo": 1.5, "Rhythm & Blues": 0.9, "Gospel": 0.9, "Disco": 0.9, "Boogie": 1.3, "Free Funk": 1.2, "P.Funk": 1.3, "Afro-funk": 1.5, "Bayou Funk": 1.3,
	"Salsa": 1, "Cumbia": 1.2, "Guaracha": 0.9, "Descarga": 1.4, "Son": 0.8, "Son Montuno": 1, "Guaguancó": 1.1, "Mambo": 0.9, "Cha-Cha": 0.8, "Bolero": 0.5, "Merengue": 0.8, "Tamborito": 1.4, "Porro": 1, "Vallenato": 0.6, "Champeta": 1, "Bossa Nova": 1.1, "Bossanova": 1.1, "MPB": 1, "Samba": 1, "Batucada": 1.1, "Forró": 0.7, "Baião": 0.9, "Tropicália": 1.4, "Nueva Cancion": 0.5, "Pachanga": 1, "Rumba": 1, "Danzon": 0.7, "Charanga": 1, "Plena": 0.9, "Bomba": 1, "Latin Jazz": 1.2,
	"Psychedelic Rock": 1.3, "Psychedelic": 1.2, "Krautrock": 1.2, "Prog Rock": 0.8, "Garage Rock": 1, "Freakbeat": 1.2, "Acid Rock": 1.1, "Space Rock": 0.9, "Beat": 0.8, "Mod": 0.8, "Surf": 0.8, "Folk Rock": 0.5, "Funk Metal": 0.2, "Art Rock": 0.6, "Jazz-Rock": 1, "Acid Folk": 0.9, "Post-Punk": 0.6, "New Wave": 0.4,
	"Fusion": 1, "Modal": 1.3, "Post Bop": 0.8, "Hard Bop": 0.8, "Spiritual Jazz": 1.5, "Free Jazz": 0.6, "Free Improvisation": 0.3, "Cool Jazz": 0.7, "Bop": 0.6, "Contemporary Jazz": 0.5, "Easy Listening": 0.4, "Space-Age": 0.9, "Lounge": 0.7, "Exotica": 1.1, "Big Band": 0.4, "Swing": 0.4, "Smooth Jazz": 0.3,
	"Library": 1.4, "Theme": 0.7, "Score": 0.8, "Soundtrack": 0.8, "Musique Concrète": 0.8, "Experimental": 0.6, "Ambient": 0.8, "New Age": 0.7, "Berlin-School": 0.9, "Synth-pop": 0.6, "Electro": 0.9, "Italo-Disco": 0.8, "Downtempo": 0.7, "Leftfield": 0.6, "Minimal": 0.3, "Abstract": 0.5, "Tribal": 0.4, "Broken Beat": 0.6,
	"Roots Reggae": 1.2, "Dub": 1.3, "Rocksteady": 1.2, "Ska": 0.9, "Lovers Rock": 1.1, "Reggae": 0.9, "Calypso": 0.9, "Soca": 0.7, "Mento": 1, "Dancehall": 0.5, "Steel Band": 0.8, "Reggae-Pop": 0.3,
	"Boom Bap": 0.9, "Conscious": 0.7, "Instrumental": 0.7, "Jazzy Hip-Hop": 1, "Breaks": 0.5, "Trip Hop": 0.7, "Cut-up/DJ": 0.6, "Turntablism": 0.5, "Beatdown": 0.4,
	"Folk": 0.3, "Fado": 0.5, "Flamenco": 0.6, "Gamelan": 0.9, "Hindustani": 0.7, "Carnatic": 0.6, "Bollywood": 1.2, "Indian Classical": 0.6, "Ghazal": 0.6, "Luk Thung": 1.1, "Molam": 1.3, "Luk Krung": 0.8, "Enka": 0.6, "Kayōkyoku": 0.9, "City Pop": 1.2, "Group Sounds": 1.2, "Min'yō": 0.6, "Arabic": 0.8, "Persian": 0.9, "Turkish": 0.8, "Anadolu Pop": 1.4, "Chalga": 0.2, "Laïkó": 0.6, "Rebetiko": 0.8, "Éntekhno": 0.6, "Chanson": 0.3, "Schlager": -0.4, "Volksmusik": -0.8, "Marches": -0.6, "Religious": -0.3, "Story": -0.8, "Speech": -0.8, "Educational": -0.6, "Comedy": -0.6, "Holiday": -1.4, "Novelty": -0.1, "Parody": -0.6, "Vocal": 0.1, "Ballad": 0.1, "Hardcore": -0.1, "Hard House": -0.4, "Hard Trance": -0.4, "Happy Hardcore": -0.5, "Trance": -0.2, "Euro House": -0.2, "Eurodance": -0.2, "Gabber": -0.3, "Hardstyle": -0.4,
}

// Copies that are not the record itself.
var copies = map[string]bool{"Unofficial Release": true, "Partially Unofficial": true, "Test Pressing": true, "White Label": true, "Mispress": true, "Misprint": true, "Transcription": true}
var again = map[string]bool{"Reissue": true, "Repress": true, "Remastered": true, "Club Edition": true}

func decade(y int) int {
	switch {
	case y == 0:
		return 7
	case y < 1950:
		return 0
	case y >= 2000:
		return 6
	}
	return (y - 1940) / 10
}

// credit writes the names the way they stand on the cover. "大貫妙子 = Taeko Ohnuki" is one artist in two alphabets: the one I can read is enough.
func credit(l []Credit) (s string, all []string) {
	var o []Credit
	for _, c := range l {
		if c.Name == "" {
			continue
		}
		all = append(all, c.Name)
		if n := len(o) - 1; n >= 0 && o[n].Join == "=" {
			if !latin(o[n].Name) && latin(c.Name) {
				o[n].Name = c.Name
			}
			o[n].Join = c.Join
			continue
		}
		o = append(o, c)
	}
	for i, c := range o {
		s += c.Name
		if i < len(o)-1 {
			switch j := c.Join; {
			case j == "" || j == ",":
				s += ", "
			case strings.HasPrefix(j, ","):
				s += j + " "
			default:
				s += " " + j + " "
			}
		}
	}
	return strings.TrimSuffix(strings.TrimSpace(s), ","), all
}

// latin says that at least half of the letters are.
func latin(s string) bool {
	yes, no := 0, 0
	for _, r := range s {
		if unicode.Is(unicode.Latin, r) {
			yes++
		} else if unicode.IsLetter(r) {
			no++
		}
	}
	return yes > 0 && yes >= no
}

func kind(r *Release) string {
	has := func(d string) bool {
		for _, x := range r.Desc {
			if x == d {
				return true
			}
		}
		return false
	}
	for _, m := range r.Media {
		if m == "Shellac" {
			return "78"
		}
	}
	for _, d := range []string{"LP", `7"`, `10"`, `12"`, "EP"} {
		if has(d) {
			return d
		}
	}
	return ""
}

func jitter(id uint32) float64 { // the same for the same record, every time
	x := id * 2654435761
	x ^= x >> 15
	x *= 2246822519
	x ^= x >> 13
	return float64(x%1000)/1000 - 0.5
}

func candidate(r Release, f *facts) (*Candidate, string) {
	if r.Master != 0 && !r.Main {
		return nil, "another pressing"
	}
	if r.Country == "" || r.Title == "" || len(r.Artists) == 0 {
		return nil, "no country, title or artist"
	}
	compilation := false
	for _, d := range r.Desc {
		if copies[d] || again[d] && r.Master == 0 {
			return nil, "a copy: " + d
		}
		if d == "Compilation" || d == "Sampler" || d == "Mixed" {
			compilation = true
		}
	}
	artist, all := credit(r.Artists)
	if a := r.Artists[0].ID; a == 194 || a == 355 || a == 118760 {
		return nil, "various or unknown artists"
	}
	bits, worth, n := 0, 0.0, 0.0
	for _, g := range r.Genres {
		if i, ok := genreNumber[g]; ok {
			bits |= 1 << i
			worth += genreWorth[i]
			n++
		}
	}
	if bits == 0 {
		return nil, "no genre"
	}
	c := &Candidate{ID: r.ID, Master: r.Master, Artist: artist, Artists: all, Title: r.Title, Year: r.Year, Country: r.Country, Genres: bits, Styles: r.Styles, Label: plainName(r.Label), Catno: r.Catno, Kind: kind(&r), Desc: r.Desc, Tracks: r.Tracks, Versions: 1}
	if strings.HasPrefix(c.Label, "Not On Label") {
		c.Label = ""
	}
	if s := strings.ToLower(c.Catno); s == "none" || s == "not on label" {
		c.Catno = ""
	}
	videos := r.Videos
	if r.Master != 0 {
		if m := f.masters[r.Master]; m != nil {
			c.Versions, c.Last = int(m.n), int(m.last)
			if c.Year == 0 && m.n > 1 {
				c.Year = int(m.first)
			}
			if len(videos) == 0 {
				for _, v := range m.video {
					if v.ID != "" {
						videos = append(videos, v)
					}
				}
			}
		}
	}
	c.Videos = bestVideos(videos, r.Title)
	here := f.numbers[r.Country]
	if h := f.homes[r.Artists[0].ID]; h != nil {
		best := 0
		for i := range h.n {
			if h.n[i] > h.n[best] {
				best = i
			}
			if h.n[i] > 0 && h.c[i] == here {
				c.HomeN[1] = int(h.n[i])
			}
		}
		c.Home, c.HomeN[0] = f.names[h.c[best]], int(h.n[best])
	}
	foreign := c.Home != "" && c.Home != r.Country && c.HomeN[0] >= 3 && c.HomeN[0] >= 3*c.HomeN[1]
	if foreign {
		if m := f.masters[r.Master]; r.Master == 0 || m != nil && m.in(f.numbers[c.Home]) {
			return nil, "a local pressing of an artist from somewhere else"
		}
	}

	s := worth/n + 0.9*jitter(r.ID)
	if len(c.Videos) > 0 {
		s += 2.2 + 0.4*math.Min(3, math.Log2(float64(len(videos))))
	}
	// A few versions say that a record is loved. Hundreds say that everybody has it already, and this is a site for digging.
	v := math.Log2(float64(c.Versions))
	s += 0.45*math.Min(4, v) - 0.55*math.Max(0, v-5)
	if c.Last-c.Year >= 15 && c.Year > 0 && c.Last >= 1995 {
		s += 0.6 // brought out again a generation later: somebody dug this one up
	}
	best, sum := 0.0, 0.0
	for _, x := range r.Styles {
		v := styleWorth[x]
		best = math.Max(best, v)
		sum += math.Min(0, v)
	}
	s += best + sum
	switch y := c.Year; {
	case y == 0:
		s -= 0.8
	case y < 1950:
		s -= 0.2
	case y < 1955:
	case y < 1964:
		s += 0.4
	case y <= 1983:
		s += 0.8
	case y < 1990:
		s += 0.4
	case y < 2000:
		s += 0.1
	default:
		s -= 0.6
	}
	if len(r.Tracks) == 0 {
		s -= 0.5
	}
	if compilation {
		s -= 1.4
	}
	if foreign {
		s -= 1.2
	}
	c.Score = math.Round(s*1000) / 1000
	return c, ""
}

// bestVideos puts the video first that is most likely to show the sleeve and to be there still: the whole record before a single song. Two are enough.
func bestVideos(l []Video, title string) (o [][2]string) {
	seen := map[string]bool{}
	take := func(ok func(t string) bool) {
		for _, v := range l {
			if len(o) < 2 && !seen[v.ID] && ok(strings.ToLower(v.Title)) {
				seen[v.ID] = true
				o = append(o, [2]string{v.ID, v.Title})
			}
		}
	}
	t := strings.ToLower(strings.Split(title, " / ")[0])
	take(func(s string) bool {
		return strings.Contains(s, "full album") || strings.Contains(s, "full lp") || strings.Contains(s, "disco completo") || strings.Contains(s, "album completo")
	})
	take(func(s string) bool { return len(t) > 2 && strings.Contains(s, t) })
	take(func(string) bool { return true })
	return
}
