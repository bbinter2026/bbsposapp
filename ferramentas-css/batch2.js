const fs=require('fs'),postcss=require('postcss');
const [,, inFile, outFile, dry]=process.argv;
const html=fs.readFileSync(inFile,'utf8');
const re=/(<style[^>]*>)([\s\S]*?)(<\/style>)/g;
const blocks=[];let m;while((m=re.exec(html)))blocks.push({start:m.index+m[1].length,end:m.index+m[1].length+m[2].length,css:m[2]});
const roots=blocks.map(b=>postcss.parse(b.css));
const norm=s=>s.replace(/\s+/g,' ').trim();
const ctxOf=n=>{const p=[];for(let x=n.parent;x&&x.type!=='root';x=x.parent)p.push('@'+x.name+' '+norm(x.params));return p.reverse().join('>')};
const RISKY=/dvh|svh|lvh|env\(|clamp\(|color-mix|min\(|max\(|@container|:has\(|subgrid|oklch|lab\(/i;
const rules=[];
roots.forEach((r,bi)=>r.walkRules(rule=>{
  if(rule.parent&&rule.parent.type==='atrule'&&/keyframes$/i.test(rule.parent.name))return;
  const props=new Map();
  rule.each(n=>{if(n.type==='decl'){props.set(n.prop.toLowerCase(),{imp:!!n.important,val:n.value})}});
  rules.push({rule,ctx:ctxOf(rule),sels:rule.selectors.map(norm),props,idx:rules.length});
}));
const bySel=new Map();
for(const r of rules)for(const s of r.sels){if(!bySel.has(s))bySel.set(s,[]);bySel.get(s).push(r)}
const covers=(R,s,p,imp)=>{for(const L of bySel.get(s)){if(L.idx<=R.idx)continue;if(!(L.ctx===''||L.ctx===R.ctx))continue;
  const d=L.props.get(p);if(!d)continue;if(RISKY.test(d.val))continue;if(d.imp||!imp)return true}return false};
const stats={decls:0,rules:0,ex:[]};
const kill=[];
for(const R of rules){
  const dead=[];
  R.rule.each(n=>{if(n.type!=='decl')return;const p=n.prop.toLowerCase();
    if(p.startsWith('--'))return; // variáveis: leitura por var() dependente do elemento; não mexer
    if(R.props.get(p)&&R.props.get(p).val!==n.value)return; // declaração repetida na própria regra (fallback): manter
    if(R.sels.every(s=>covers(R,s,p,!!n.important)))dead.push(n)});
  if(dead.length){kill.push([R,dead]);stats.decls+=dead.length;if(stats.ex.length<8)stats.ex.push(R.sels[0].slice(0,50)+' {'+dead.map(d=>d.prop).join(',')+'}')}
}
for(const [R,dead] of kill){dead.forEach(d=>d.remove());if(R.rule.nodes.filter(n=>n.type==='decl'||n.type==='rule'||n.type==='atrule').length===0){R.rule.remove();stats.rules++}}
for(const r of roots){let ch=true;while(ch){ch=false;r.walkAtRules(a=>{if(a.nodes&&a.nodes.length===0&&!/^(charset|import)$/i.test(a.name)){a.remove();ch=true}})}}
let out='',pos=0;blocks.forEach((b,i)=>{out+=html.slice(pos,b.start)+roots[i].toString();pos=b.end});out+=html.slice(pos);
if(!dry)fs.writeFileSync(outFile,out);
console.log(JSON.stringify({decls:stats.decls,rules:stats.rules}),'| bytes',html.length,'->',out.length,'(-'+(html.length-out.length)+')');console.log(stats.ex.join('\n'));
