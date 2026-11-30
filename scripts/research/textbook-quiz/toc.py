import sys, re, xml.etree.ElementTree as ET, os
repo, coll = sys.argv[1], sys.argv[2]
NS={'col':'http://cnx.rice.edu/collxml','md':'http://cnx.rice.edu/mdml'}
def mtitle(m):
    p=f"{repo}/modules/{m}/index.cnxml"
    if not os.path.exists(p): return "?"
    t=re.search(r'<title>(.*?)</title>', open(p).read(), re.S); return re.sub(r'\s+',' ',t.group(1)) if t else "?"
def walk(node, path, depth):
    n=0
    for ch in node.find('col:content',NS) or []:
        tag=ch.tag.split('}')[1]
        if tag=='subcollection':
            walk(ch, path+[ch.find('md:title',NS).text], depth+1)
        elif tag=='module':
            t=mtitle(ch.get('document'))
            if t.lower() in ('introduction','key terms','chapter summary','review questions','critical thinking questions','?'): continue
            print(f"{ch.get('document')}\t{' > '.join(path)}\t{t}")
root=ET.parse(f"{repo}/collections/{coll}").getroot()
walk(root, [], 0)
