package main

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
)

// One release out of the catalog, only the parts that are needed. The file is a table with one line per release. Where a release has several
// of something (artists, songs, videos), the cell holds a JSON list; where it has one, just that.

type Credit struct {
	ID         uint32
	Name, Join string
}
type Video struct{ ID, Title string }
type Release struct {
	ID, Master     uint32
	Main           bool
	Artists        []Credit
	Title, Country string
	Year           int
	Label, Catno   string
	Media          []string // Vinyl, Shellac, CD ...
	Desc           []string // LP, Album, 7", Reissue ...
	Genres, Styles []string
	Tracks         []string // "A1|Carmen|2:41"
	Videos         []Video
}

type table map[string]int // where each column is

var needed = []string{"releases_release_id", "releases_release_master_id", "releases_release_master_id_is_main_release", "releases_release_title", "releases_release_country", "releases_release_released",
	"artists_artist_id", "artists_artist_name", "artists_artist_anv", "artists_artist_join", "release_labels_label_name", "release_labels_label_catno", "release_formats_format_name", "format_descriptions_description",
	"release_genres_genre", "release_styles_style", "tracklist_track_position", "tracklist_track_title", "tracklist_track_duration", "release_videos_video_src", "release_videos_video_embed", "videos_video_title"}

func header(line []byte) (table, string) {
	t := table{}
	each(line, func(row [][]byte) {
		for i, c := range row {
			t[strings.TrimPrefix(string(c), "\ufeff")] = i
		}
	})
	for _, n := range needed {
		if _, ok := t[n]; !ok {
			return nil, n
		}
	}
	return t, ""
}

// each cuts whole lines of the table into cells. A cell in quotes may hold commas and line breaks; a quote in it is written twice.
func each(b []byte, f func(row [][]byte)) {
	row := make([][]byte, 0, 64)
	for i := 0; i < len(b); {
		row = row[:0]
		for {
			if i < len(b) && b[i] == '"' {
				s := i + 1
				j := s
				for {
					k := bytes.IndexByte(b[j:], '"')
					if k < 0 {
						return
					}
					j += k
					if j+1 < len(b) && b[j+1] == '"' {
						j += 2
						continue
					}
					break
				}
				row = append(row, b[s:j])
				i = j + 1
			} else {
				j := i
				for j < len(b) && b[j] != ',' && b[j] != '\n' {
					j++
				}
				row = append(row, bytes.TrimSuffix(b[i:j], []byte("\r")))
				i = j
			}
			if i < len(b) && b[i] == ',' {
				i++
				continue
			}
			if i < len(b) && b[i] == '\r' {
				i++
			}
			if i < len(b) && b[i] == '\n' {
				i++
			}
			break
		}
		f(row)
	}
}

func (t table) raw(row [][]byte, name string) []byte {
	if i := t[name]; i < len(row) {
		return row[i]
	}
	return nil
}
func plain(b []byte) string { return strings.ReplaceAll(string(b), `""`, `"`) }
func tidy(s string) string {
	return strings.Join(strings.FieldsFunc(s, func(r rune) bool { return r <= ' ' || r == 0xa0 || r == 0x200b || r == 0xfeff }), " ")
}
func (t table) one(row [][]byte, name string) string { return tidy(plain(t.raw(row, name))) }
func (t table) all(row [][]byte, name string) []string {
	b := t.raw(row, name)
	if len(b) == 0 {
		return nil
	}
	s := plain(b)
	if strings.HasPrefix(s, "[") && strings.HasSuffix(s, "]") {
		var l []any
		if json.Unmarshal([]byte(s), &l) == nil {
			o := make([]string, len(l))
			for i, v := range l {
				if x, ok := v.(string); ok {
					o[i] = tidy(x)
				} else if v != nil {
					j, _ := json.Marshal(v)
					o[i] = string(j)
				}
			}
			return o
		}
	}
	return []string{tidy(s)}
}

func number(s string) int {
	if i := strings.IndexByte(s, '.'); i > 0 { // some tables write whole numbers as 12.0
		s = s[:i]
	}
	n, _ := strconv.Atoi(s)
	return n
}

// youtubeID takes the eleven letters out of a video's address.
func youtubeID(src string) string {
	for _, k := range []string{"watch?v=", "youtu.be/", "/embed/", "&v=", "/shorts/", "/v/"} {
		if i := strings.Index(src, k); i >= 0 {
			id := src[i+len(k):]
			if len(id) > 11 {
				id = id[:11]
			}
			if len(id) == 11 && strings.IndexFunc(id, func(r rune) bool {
				return !(r == '-' || r == '_' || r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z')
			}) < 0 {
				return id
			}
		}
	}
	return ""
}

// parse reads one line. Without `full` only what the first pass needs.
func (t table) parse(row [][]byte, full bool) (r Release) {
	r.ID, r.Master, r.Country = uint32(number(t.one(row, "releases_release_id"))), uint32(number(t.one(row, "releases_release_master_id"))), t.one(row, "releases_release_country")
	r.Main = strings.EqualFold(t.one(row, "releases_release_master_id_is_main_release"), "true")
	if s := t.one(row, "releases_release_released"); len(s) >= 4 {
		if y := number(s[:4]); y >= 1880 && y <= 2100 {
			r.Year = y
		}
	}
	r.Media = t.all(row, "release_formats_format_name")
	r.Artists = t.artists(row)
	src, on, titles := t.all(row, "release_videos_video_src"), t.all(row, "release_videos_video_embed"), t.all(row, "videos_video_title")
	for i, s := range src {
		if id := youtubeID(s); id != "" && !(len(on) == len(src) && strings.EqualFold(on[i], "false")) {
			v := Video{ID: id}
			if len(titles) == len(src) {
				v.Title = titles[i]
			}
			r.Videos = append(r.Videos, v)
		}
	}
	if !full {
		return
	}
	r.Title, r.Desc, r.Genres, r.Styles = t.one(row, "releases_release_title"), t.all(row, "format_descriptions_description"), t.all(row, "release_genres_genre"), t.all(row, "release_styles_style")
	if l, n := t.all(row, "release_labels_label_name"), t.all(row, "release_labels_label_catno"); len(l) > 0 {
		r.Label = l[0]
		if len(n) == len(l) {
			r.Catno = n[0]
		}
	}
	names, places, times := t.all(row, "tracklist_track_title"), t.all(row, "tracklist_track_position"), t.all(row, "tracklist_track_duration")
	bar := func(s string) string { return strings.ReplaceAll(s, "|", "/") }
	for i, n := range names {
		if n == "" {
			continue
		}
		p, d := "", "" // empty ones are missing from these lists, so they only fit when they are as long
		if len(places) == len(names) {
			p = places[i]
		}
		if len(times) == len(names) {
			d = times[i]
		}
		r.Tracks = append(r.Tracks, bar(p)+"|"+bar(n)+"|"+bar(d))
	}
	return
}

// artists: the cell also lists the artists of single songs, behind the ones on the cover. When there are exactly as many words between the names as it takes, all of them are on the cover, otherwise only the first is sure.
func (t table) artists(row [][]byte) (o []Credit) {
	names, ids, anvs, joins := t.all(row, "artists_artist_name"), t.all(row, "artists_artist_id"), t.all(row, "artists_artist_anv"), t.all(row, "artists_artist_join")
	n := min(1, len(names))
	if len(joins) == len(names)-1 {
		n = len(names)
	}
	for i := 0; i < n; i++ {
		c := Credit{Name: plainName(names[i])}
		if i < len(ids) {
			c.ID = uint32(number(ids[i]))
		}
		if len(anvs) == len(names) && anvs[i] != "" {
			c.Name = anvs[i]
		}
		if i < n-1 {
			c.Join = joins[i]
		}
		o = append(o, c)
	}
	return
}

// plainName takes away the number Discogs puts behind names that several artists have: "Carmen (3)".
func plainName(s string) string {
	if n := len(s); n > 4 && s[n-1] == ')' {
		if i := strings.LastIndex(s, " ("); i > 0 && n-i <= 6 {
			if v, err := strconv.Atoi(s[i+2 : n-1]); err == nil && v > 0 {
				return s[:i]
			}
		}
	}
	return s
}
