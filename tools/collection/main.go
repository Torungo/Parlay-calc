// Reads Discogs' whole catalog (all releases, public domain, as a table) and keeps the records that could go into the collection.
//
//	go run . <releases.csv or a zip with it> <output folder>
//
// It goes through the file twice. First it learns what has to be known about the whole: how many versions a record has, where an artist is
// from (the country most of their own records come from), and videos that hang on another pressing. Then it takes the vinyl and shellac that
// was first released in its country, gives each a score, and keeps the best of every country, genre and decade. tools/collection/select.ts does the rest.
package main

import (
	"bufio"
	"bytes"
	"container/heap"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

// batches cuts the unpacked table into pieces of whole lines and hands them to every core.
func batches(path string, work func(t table, b []byte)) (bytesRead int64) {
	var in io.Reader
	if strings.HasSuffix(path, ".zip") {
		c := exec.Command("unzip", "-p", path)
		c.Stderr = os.Stderr
		out, err := c.StdoutPipe()
		check(err)
		check(c.Start())
		defer func() { check(c.Wait()) }()
		in = out
	} else {
		f, err := os.Open(path)
		check(err)
		defer f.Close()
		in = f
	}
	const size = 8 << 20
	r := bufio.NewReaderSize(in, 4<<20)
	line, err := r.ReadBytes('\n')
	check(err)
	columns, missing := header(line)
	if missing != "" {
		log.Fatalf("this is not the table I know, there is no column %s in: %s", missing, line)
	}
	pool := sync.Pool{New: func() any { b := make([]byte, 0, size+4<<20); return &b }}
	ch := make(chan *[]byte, runtime.NumCPU()*2)
	var wg sync.WaitGroup
	for i := 0; i < runtime.NumCPU(); i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for b := range ch {
				work(columns, *b)
				pool.Put(b)
			}
		}()
	}
	rest := make([]byte, 0, 4<<20) // starts at the start of a line
	start, next := time.Now(), time.Now().Add(30*time.Second)
	for done := false; !done; {
		b := pool.Get().(*[]byte)
		*b = append((*b)[:0], rest...)
		for want := len(rest) + size; len(*b) < want && !done; {
			if cap(*b)-len(*b) < 1<<20 {
				*b = append(*b, make([]byte, 1<<20)...)[:len(*b)]
			}
			n, err := r.Read((*b)[len(*b):cap(*b)])
			*b = (*b)[:len(*b)+n]
			bytesRead += int64(n)
			if err == io.EOF {
				done = true
			} else {
				check(err)
			}
		}
		cut := len(*b)
		if !done { // the last line break that is not inside quotes: there is an even number of quotes before it
			inside := bytes.Count(*b, []byte{'"'})%2 == 1
			for end := len(*b); ; {
				j := bytes.LastIndexByte((*b)[:end], '\n')
				if j < 0 {
					cut = 0
					break
				}
				if bytes.Count((*b)[j:end], []byte{'"'})%2 == 1 {
					inside = !inside
				}
				if !inside {
					cut = j + 1
					break
				}
				end = j
			}
		}
		rest = append(rest[:0], (*b)[cut:]...)
		if len(rest) > 256<<20 {
			log.Fatal("a line longer than 256 MB, this is not the table I know")
		}
		*b = (*b)[:cut]
		ch <- b
		if time.Now().After(next) {
			next = time.Now().Add(30 * time.Second)
			log.Printf("%.1f GB, %.0f MB/s", float64(bytesRead)/1e9, float64(bytesRead)/1e6/time.Since(start).Seconds())
		}
	}
	close(ch)
	wg.Wait()
	return
}

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

// ---------- First pass ----------

type master struct {
	n           uint16    // versions of it, on any medium
	first, last uint16    // years
	where       [6]uint16 // the first few countries it came out in, as numbers from 1 on
	video       [2]Video
}

func (m *master) in(c uint16) bool {
	for _, w := range m.where {
		if w == c+1 {
			return true
		}
	}
	return false
}
func (m *master) add(c uint16) {
	for i, w := range m.where {
		if w == c+1 {
			return
		}
		if w == 0 {
			m.where[i] = c + 1
			return
		}
	}
}

type home struct { // the three countries most of an artist's own records come from
	c [3]uint16
	n [3]uint16
}

func (h *home) add(c uint16) {
	k := -1
	for i := range h.c {
		if h.n[i] > 0 && h.c[i] == c {
			h.n[i]++
			return
		}
		if h.n[i] == 0 && k < 0 {
			k = i
		}
	}
	if k < 0 { // full: the smallest gives way, so a country that keeps coming gets in
		k = 0
		for i := range h.n {
			if h.n[i] < h.n[k] {
				k = i
			}
		}
		if h.n[k] > 1 {
			h.n[k]--
			return
		}
	}
	h.c[k], h.n[k] = c, 1
}

type facts struct {
	masters  map[uint32]*master
	homes    map[uint32]*home
	names    []string
	numbers  map[string]uint16
	mu       sync.RWMutex
	releases int
	media    map[string]int
}

func (f *facts) country(s string) uint16 {
	f.mu.RLock()
	n, ok := f.numbers[s]
	f.mu.RUnlock()
	if ok {
		return n
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if n, ok = f.numbers[s]; ok {
		return n
	}
	n = uint16(len(f.names))
	f.names = append(f.names, s)
	f.numbers[s] = n
	return n
}

// several says that a name on Discogs stands for more than one country, or for none: "Europe", "UK & US". Nobody is from there.
func several(country string) bool {
	switch country {
	case "", "Unknown", "Europe", "Worldwide", "Scandinavia", "Benelux", "Africa", "Asia", "South America", "Central America", "North America (inc Mexico)", "Australasia", "Middle East", "South East Asia", "South Pacific", "Gulf Cooperation Council":
		return true
	}
	return strings.Contains(country, "&") && !strings.Contains(country, "Tobago") && !strings.Contains(country, "Herzegovina") && !strings.Contains(country, "Barbuda") && !strings.Contains(country, "Nevis") && !strings.Contains(country, "Grenadines") && !strings.Contains(country, "Principe") && !strings.Contains(country, "Futuna")
}

type fact struct {
	master  uint32
	own     bool // the first version, or the only one
	artists []uint32
	country uint16
	year    int
	videos  []Video
	medium  string
}

func learn(path string) *facts {
	f := &facts{masters: map[uint32]*master{}, homes: map[uint32]*home{}, numbers: map[string]uint16{}, media: map[string]int{}}
	out := make(chan []fact, 64)
	var done sync.WaitGroup
	done.Add(1)
	go func() {
		defer done.Done()
		for l := range out {
			f.releases += len(l)
			for _, x := range l {
				f.media[x.medium]++
				if x.master != 0 {
					m := f.masters[x.master]
					if m == nil {
						m = &master{}
						f.masters[x.master] = m
					}
					if m.n < 65535 {
						m.n++
					}
					m.add(x.country)
					if y := uint16(x.year); y != 0 {
						if m.first == 0 || y < m.first {
							m.first = y
						}
						if y > m.last {
							m.last = y
						}
					}
					if !x.own {
						for _, v := range x.videos {
							if m.video[0].ID == "" {
								m.video[0] = v
							} else if m.video[1].ID == "" && m.video[0].ID != v.ID {
								m.video[1] = v
							}
						}
					}
				}
				if x.own && !several(f.names[x.country]) {
					for _, a := range x.artists {
						h := f.homes[a]
						if h == nil {
							h = &home{}
							f.homes[a] = h
						}
						h.add(x.country)
					}
				}
			}
		}
	}()
	n := batches(path, func(c table, b []byte) {
		var l []fact
		each(b, func(row [][]byte) {
			x := c.parse(row, false)
			t := fact{master: x.Master, own: x.Master == 0 || x.Main, country: f.country(x.Country), year: x.Year}
			if len(x.Media) > 0 {
				t.medium = x.Media[0]
			}
			for _, a := range x.Artists {
				if a.ID != 194 && a.ID != 355 && a.ID != 118760 { // Various, Unknown Artist, No Artist
					t.artists = append(t.artists, a.ID)
				}
			}
			for i, v := range x.Videos {
				if i < 2 {
					t.videos = append(t.videos, v)
				}
			}
			l = append(l, t)
		})
		out <- l
	})
	close(out)
	done.Wait()
	log.Printf("first pass: %d releases, %d masters, %d artists, %d country names, %.1f GB", f.releases, len(f.masters), len(f.homes), len(f.names), float64(n)/1e9)
	return f
}

// ---------- Second pass ----------

type Candidate struct {
	ID       uint32      `json:"id"`
	Master   uint32      `json:"m,omitempty"`
	Artist   string      `json:"a"`
	Artists  []string    `json:"as"` // everyone in the credit
	Title    string      `json:"t"`
	Year     int         `json:"y,omitempty"`
	Country  string      `json:"c"`
	Genres   int         `json:"g"`
	Styles   []string    `json:"s,omitempty"`
	Label    string      `json:"l,omitempty"`
	Catno    string      `json:"n,omitempty"`
	Kind     string      `json:"k,omitempty"`
	Desc     []string    `json:"d,omitempty"`
	Videos   [][2]string `json:"v,omitempty"`
	Tracks   []string    `json:"tr,omitempty"`
	Versions int         `json:"vs"`
	Last     int         `json:"ly,omitempty"` // year of the newest version
	Home     string      `json:"h,omitempty"`  // where the first artist's own records mostly come from
	HomeN    [2]int      `json:"hn"`           // how many from there, how many from here
	Score    float64     `json:"w"`
}

type pile []*Candidate // the worst on top

func (p pile) Len() int           { return len(p) }
func (p pile) Less(i, j int) bool { return p[i].Score < p[j].Score }
func (p pile) Swap(i, j int)      { p[i], p[j] = p[j], p[i] }
func (p *pile) Push(x any)        { *p = append(*p, x.(*Candidate)) }
func (p *pile) Pop() any          { o := *p; x := o[len(o)-1]; *p = o[:len(o)-1]; return x }

const perCell = 320

func pick(path string, f *facts, dir string) {
	type cell struct {
		c    uint16
		d, g int
	}
	piles := map[cell]*pile{}
	why := map[string]int{}
	own := map[string]*[16]int{} // how much of each genre a country has made; the last one is all of it
	out := make(chan []*Candidate, 64)
	var mu sync.Mutex
	var done sync.WaitGroup
	done.Add(1)
	go func() {
		defer done.Done()
		for l := range out {
			for _, c := range l {
				o := own[c.Country]
				if o == nil {
					o = &[16]int{}
					own[c.Country] = o
				}
				o[15]++
				for g := range genres {
					if c.Genres>>g&1 == 0 {
						continue
					}
					o[g]++
					k := cell{f.numbers[c.Country], decade(c.Year), g}
					p := piles[k]
					if p == nil {
						p = &pile{}
						piles[k] = p
					}
					if p.Len() < perCell {
						heap.Push(p, c)
					} else if (*p)[0].Score < c.Score {
						(*p)[0] = c
						heap.Fix(p, 0)
					}
				}
			}
		}
	}()
	batches(path, func(t table, b []byte) {
		var l []*Candidate
		no := map[string]int{}
		each(b, func(row [][]byte) {
			if m := t.raw(row, "release_formats_format_name"); !bytes.Contains(m, []byte("Vinyl")) && !bytes.Contains(m, []byte("Shellac")) {
				return
			}
			c, reason := candidate(t.parse(row, true), f)
			if c == nil {
				no[reason]++
				return
			}
			no["kept"]++
			l = append(l, c)
		})
		mu.Lock()
		for k, n := range no {
			why[k] += n
		}
		mu.Unlock()
		out <- l
	})
	close(out)
	done.Wait()

	byCountry := map[string]map[uint32]*Candidate{}
	for k, p := range piles {
		n := f.names[k.c]
		if byCountry[n] == nil {
			byCountry[n] = map[uint32]*Candidate{}
		}
		for _, c := range *p {
			byCountry[n][c.ID] = c
		}
	}
	check(os.MkdirAll(dir, 0o755))
	list := []map[string]any{}
	total := 0
	for n, m := range byCountry {
		l := make([]*Candidate, 0, len(m))
		for _, c := range m {
			l = append(l, c)
		}
		sort.Slice(l, func(i, j int) bool { return l[i].Score > l[j].Score || l[i].Score == l[j].Score && l[i].ID < l[j].ID })
		name := fmt.Sprintf("%03d.jsonl", f.numbers[n])
		file, err := os.Create(filepath.Join(dir, name))
		check(err)
		w := bufio.NewWriterSize(file, 1<<20)
		e := json.NewEncoder(w)
		e.SetEscapeHTML(false)
		for _, c := range l {
			check(e.Encode(c))
		}
		check(w.Flush())
		check(file.Close())
		list = append(list, map[string]any{"country": n, "file": name, "candidates": len(l), "own": own[n]})
		total += len(l)
	}
	sort.Slice(list, func(i, j int) bool { return list[i]["candidates"].(int) > list[j]["candidates"].(int) })
	b, err := json.MarshalIndent(map[string]any{"releases": f.releases, "vinyl": why, "media": top(f.media, 25), "countries": list}, "", " ")
	check(err)
	check(os.WriteFile(filepath.Join(dir, "candidates.json"), b, 0o644))
	log.Printf("second pass: %v", why)
	log.Printf("%d candidates from %d country names", total, len(list))
}

func top(m map[string]int, n int) map[string]int {
	k := make([]string, 0, len(m))
	for s := range m {
		k = append(k, s)
	}
	sort.Slice(k, func(i, j int) bool { return m[k[i]] > m[k[j]] })
	o := map[string]int{}
	for i, s := range k {
		if i < n {
			o[s] = m[s]
		}
	}
	return o
}

func main() {
	log.SetFlags(log.Ltime)
	if len(os.Args) != 3 {
		log.Fatal("usage: collection <releases.csv or .zip> <output folder>")
	}
	f := learn(os.Args[1])
	pick(os.Args[1], f, os.Args[2])
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	log.Printf("memory taken from the system: %.1f GB", float64(m.Sys)/1e9)
}
