package main

import (
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// line writes one row the way the table has it: quotes twice, lists as JSON.
func line(cells map[string]string) string {
	o := make([]string, len(needed)+1)
	for i, n := range needed {
		if v := cells[n]; strings.ContainsAny(v, "\",\n") {
			o[i] = `"` + strings.ReplaceAll(v, `"`, `""`) + `"`
		} else {
			o[i] = v
		}
	}
	o[len(needed)] = "\"a note, with \"\"quotes\"\"\nand a second line\""
	return strings.Join(o, ",") + "\n"
}

var columns, _ = header([]byte(strings.Join(needed, ",") + ",releases_release_notes\n"))
var one = map[string]string{
	"releases_release_id": "1234567", "releases_release_master_id": "99", "releases_release_master_id_is_main_release": "true", "releases_release_title": `Carmen / Old "Buzzard"  & Co.`, "releases_release_country": "Panama", "releases_release_released": "1971-00-00",
	"artists_artist_id": `["77", "78"]`, "artists_artist_name": `["Silvertones (4)", "Carlos Mart\u00ednez"]`, "artists_artist_anv": "Los Silvertones", "artists_artist_join": "Y", "release_labels_label_name": `["Loyola Records & Tapes", "Other"]`, "release_labels_label_catno": `["LYS-101, B", "x"]`,
	"release_formats_format_name": "Vinyl", "format_descriptions_description": `["7\"", "45 RPM", "Single"]`, "release_genres_genre": `["Funk / Soul", "Latin"]`, "release_styles_style": `["Funk", "Guaguanc\u00f3"]`,
	"tracklist_track_position": `["A", "B"]`, "tracklist_track_title": `["Carmen", "Old | Buzzard"]`, "tracklist_track_duration": "2:41", "release_videos_video_src": `["https://www.youtube.com/watch?v=abcDEF-_123", "https://www.youtube.com/watch?v=zzzzzzzzzzz", "https://youtu.be/QQQQQQQQQQQ?t=3"]`, "release_videos_video_embed": `["true", "false", "true"]`, "videos_video_title": `["Los Silvertones - Carmen", "No", "Side B"]`,
}

func read(cells map[string]string) (r Release) {
	each([]byte(line(cells)), func(row [][]byte) { r = columns.parse(row, true) })
	return
}

func TestParse(t *testing.T) {
	want := Release{
		ID: 1234567, Master: 99, Main: true, Artists: []Credit{{77, "Silvertones", "Y"}, {78, "Carlos Martínez", ""}}, Title: `Carmen / Old "Buzzard" & Co.`, Country: "Panama", Year: 1971,
		Label: "Loyola Records & Tapes", Catno: "LYS-101, B", Media: []string{"Vinyl"}, Desc: []string{`7"`, "45 RPM", "Single"}, Genres: []string{"Funk / Soul", "Latin"}, Styles: []string{"Funk", "Guaguancó"},
		Tracks: []string{"A|Carmen|", "B|Old / Buzzard|"}, Videos: []Video{{"abcDEF-_123", "Los Silvertones - Carmen"}, {"QQQQQQQQQQQ", "Side B"}},
	}
	if r := read(one); !reflect.DeepEqual(r, want) {
		t.Fatalf("got  %+v\nwant %+v", r, want)
	}
}

func TestTable(t *testing.T) {
	n := 0
	each([]byte("a,\"b, \"\"c\"\"\n\",\r\n,,\"\"\nlast,1,2"), func(row [][]byte) {
		n++
		if len(row) != 3 {
			t.Errorf("row %d has %d cells", n, len(row))
		}
		if n == 1 && plain(row[1]) != "b, \"c\"\n" {
			t.Errorf("%q", plain(row[1]))
		}
	})
	if n != 3 {
		t.Errorf("%d rows", n)
	}
	if _, missing := header([]byte("id,title\n")); missing == "" {
		t.Error("takes any table")
	}
	// The file is cut into pieces for all cores. No row may be lost or cut, wherever the line breaks in the notes are.
	path := filepath.Join(t.TempDir(), "x.csv")
	var b strings.Builder
	b.WriteString(strings.Join(needed, ",") + ",releases_release_notes\n")
	sum := 0
	for i := 1; b.Len() < 40<<20; i++ {
		c := maps.Clone(one)
		c["releases_release_id"] = strconv.Itoa(i)
		b.WriteString(line(c))
		sum += i
	}
	os.WriteFile(path, []byte(b.String()), 0o600)
	var mu sync.Mutex
	batches(path, func(c table, b []byte) {
		s := 0
		each(b, func(row [][]byte) {
			r := c.parse(row, false)
			if r.Country != "Panama" || len(row) != len(needed)+1 {
				t.Errorf("a broken row: %+v", r)
			}
			s += int(r.ID)
		})
		mu.Lock()
		sum -= s
		mu.Unlock()
	})
	if sum != 0 {
		t.Errorf("rows are missing or there twice: %d", sum)
	}
}

func TestArtists(t *testing.T) {
	for want, x := range map[string][3]string{ // names, variations, words between
		"Josh Wink":     {`["Josh Wink", "Johannes Heil", "Heiko Laux", "Sylk 130"]`, `["K.A.B.", "Merio"]`, `["&", "Presents"]`}, // a mix: the others are on its songs
		"St Germain":    {"St. Germain", "St Germain", ""},
		"A, B & C":      {`["A", "B", "C"]`, "", `[",", "&"]`},
		"[Unknown] (X)": {"[Unknown] (X)", "", ""},
		"A":             {`["A", "B"]`, "", ""},
	} {
		c := maps.Clone(one)
		c["artists_artist_name"], c["artists_artist_anv"], c["artists_artist_join"], c["artists_artist_id"] = x[0], x[1], x[2], "1"
		if s, _ := credit(read(c).Artists); s != want {
			t.Errorf("%q, want %q", s, want)
		}
	}
}

func TestCredit(t *testing.T) {
	for _, x := range []struct {
		l []Credit
		s string
	}{
		{[]Credit{{1, "Fela Kuti", "And"}, {2, "Afrika 70", ""}}, "Fela Kuti And Afrika 70"},
		{[]Credit{{1, "A", ","}, {2, "B", "&"}, {3, "C", ""}}, "A, B & C"},
		{[]Credit{{1, "A", ""}, {2, "B", ""}}, "A, B"},
		{[]Credit{{1, "A", ", Con"}, {2, "B", ","}}, "A, Con B"},
		{[]Credit{{1, "大貫妙子", "="}, {1, "Taeko Ohnuki", "&"}, {2, "B", ""}}, "Taeko Ohnuki & B"},
		{[]Credit{{1, "Tilahun Gessese", "="}, {1, "ጥላሁን ገሠሠ", ""}}, "Tilahun Gessese"},
		{[]Credit{{1, "ארץ", "="}, {1, "ארץ", ""}}, "ארץ"},
	} {
		if s, _ := credit(x.l); s != x.s {
			t.Errorf("%q, want %q", s, x.s)
		}
	}
	for in, out := range map[string]string{"Carmen (3)": "Carmen", "Chicago (Band)": "Chicago (Band)", "1984 (12345)": "1984 (12345)", "X": "X", "Prince (2) ": "Prince (2) "} {
		if plainName(in) != out {
			t.Errorf("%q gives %q", in, plainName(in))
		}
	}
}

func TestHome(t *testing.T) {
	h := &home{}
	for _, c := range []uint16{1, 2, 3, 4, 4, 4, 1, 4} { // four countries in three places: the one that keeps coming has to be there
		h.add(c)
	}
	best := 0
	for i := range h.n {
		if h.n[i] > h.n[best] {
			best = i
		}
	}
	if h.c[best] != 4 {
		t.Fatalf("%+v", h)
	}
}

func TestSeveral(t *testing.T) {
	for _, s := range []string{"Europe", "UK & Europe", "USA, Canada & UK", ""} {
		if !several(s) {
			t.Error(s)
		}
	}
	for _, s := range []string{"Trinidad & Tobago", "Panama", "Bosnia & Herzegovina", "Saint Vincent And The Grenadines"} {
		if several(s) {
			t.Error(s)
		}
	}
}

func TestCandidate(t *testing.T) {
	f := &facts{masters: map[uint32]*master{99: {n: 4, first: 1971, last: 2009}, 98: {n: 2, where: [6]uint16{1, 2}}, 97: {n: 2, where: [6]uint16{1, 9}}, 50: {n: 2, first: 1980, last: 1980, video: [2]Video{{"otherPress0", "x"}}}}, homes: map[uint32]*home{7: {c: [3]uint16{1, 0}, n: [3]uint16{9, 1}}}, names: []string{"Panama", "US"}, numbers: map[string]uint16{"Panama": 0, "US": 1}}
	base := func(g func(r *Release)) Release {
		r := read(one)
		g(&r)
		return r
	}
	for name, x := range map[string]struct {
		r  Release
		no string
	}{
		"fine":            {base(func(r *Release) {}), ""},
		"later pressing":  {base(func(r *Release) { r.Main = false }), "another pressing"},
		"reissue":         {base(func(r *Release) { r.Master = 0; r.Desc = append(r.Desc, "Reissue") }), "a copy: Reissue"},
		"bootleg":         {base(func(r *Release) { r.Desc = append(r.Desc, "Unofficial Release") }), "a copy: Unofficial Release"},
		"various":         {base(func(r *Release) { r.Artists[0].ID = 194 }), "various or unknown artists"},
		"pressed locally": {base(func(r *Release) { r.Master = 0; r.Artists[0].ID = 7 }), "a local pressing of an artist from somewhere else"},
		"pressed at home": {base(func(r *Release) { r.Master = 98; r.Artists[0].ID = 7 }), "a local pressing of an artist from somewhere else"},
		"only made here":  {base(func(r *Release) { r.Master = 97; r.Artists[0].ID = 7 }), ""},
	} {
		if _, no := candidate(x.r, f); no != x.no {
			t.Errorf("%s: %q", name, no)
		}
	}
	a, _ := candidate(base(func(r *Release) {}), f)
	b, _ := candidate(base(func(r *Release) { r.Styles = nil; r.Videos = nil }), f)
	if a.Score < b.Score+2 || a.Versions != 4 || a.Last != 2009 || a.Kind != `7"` || a.Videos[0][0] != "abcDEF-_123" {
		t.Errorf("%+v\n%+v", a, b)
	}
	if c, _ := candidate(base(func(r *Release) { r.Master = 50; r.Videos = nil }), f); len(c.Videos) != 1 || c.Videos[0][0] != "otherPress0" {
		t.Errorf("the video of another pressing is missing: %+v", c)
	}
}
