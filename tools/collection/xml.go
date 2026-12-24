package main

import (
	"bytes"
	"strconv"
	"strings"
)

// One release out of Discogs' file, only the parts that are needed. The file is one huge XML document, but its shape is simple,
// so this walks the tags itself: many times faster than a general XML reader.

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

type tag struct {
	name, attrs []byte
	close, self bool
}
type walker struct {
	b   []byte
	i   int
	end [40]byte
}

func (w *walker) closing(name []byte) []byte {
	e := append(w.end[:0], '<', '/')
	return append(append(e, name...), '>')
}

// next gives the next tag and the text before it.
func (w *walker) next() (t tag, text []byte, ok bool) {
	j := bytes.IndexByte(w.b[w.i:], '<')
	if j < 0 {
		return t, nil, false
	}
	text = w.b[w.i : w.i+j]
	s := w.i + j + 1
	// A ">" inside an attribute is allowed in XML, so quotes are followed.
	e, q := s, byte(0)
	for ; e < len(w.b); e++ {
		c := w.b[e]
		if q != 0 {
			if c == q {
				q = 0
			}
		} else if c == '"' || c == '\'' {
			q = c
		} else if c == '>' {
			break
		}
	}
	if e >= len(w.b) {
		return t, nil, false
	}
	in := w.b[s:e]
	w.i = e + 1
	if len(in) > 0 && in[0] == '/' {
		t.close = true
		in = in[1:]
	} else if len(in) > 0 && in[len(in)-1] == '/' {
		t.self = true
		in = in[:len(in)-1]
	}
	k := bytes.IndexAny(in, " \t\r\n")
	if k < 0 {
		t.name = in
	} else {
		t.name, t.attrs = in[:k], in[k:]
	}
	return t, text, true
}

// skip goes on behind the end of the element that was just opened.
func (w *walker) skip(name []byte) {
	end := w.closing(name)
	if j := bytes.Index(w.b[w.i:], end); j >= 0 {
		w.i += j + len(end)
	} else {
		w.i = len(w.b)
	}
}

// text of the element that was just opened, up to its end. Elements inside it are passed over.
func (w *walker) text(t tag) string {
	if t.self {
		return ""
	}
	end := w.closing(t.name)
	j := bytes.Index(w.b[w.i:], end)
	if j < 0 {
		w.i = len(w.b)
		return ""
	}
	s := clean(w.b[w.i : w.i+j])
	w.i += j + len(end)
	return s
}

func attr(a []byte, name string) string {
	for i := 0; i < len(a); {
		j := bytes.Index(a[i:], []byte(name))
		if j < 0 {
			return ""
		}
		p := i + j
		k := p + len(name)
		if (p == 0 || a[p-1] <= ' ') && k+1 < len(a) && a[k] == '=' {
			q := a[k+1]
			e := bytes.IndexByte(a[k+2:], q)
			if e < 0 {
				return ""
			}
			return clean(a[k+2 : k+2+e])
		}
		i = k
	}
	return ""
}

// clean undoes XML's escapes and makes every run of white space one space.
func clean(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	s := string(b)
	if strings.IndexByte(s, '&') >= 0 {
		var o strings.Builder
		for i := 0; i < len(s); {
			if s[i] == '&' {
				if e := strings.IndexByte(s[i:min(len(s), i+12)], ';'); e > 1 {
					n := s[i+1 : i+e]
					r := rune(-1)
					switch n {
					case "amp":
						r = '&'
					case "lt":
						r = '<'
					case "gt":
						r = '>'
					case "quot":
						r = '"'
					case "apos":
						r = '\''
					default:
						if n[0] == '#' {
							base, d := 10, n[1:]
							if len(d) > 1 && (d[0] == 'x' || d[0] == 'X') {
								base, d = 16, d[1:]
							}
							if v, err := strconv.ParseInt(d, base, 32); err == nil {
								r = rune(v)
							}
						}
					}
					if r >= 0 {
						o.WriteRune(r)
						i += e + 1
						continue
					}
				}
			}
			o.WriteByte(s[i])
			i++
		}
		s = o.String()
	}
	return strings.Join(strings.FieldsFunc(s, func(r rune) bool { return r <= ' ' || r == 0xa0 || r == 0x200b || r == 0xfeff }), " ")
}

func number(b []byte) int {
	n := 0
	for _, c := range b {
		if c < '0' || c > '9' {
			break
		}
		n = n*10 + int(c-'0')
	}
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

// parse reads one <release ...>...</release>.
func parse(b []byte, full bool) (r Release) {
	w := walker{b: b}
	t, _, ok := w.next()
	if !ok {
		return
	}
	r.ID = uint32(number([]byte(attr(t.attrs, "id"))))
	for {
		t, _, ok := w.next()
		if !ok || t.close {
			return
		}
		if t.self {
			continue
		}
		switch string(t.name) {
		case "artists":
			r.Artists = artists(&w)
		case "title":
			r.Title = w.text(t)
		case "country":
			r.Country = w.text(t)
		case "released":
			s := w.text(t)
			if len(s) >= 4 {
				if y := number([]byte(s[:4])); y >= 1880 && y <= 2100 {
					r.Year = y
				}
			}
		case "master_id":
			r.Main = attr(t.attrs, "is_main_release") == "true"
			r.Master = uint32(number([]byte(w.text(t))))
		case "labels":
			for {
				l, _, ok := w.next()
				if !ok || l.close && string(l.name) == "labels" {
					break
				}
				if r.Label == "" && string(l.name) == "label" && !l.close {
					r.Label, r.Catno = attr(l.attrs, "name"), attr(l.attrs, "catno")
				}
			}
		case "formats":
			for {
				f, _, ok := w.next()
				if !ok || f.close && string(f.name) == "formats" {
					break
				}
				if f.close {
					continue
				}
				if string(f.name) == "format" {
					r.Media = append(r.Media, attr(f.attrs, "name"))
				} else if string(f.name) == "description" {
					r.Desc = append(r.Desc, w.text(f))
				}
			}
		case "genres":
			r.Genres = list(&w, "genres", "genre")
		case "styles":
			r.Styles = list(&w, "styles", "style")
		case "tracklist":
			if full {
				r.Tracks = tracks(&w)
			} else {
				w.skip(t.name)
			}
		case "videos":
			for {
				v, _, ok := w.next()
				if !ok || v.close && string(v.name) == "videos" {
					break
				}
				if v.close || string(v.name) != "video" {
					continue
				}
				id, on, title := youtubeID(attr(v.attrs, "src")), attr(v.attrs, "embed") != "false", ""
				if !v.self {
					for {
						x, _, ok := w.next()
						if !ok || x.close && string(x.name) == "video" {
							break
						}
						if string(x.name) == "title" && !x.close {
							title = w.text(x)
						} else if !x.close && !x.self {
							w.skip(x.name)
						}
					}
				}
				if id != "" && on {
					r.Videos = append(r.Videos, Video{id, title})
				}
			}
		default:
			w.skip(t.name)
		}
	}
}

func list(w *walker, outer, inner string) (o []string) {
	for {
		t, _, ok := w.next()
		if !ok || t.close && string(t.name) == outer {
			return
		}
		if string(t.name) == inner && !t.close {
			o = append(o, w.text(t))
		}
	}
}

func artists(w *walker) (o []Credit) {
	var c Credit
	anv := ""
	for {
		t, _, ok := w.next()
		if !ok || t.close && string(t.name) == "artists" {
			return
		}
		if t.close {
			if string(t.name) == "artist" {
				if anv != "" {
					c.Name = anv
				}
				o = append(o, c)
				c, anv = Credit{}, ""
			}
			continue
		}
		switch string(t.name) {
		case "id":
			c.ID = uint32(number([]byte(w.text(t))))
		case "name":
			c.Name = plainName(w.text(t))
		case "anv":
			anv = w.text(t)
		case "join":
			c.Join = w.text(t)
		case "artist":
		default:
			if !t.self {
				w.skip(t.name)
			}
		}
	}
}

// plainName takes away the number Discogs puts behind names that several artists have: "Carmen (3)".
func plainName(s string) string {
	if n := len(s); n > 4 && s[n-1] == ')' {
		if i := strings.LastIndex(s, " ("); i > 0 && n-i <= 6 && number([]byte(s[i+2:])) > 0 && strings.IndexFunc(s[i+2:n-1], func(r rune) bool { return r < '0' || r > '9' }) < 0 {
			return s[:i]
		}
	}
	return s
}

func tracks(w *walker) (o []string) {
	bar := func(s string) string { return strings.ReplaceAll(s, "|", "/") }
	for {
		t, _, ok := w.next()
		if !ok || t.close && string(t.name) == "tracklist" {
			return
		}
		if t.close || t.self || string(t.name) != "track" {
			continue
		}
		pos, title, dur, parts := "", "", "", false
	track:
		for {
			x, _, ok := w.next()
			if !ok {
				return
			}
			if x.close {
				if string(x.name) == "track" {
					break track
				}
				continue
			}
			switch string(x.name) {
			case "position":
				pos = w.text(x)
			case "title":
				title = w.text(x)
			case "duration":
				dur = w.text(x)
			default: // artists, extraartists, sub_tracks
				if !x.self {
					parts = parts || string(x.name) == "sub_tracks" // a medley, or a symphony with its movements: one track, under its own name
					w.skip(x.name)
				}
			}
		}
		if title != "" && (pos != "" || dur != "" || parts) { // a title alone is a heading like "Side A"
			o = append(o, bar(pos)+"|"+bar(title)+"|"+bar(dur))
		}
	}
}
