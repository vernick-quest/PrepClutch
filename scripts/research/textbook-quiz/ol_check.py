import json, urllib.request, urllib.parse, sys

UA = {"User-Agent": "textbook-toc-spotcheck/0.1"}
BOOKS = [
    ("Campbell Biology", "Campbell"),
    ("Miller Levine Biology", "Miller"),
    ("The American Pageant", "Kennedy"),
    ("America's History", "Henretta"),
    ("Chemistry: The Central Science", "Brown"),
    ("Chemistry", "Zumdahl"),
    ("Conceptual Physics", "Hewitt"),
    ("Myers' Psychology for AP", "Myers"),
    ("The Practice of Statistics", "Starnes"),
    ("Ways of the World", "Strayer"),
]

def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

for title, author in BOOKS:
    q = urllib.parse.urlencode({"title": title, "author": author, "fields": "key,title,author_name,edition_count", "limit": 3})
    try:
        works = get(f"https://openlibrary.org/search.json?{q}")["docs"]
    except Exception as e:
        print(f"{title}: SEARCH ERROR {e}"); continue
    if not works:
        print(f"{title} ({author}): NO WORK FOUND"); continue
    total_ed = 0; with_toc = []
    for w in works:
        try:
            eds = get(f"https://openlibrary.org{w['key']}/editions.json?limit=200")["entries"]
        except Exception as e:
            print(f"  editions error {w['key']}: {e}"); continue
        total_ed += len(eds)
        for e in eds:
            toc = e.get("table_of_contents") or []
            if len(toc) >= 3:
                with_toc.append((e.get("key"), e.get("publish_date"), len(toc), (e.get("isbn_13") or e.get("isbn_10") or ["?"])[0], toc[:2]))
    print(f"{title} ({author}): works={len(works)} editions={total_ed} editions_with_TOC(>=3 entries)={len(with_toc)}")
    for k, d, n, isbn, sample in with_toc[:3]:
        print(f"    {k} {d} isbn={isbn} entries={n} sample={[s.get('title') if isinstance(s, dict) else s for s in sample]}")
