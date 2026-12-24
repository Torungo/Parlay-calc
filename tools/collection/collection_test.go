package main

import (
	"reflect"
	"testing"
)

const one = `<release id="1234567" status="Accepted"><images><image type="primary" uri="" uri150="" width="600" height="590"/></images><artists><artist><id>77</id><name>Silvertones (4)</name><anv>Los Silvertones</anv><join>Y</join><role></role><tracks></tracks></artist><artist><id>78</id><name>Carlos Martinez</name><anv></anv><join></join></artist></artists><title>Carmen / Old &quot;Buzzard&quot;  &amp; Co.</title><labels><label name="Loyola Records &amp; Tapes" catno="LYS-101 &gt; B" id="5"/><label name="Other" catno="x" id="6"/></labels><extraartists><artist><id>9</id><name>Nobody</name><role>Producer</role><title>Wrong</title></artist></extraartists><formats><format name="Vinyl" qty="1" text="small &lt;hole&gt;"><descriptions><description>7"</description><description>45 RPM</description><description>Single</description></descriptions></format></formats><genres><genre>Funk / Soul</genre><genre>Latin</genre></genres><styles><style>Funk</style><style>Guaguanc&#243;</style></styles><country>Panama</country><released>1971-00-00</released><notes>A &lt;release id="3"&gt; in a note &lt;/release&gt;</notes><data_quality>Needs Vote</data_quality><master_id is_main_release="true">99</master_id><tracklist><track><position>A</position><title>Carmen</title><duration>2:41</duration><extraartists><artist><id>4</id><name>X</name></artist></extraartists></track><track><position></position><title>Side B</title><duration></duration></track><track><position>B</position><title>Old | Buzzard</title><duration></duration></track><track><position></position><title>Medley</title><duration></duration><sub_tracks><track><position>C1</position><title>Inner</title><duration>1:00</duration></track></sub_tracks></track></tracklist><identifiers><identifier type="Matrix / Runout" description="a > b" value="LYS 101"/></identifiers><videos><video src="https://www.youtube.com/watch?v=abcDEF-_123" duration="161" embed="true"><title>Los Silvertones - Carmen</title><description>Panama funk &amp; more</description></video><video src="https://www.youtube.com/watch?v=zzzzzzzzzzz" duration="1" embed="false"><title>No</title><description></description></video><video src="https://youtu.be/QQQQQQQQQQQ?t=3" duration="1" embed="true"><title/><description/></video></videos><companies><company><id>1</id><name>Fab</name></company></companies></release>`

func TestParse(t *testing.T) {
	r := parse([]byte(one), true)
	want := Release{
		ID: 1234567, Master: 99, Main: true, Artists: []Credit{{77, "Los Silvertones", "Y"}, {78, "Carlos Martinez", ""}}, Title: `Carmen / Old "Buzzard" & Co.`, Country: "Panama", Year: 1971,
		Label: "Loyola Records & Tapes", Catno: "LYS-101 > B", Media: []string{"Vinyl"}, Desc: []string{`7"`, "45 RPM", "Single"}, Genres: []string{"Funk / Soul", "Latin"}, Styles: []string{"Funk", "Guaguancó"},
		Tracks: []string{"A|Carmen|2:41", "B|Old / Buzzard|", "|Medley|"}, Videos: []Video{{"abcDEF-_123", "Los Silvertones - Carmen"}, {"QQQQQQQQQQQ", ""}},
	}
	if !reflect.DeepEqual(r, want) {
		t.Fatalf("got  %+v\nwant %+v", r, want)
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

func TestCandidate(t *testing.T) {
	f := &facts{masters: map[uint32]*master{99: {n: 4, first: 1971, last: 2009}, 50: {n: 2, first: 1980, last: 1980, video: [2]Video{{"otherPress0", "x"}}}}, homes: map[uint32]*home{7: {c: [3]uint16{1, 0}, n: [3]uint16{9, 1}}}, names: []string{"Panama", "US"}, numbers: map[string]uint16{"Panama": 0, "US": 1}}
	base := func(g func(r *Release)) Release {
		r := parse([]byte(one), true)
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
