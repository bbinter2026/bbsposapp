import sys,json,glob,os
a,b=sys.argv[1],sys.argv[2]
tot=0;diff_files=0;lines=[]
for f in sorted(glob.glob(a+"/*.json")):
    if f.endswith("meta.json"): continue
    n=os.path.basename(f); g=b+"/"+n
    if not os.path.exists(g): lines.append(f"{n}: em falta"); continue
    x,y=json.load(open(f)),json.load(open(g)); tot+=1
    ks=set(x)|set(y); d=[k for k in ks if x.get(k)!=y.get(k)]
    if d: diff_files+=1; lines.append(f"{n}: {len(d)} elementos diferem (ex.: {d[0][-60:]})")
print(f"{tot} capturas comparadas | {diff_files} com diferenças")
print("\n".join(lines[:15]))
