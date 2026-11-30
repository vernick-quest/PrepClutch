import time
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'loc_check.py')).read().split('for title, author in BOOKS:')[0])
for title, author in [("american pageant","kennedy"),("psychology for AP","myers"),("chemistry","zumdahl"),("miller levine biology","miller")]:
    root = sru(f'dc.title="{title}" and dc.creator="{author}"', 50)
    best=None
    for rec in root.findall(".//m:record", NS):
        f=rec.find("m:datafield[@tag='505']", NS)
        if f is None: continue
        yr=rec.find("m:controlfield[@tag='008']", NS).text[7:11]
        if best is None or yr>best[0]: best=(yr," ".join((s.text or "") for s in f))
    print(f"== {title} {best[0]}: {best[1][:300]}...\n")
