"""Concept-matching spot test: student's chapter (title + its book's TOC) -> OpenStax sections.
Hand labels below are written BEFORE running. Scores recall on must-have, flags must-not hits,
and requires negative controls to return nothing."""
import json, os, re, sys, urllib.request, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(HERE, "out")  # gitignored; per-case model JSON lands here

def load_key():
    """ANTHROPIC_API_KEY from the environment, else from PrepClutch's own .env.local (gitignored).
    Never hardcode a key here: this repo is pushed to GitHub."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    env = os.path.join(REPO, ".env.local")
    if os.path.exists(env):
        for l in open(env):
            if l.startswith("ANTHROPIC_API_KEY="):
                return l.split("=", 1)[1].strip().strip('"')
    sys.exit("No ANTHROPIC_API_KEY: export it, or add it to ~/PrepClutch/.env.local (gitignored).")

KEY = load_key()
MODEL = sys.argv[1] if len(sys.argv) > 1 else "claude-sonnet-5-5"

def load(tsv):
    rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(HERE, tsv))]
    return "\n".join(f"{r[0]} | {r[1]} | {r[2]}" for r in rows if len(r) == 3 and r[1])

BOOKS = {"bio": ("OpenStax Biology for AP Courses 2e", load("os_bioap.tsv")),
         "stats": ("OpenStax Statistics (high school)", load("os_stats.tsv")),
         "ush": ("OpenStax Life, Liberty, and the Pursuit of Happiness (HS US History)", load("os_ush.tsv"))}

CAMPBELL = "1 Evolution, Themes of Biology | 2 Chemical Context of Life | 3 Water and Life | 4 Carbon | 5 Large Biological Molecules | 6 A Tour of the Cell | 7 Membrane Structure and Function | 8 An Introduction to Metabolism | 9 Cellular Respiration and Fermentation | 10 Photosynthesis | 11 Cell Communication | 12 The Cell Cycle | 13 Meiosis ..."
STARNES = "Overview: What is statistics? | 1 Data analysis | 2 Modeling distributions of data | 3 Describing relationships | 4 Collecting data | 5 Probability: what are the chances? | 6 Random variables | 7 Sampling distributions | 8 Estimating with confidence | 9 Testing a claim | 10 Comparing two populations or treatments | 11 Inference for distributions of categorical data | 12 More about regression"
HENRETTA = "Transformations of North America, 1491-1700 | British North America and the Atlantic world, 1607-1763 | Revolution and republican culture, 1754-1800 | Overlapping revolutions, 1800-1848 | Consolidating a Continental Union, 1844-1877 | Industrializing America, 1877-1917 | Global ambitions and domestic turmoil, 1890-1945 | ..."

def ids(*xs): return set(xs)
def ush_range(*prefixes):
    return {r.split(" | ")[0] for r in BOOKS["ush"][1].splitlines() if any(p in r.split(" | ")[1] for p in prefixes)}

CASES = [
  # name, book key, source book, source TOC, chapter, MUST (recall), OK (allowed extra), MUST_NOT
  ("A Campbell 9 resp", "bio", "Campbell Biology AP 12e (2021)", CAMPBELL, "9 Cellular Respiration and Fermentation",
   ids("m62786","m62787","m62788","m62789","m62790"), ids("m62791","m62792"), ids("m62982")),
  ("B Campbell 11 signaling", "bio", "Campbell Biology AP 12e (2021)", CAMPBELL, "11 Cell Communication",
   ids("m62798","m62799","m62800"), ids("m62801"), set()),
  ("C Starnes 11 chi-sq", "stats", "The Practice of Statistics for the AP Course 6e (2018)", STARNES, "11 Inference for distributions of categorical data",
   ids("m79675","m79676","m79678"), ids("m79674","m79679","m79683","m79685"), ids("m79682","m79656","m79670")),
  ("D Starnes 6 RVs", "stats", "The Practice of Statistics for the AP Course 6e (2018)", STARNES, "6 Random variables",
   ids("m79621","m79623","m79624","m79625"), ids("m79632","m79641","m79628","m79629","m79633"), ids("m79626","m79627","m79635")),
  ("E Starnes 12 regression", "stats", "The Practice of Statistics for the AP Course 6e (2018)", STARNES, "12 More about regression",
   ids("m79691"), ids("m79689","m79692","m79694","m79695","m79697","m79699","m79686"), set()),
  ("F Henretta 1800-48", "ush", "America's History (Henretta) 2021", HENRETTA, "Overlapping revolutions, 1800-1848",
   ush_range("1800–1828", "1828–1844"), ush_range("1844–1860"), ush_range("1763–1789", "1860–1877", "1877–1898")),
  ("G NEG stats->history", "ush", "The Practice of Statistics for the AP Course 6e (2018)", STARNES, "4 Collecting data", set(), set(), None),
  ("H NEG bio->stats", "stats", "Campbell Biology AP 12e (2021)", CAMPBELL, "9 Cellular Respiration and Fermentation", set(), set(), None),
]

PROMPT = """A high school student is studying one chapter of their own textbook. We can't use that textbook's text, so we want to quiz them from an openly licensed book instead, but ONLY on material that overlaps with what their chapter teaches. Quizzing them on topics their chapter doesn't cover wastes their time.

Student's textbook: {src}
That book's table of contents (for context on what this chapter does and doesn't cover): {toc}
The chapter they are studying: {chap}

Open book: {ob}
Its sections (id | chapter path | section title):
{sections}

Step 1: list the concepts the student's chapter teaches. You only have the title and the TOC, so mark each concept "inferred" and keep to what a chapter with that title in that book almost certainly covers. Use the neighboring chapters to rule out material taught elsewhere.
Step 2: for each concept, name the open-book section ids that teach it (none is a valid answer).
Step 3: list any section you considered but excluded because it goes beyond the student's chapter.

Return ONLY JSON:
{{"concepts":[{{"concept":"...","sections":["m..."],"coverage":"full|partial|none"}}],"excluded":[{{"id":"m...","why":"..."}}],"selected":["every section id you would quiz from"],"confidence":"high|medium|low","note":"one sentence"}}
If nothing in the open book overlaps, return selected: []."""

def call(case):
    name, bk, src, toc, chap, *_ = case
    ob, sections = BOOKS[bk]
    body = {"model": MODEL, "max_tokens": 10000,
            "messages": [{"role": "user", "content": PROMPT.format(src=src, toc=toc, chap=chap, ob=ob, sections=sections)}]}
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=json.dumps(body).encode(),
          headers={"x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        d = json.load(r)
    if d.get("stop_reason") != "end_turn":
        raise RuntimeError(f"{name}: stop_reason={d.get('stop_reason')} (truncated?)")
    txt = "".join(b.get("text", "") for b in d["content"])
    j = json.loads(re.search(r"\{.*\}", txt, re.S).group(0))
    return j, d["usage"]

results = {}
with cf.ThreadPoolExecutor(4) as ex:
    futs = {ex.submit(call, c): c for c in CASES}
    for f in cf.as_completed(futs):
        c = futs[f]
        try: results[c[0]] = f.result()
        except Exception as e: results[c[0]] = e

tin = tout = 0; passes = 0
for c in CASES:
    name, bk, src, toc, chap, must, ok, mustnot = c
    r = results[name]
    if isinstance(r, Exception): print(f"✖ {name}: ERROR {r}"); continue
    j, u = r; tin += u["input_tokens"]; tout += u["output_tokens"]
    sel = set(j.get("selected", []))
    valid = {l.split(" | ")[0] for l in BOOKS[bk][1].splitlines()}
    bogus = sel - valid
    if mustnot is None:  # negative control
        good = not sel
        print(f"{'✔' if good else '✖'} {name}: selected={sorted(sel)} conf={j.get('confidence')} — {j.get('note')}")
    else:
        hit = must & sel; bad = sel & mustnot; unlabeled = sel - must - ok - mustnot
        recall = len(hit) / len(must) if must else 1
        good = recall >= 0.8 and not bad and not bogus
        print(f"{'✔' if good else '✖'} {name}: recall {len(hit)}/{len(must)}  selected={len(sel)}  must-not hits={sorted(bad)}  unlabeled={sorted(unlabeled)}  invented-ids={sorted(bogus)}  conf={j.get('confidence')}")
        missing = must - sel
        if missing: print(f"     missed: {sorted(missing)}")
        gaps = [x["concept"] for x in j.get("concepts", []) if x.get("coverage") == "none"]
        if gaps: print(f"     reported gaps (no open-book coverage): {gaps}")
    passes += good
    os.makedirs(OUT, exist_ok=True)
    json.dump(j, open(os.path.join(OUT, f"{MODEL}_{name.split()[0]}.json"), "w"), indent=1)
print(f"\n{MODEL}: {passes}/{len(CASES)} pass · tokens in={tin} out={tout}")
sys.exit(0 if passes == len(CASES) else 1)  # non-zero on any failure, so it can gate
