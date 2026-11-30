import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'loc_check.py')).read().split('for title, author in BOOKS:')[0])
import re
for title, author in BOOKS:
    root = sru(f'dc.title="{title}" and dc.creator="{author}"', 50)
    yrs=[]
    for rec in root.findall(".//m:record", NS):
        has = rec.find("m:datafield[@tag='505']", NS) is not None or any("toc" in (sf.text or "").lower() for sf in rec.findall("m:datafield[@tag='856']/m:subfield[@code='u']", NS))
        if not has: continue
        c = rec.find("m:controlfield[@tag='008']", NS)
        yrs.append(c.text[7:11] if c is not None else "?")
    print(f"{title}: years with contents = {sorted(yrs, reverse=True)}")
