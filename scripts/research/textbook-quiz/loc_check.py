import urllib.request, urllib.parse, xml.etree.ElementTree as ET

NS = {"m": "http://www.loc.gov/MARC21/slim"}
BOOKS = [
    ("campbell biology", "campbell"),
    ("miller levine biology", "miller"),
    ("american pageant", "kennedy"),
    ("america's history", "henretta"),
    ("chemistry the central science", "brown"),
    ("chemistry", "zumdahl"),
    ("conceptual physics", "hewitt"),
    ("psychology for AP", "myers"),
    ("practice of statistics", "starnes"),
    ("ways of the world", "strayer"),
]

def sru(cql, n=25):
    q = urllib.parse.urlencode({"version": "1.1", "operation": "searchRetrieve", "query": cql,
                                "maximumRecords": n, "recordSchema": "marcxml"})
    req = urllib.request.Request(f"http://lx2.loc.gov:210/LCDB?{q}", headers={"User-Agent": "textbook-toc-spotcheck/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return ET.fromstring(r.read())

for title, author in BOOKS:
    try:
        root = sru(f'dc.title="{title}" and dc.creator="{author}"')
    except Exception as e:
        print(f"{title}: ERROR {e}"); continue
    recs = root.findall(".//m:record", NS)
    n505 = 0; n856toc = 0; ex = None
    for rec in recs:
        has505 = rec.find("m:datafield[@tag='505']", NS) is not None
        toclinks = [sf.text for df in rec.findall("m:datafield[@tag='856']", NS)
                    for sf in df.findall("m:subfield[@code='u']", NS) if sf.text and "toc" in sf.text.lower()]
        if has505: n505 += 1
        if toclinks: n856toc += 1
        if (has505 or toclinks) and ex is None:
            t = rec.find("m:datafield[@tag='245']/m:subfield[@code='a']", NS)
            d = rec.find("m:datafield[@tag='264']/m:subfield[@code='c']", NS) or rec.find("m:datafield[@tag='260']/m:subfield[@code='c']", NS)
            ex = (t.text if t is not None else "?", d.text if d is not None else "?", toclinks[:1])
    print(f"{title} ({author}): records={len(recs)} with_505_contents={n505} with_TOC_link={n856toc} example={ex}")
