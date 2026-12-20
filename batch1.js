const fs=require('fs'),postcss=require('postcss');
const [,, inFile, outFile]=process.argv;
const html=fs.readFileSync(inFile,'utf8');
const DEAD=['as-chips','kpi-label','menu-sub','neg','pb-sub2','pr-promo','w3'];
const re=/(<style[^>]*>)([\s\S]*?)(<\/style>)/g;
const blocks=[];let m;while((m=re.exec(html)))blocks.push({start:m.index+m[1].length,end:m.index+m[1].length+m[2].length,css:m[2]});
const roots=blocks.map(b=>postcss.parse(b.css));
const stats={deadRules:0,deadSelParts:0,dupRules:0,dupKeyframes:0};
// A) classes mortas
const hit=(sel,c)=>new RegExp('\\.'+c+'(?![\\w-])').test(sel);
const inNot=(sel,c)=>new RegExp(':not\\([^)]*\\.'+c+'(?![\\w-])').test(sel);
roots.forEach(r=>r.walkRules(rule=>{
  if(rule.parent&&rule.parent.type==='atrule'&&/keyframes$/i.test(rule.parent.name))return;
  const keep=[];let removed=0;
  for(const s of rule.selectors){
    const dead=DEAD.some(c=>hit(s,c)&&!inNot(s,c));
    if(dead)removed++;else keep.push(s);
  }
  if(removed){stats.deadSelParts+=removed;if(!keep.length){stats.deadRules++;rule.remove()}else rule.selectors=keep}
}));
// remove at-rules vazios
roots.forEach(r=>{let ch=true;while(ch){ch=false;r.walkAtRules(a=>{if(a.nodes&&a.nodes.length===0){a.remove();ch=true}})}});
// B) duplicados exatos: remove o anterior, mantém o último
const ctxOf=n=>{const p=[];for(let x=n.parent;x&&x.type!=='root';x=x.parent)p.push('@'+x.name+' '+x.params.replace(/\s+/g,' '));return p.reverse().join('>')};
const norm=s=>s.replace(/\s+/g,' ').trim();
const declKey=rule=>rule.nodes.filter(n=>n.type==='decl').map(d=>d.prop.toLowerCase()+':'+norm(d.value)+(d.important?'!i':'')).join(';');
const hasOnlyDecls=rule=>rule.nodes.every(n=>n.type==='decl');
const last=new Map();const all=[];
roots.forEach((r,bi)=>r.walk(n=>{
  if(n.type==='rule'&&hasOnlyDecls(n)&&!(n.parent.type==='atrule'&&/keyframes$/i.test(n.parent.name))){
    const k='R|'+ctxOf(n)+'|'+norm(n.selector)+'|'+declKey(n);all.push([k,n,'rule']);last.set(k,n);
  }else if(n.type==='atrule'&&/keyframes$/i.test(n.name)){
    const k='K|'+ctxOf(n)+'|'+n.name+' '+n.params+'|'+norm(n.nodes.map(x=>x.toString()).join('}'));all.push([k,n,'kf']);last.set(k,n);
  }
}));
for(const [k,n,t] of all){if(last.get(k)!==n){n.remove();t==='kf'?stats.dupKeyframes++:stats.dupRules++}}
roots.forEach(r=>{let ch=true;while(ch){ch=false;r.walkAtRules(a=>{if(a.nodes&&a.nodes.length===0&&!/^(charset|import)$/i.test(a.name)){a.remove();ch=true}})}});
let out='',pos=0;
blocks.forEach((b,i)=>{out+=html.slice(pos,b.start)+roots[i].toString();pos=b.end});out+=html.slice(pos);
fs.writeFileSync(outFile,out);
console.log(JSON.stringify(stats),'| bytes',html.length,'->',out.length,'(-'+(html.length-out.length)+')');
