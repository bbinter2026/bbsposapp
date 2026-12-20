/* BBS POS · módulo Gestão Avançada de Relatórios. Carregado a pedido por bbsMod("repadv"). */
/* ===== BBS POS · Gestão Avançada de Relatórios (módulo aditivo, licença "repadv") ===== */
/*RPA-CORE-START*/
function createRPA(env){
  const r2=a=>Math.round((Number(a)||0)*100)/100;
  const TYPES={devolucao:"Devolução",desconto:"Desconto autorizado",cancelamento:"Cancelamento",anulacao:"Anulação de correção"};
  const MIN_MOTIVO=5;
  /* Única escrita permitida deste módulo: settings/config -> campos repAdj e repRecon. */
  async function loadCfg(){return (await env.dbGet("settings","config"))||{key:"config"}}
  async function saveCfg(patch){
    const cur=await loadCfg();
    const next={...cur,key:"config",...patch};
    await env.dbPut("settings",next);
    return next;
  }
  const payload=a=>JSON.stringify([a.id,a.seq,a.type,a.order,a.rec_no||"",a.original_value,a.net_before,a.correction,a.net_after,a.motivo,a.ts,a.user,a.username,a.empresa_id,a.ref||"",a.detail||"",a.prev]);
  async function hash(s){const h=await env.sha256(s);return h||("x"+s.length+"_"+s.split("").reduce((x,c)=>(x*31+c.charCodeAt(0))>>>0,7))}
  const effective=list=>{const gone=new Set(list.filter(a=>a.type==="anulacao").map(a=>a.ref));return list.filter(a=>a.type!=="anulacao"&&!gone.has(a.id))};
  const sumFor=(list,orderId)=>r2(effective(list).filter(a=>String(a.order)===String(orderId)).reduce((s,a)=>s+(+a.correction||0),0));
  function validate(order,list,type,amount,motivo,user){
    if(!user||!["admin","owner"].includes(user.role))return"Apenas Administradores/Proprietários podem registar correções.";
    if(!TYPES[type]||type==="anulacao")return"Tipo de correção inválido.";
    if(!order)return"Venda não encontrada.";
    if(order.status!=="paid")return"Só é possível corrigir vendas concluídas (pagas).";
    if(String(motivo||"").trim().length<MIN_MOTIVO)return"Indique o motivo (mínimo "+MIN_MOTIVO+" caracteres).";
    const remaining=r2((+order.total||0)-sumFor(list,order.id));
    if(remaining<=0.001)return"Esta venda já está totalmente corrigida/cancelada.";
    if(type==="cancelamento")return null;
    const a=r2(amount);
    if(!(a>0))return"Indique um valor superior a zero.";
    if(a>remaining+0.001)return"O valor excede o saldo corrigível da venda ("+remaining.toFixed(2)+").";
    return null;
  }
  async function addAdjustment({orderId,type,amount,motivo,detail}){
    const user=env.user();
    const order=await env.dbGet("orders",orderId);
    const cfg=await loadCfg();
    const list=Array.isArray(cfg.repAdj)?cfg.repAdj:[];
    const err=validate(order,list,type,amount,motivo,user);
    if(err)return{ok:false,error:err};
    const before=r2((+order.total||0)-sumFor(list,order.id));
    const corr=type==="cancelamento"?before:r2(amount);
    const prev=list.length?list[list.length-1].h:"0";
    const e={id:"ra"+Date.now().toString(36)+Math.random().toString(36).slice(2,6),seq:list.length+1,type,order:order.id,rec_no:order.rec_no||"",
      original_value:r2(order.total),net_before:before,correction:corr,net_after:r2(before-corr),motivo:String(motivo).trim(),
      ts:env.now(),user:user.name||"",username:user.username||"",role:user.role,empresa_id:env.emp().id||"",empresa_nome:env.emp().nome||"",detail:String(detail||"").trim(),prev};
    e.h=await hash(prev+"|"+payload(e));
    await saveCfg({repAdj:[...list,e]});
    try{env.logAct("relatorio_correcao",{tipo:type,pedido:order.id,valor_original:e.original_value,correcao:e.correction,liquido_apos:e.net_after,motivo:e.motivo,data:e.ts,utilizador:e.user,empresa:e.empresa_nome||e.empresa_id})}catch{}
    return{ok:true,entry:e};
  }
  async function annul(adjId,motivo){
    const user=env.user();
    if(!user||!["admin","owner"].includes(user.role))return{ok:false,error:"Apenas Administradores/Proprietários."};
    if(String(motivo||"").trim().length<MIN_MOTIVO)return{ok:false,error:"Indique o motivo (mínimo "+MIN_MOTIVO+" caracteres)."};
    const cfg=await loadCfg();const list=Array.isArray(cfg.repAdj)?cfg.repAdj:[];
    const t=effective(list).find(a=>a.id===adjId);
    if(!t)return{ok:false,error:"Correção não encontrada ou já anulada."};
    const prev=list.length?list[list.length-1].h:"0";
    const e={id:"ra"+Date.now().toString(36)+Math.random().toString(36).slice(2,6),seq:list.length+1,type:"anulacao",order:t.order,rec_no:t.rec_no,
      original_value:t.original_value,net_before:t.net_after,correction:t.correction,net_after:t.net_before,motivo:String(motivo).trim(),ts:env.now(),
      user:user.name||"",username:user.username||"",role:user.role,empresa_id:env.emp().id||"",empresa_nome:env.emp().nome||"",ref:t.id,detail:"",prev};
    e.h=await hash(prev+"|"+payload(e));
    await saveCfg({repAdj:[...list,e]});
    try{env.logAct("relatorio_correcao_anulada",{ref:t.id,pedido:t.order,valor_original:t.correction,motivo:e.motivo,data:e.ts,utilizador:e.user,empresa:e.empresa_nome||e.empresa_id})}catch{}
    return{ok:true,entry:e};
  }
  async function verifyChain(list){
    const bad=[];let prev="0";
    for(let i=0;i<list.length;i++){const a=list[i];
      if(a.prev!==prev)bad.push("Correção #"+a.seq+": cadeia interrompida");
      else if(await hash(a.prev+"|"+payload(a))!==a.h)bad.push("Correção #"+a.seq+": conteúdo alterado");
      if(a.seq!==i+1)bad.push("Correção #"+a.seq+": sequência inválida");
      prev=a.h}
    return bad;
  }
  const inRange=(d,f,t)=>!(f&&d<f||t&&d>t);
  function summarize(orders,list,from,to){
    const eff=effective(list),byId=new Map(orders.map(o=>[String(o.id),o]));
    const paid=orders.filter(o=>o.status==="paid"&&o.items&&o.items.length&&inRange(env.dKey(env.orderDate(o)),from,to));
    const S={n:paid.length,gross:0,tax:0,base:0,corr:{devolucao:0,desconto:0,cancelamento:0},corrTax:0,days:{},ops:{},byRate:{}};
    const day=k=>S.days[k]||(S.days[k]={n:0,gross:0,corr:0});
    paid.forEach(o=>{const t=r2(o.total),rate=o.taxRate??env.taxRate(),tx=env.calcTax(t,rate);
      S.gross=r2(S.gross+t);S.tax=r2(S.tax+tx);
      const d=day(env.dKey(env.orderDate(o)));d.n++;d.gross=r2(d.gross+t);
      const op=o.operator||"—";(S.ops[op]=S.ops[op]||{n:0,v:0}).n++;S.ops[op].v=r2(S.ops[op].v+t);
      const br=S.byRate[rate]||(S.byRate[rate]={sales:0,tax:0,corr:0,corrTax:0});br.sales=r2(br.sales+t);br.tax=r2(br.tax+tx)});
    const adjs=eff.filter(a=>inRange(env.dKey(new Date(a.ts)),from,to));
    adjs.forEach(a=>{const o=byId.get(String(a.order));const rate=(o&&o.taxRate)??env.taxRate(),tx=env.calcTax(a.correction,rate);
      S.corr[a.type]=r2((S.corr[a.type]||0)+a.correction);S.corrTax=r2(S.corrTax+tx);
      const d=day(env.dKey(new Date(a.ts)));d.corr=r2(d.corr+a.correction);
      const br=S.byRate[rate]||(S.byRate[rate]={sales:0,tax:0,corr:0,corrTax:0});br.corr=r2(br.corr+a.correction);br.corrTax=r2(br.corrTax+tx)});
    S.corrTotal=r2(S.corr.devolucao+S.corr.desconto+S.corr.cancelamento);
    S.net=r2(S.gross-S.corrTotal);S.netTax=r2(S.tax-S.corrTax);S.netBase=r2(S.net-S.netTax);S.adjs=adjs;S.paid=paid;
    return S;
  }
  async function reconcile(orders,list,from,to,ctx){
    const checks=[];const add=(id,label,ok,detail)=>checks.push({id,label,ok:!!ok,detail:detail||""});
    const S=summarize(orders,list,from,to);
    const noRec=S.paid.filter(o=>!o.rec_no).length;
    const seen={},dup=[];S.paid.forEach(o=>{if(!o.rec_no)return;if(seen[o.rec_no])dup.push(o.rec_no);seen[o.rec_no]=1});
    add("recibos","Todas as vendas têm nº de recibo único",noRec===0&&dup.length===0,noRec?noRec+" sem recibo":dup.length?"Duplicados: "+dup.slice(0,5).join(", "):"");
    const badPay=S.paid.filter(o=>Array.isArray(o.payments)&&o.payments.length&&Math.abs(r2(o.payments.reduce((s,p)=>s+(+p.amount||0),0))-r2((+o.total||0)-(+o.from_balance||0)))>0.01);
    add("pagamentos","Pagamentos repartidos somam o total cobrado",badPay.length===0,badPay.length?badPay.length+" venda(s) divergentes: "+badPay.slice(0,5).map(o=>o.id).join(", "):"");
    const badTot=S.paid.filter(o=>o.subtotal!=null&&o.tax!=null&&Math.abs(r2(+o.subtotal+ +o.tax)-r2(o.total))>0.02);
    add("totais","Subtotal + imposto = total em cada venda",badTot.length===0,badTot.length?badTot.length+" venda(s): "+badTot.slice(0,5).map(o=>o.id).join(", "):"");
    const open=orders.filter(o=>o.items&&o.items.length&&o.status!=="paid"&&inRange(env.dKey(env.orderDate(o)),from,to)).length;
    add("abertas","Sem pedidos por fechar no período",open===0,open?open+" pedido(s) em aberto/cozinha":"");
    const ids=new Set(orders.map(o=>String(o.id)));
    const eff=effective(list);
    const orphan=eff.filter(a=>!ids.has(String(a.order)));
    const over=[...new Set(eff.map(a=>String(a.order)))].filter(id=>{const o=orders.find(x=>String(x.id)===id);return o&&sumFor(list,id)>r2(o.total)+0.001});
    add("correcoes","Correções ligadas a vendas existentes e dentro do valor",orphan.length===0&&over.length===0,orphan.length?orphan.length+" correção(ões) sem venda original":over.length?over.length+" venda(s) com correções acima do total":"");
    const chain=await verifyChain(list);
    add("cadeia_corr","Integridade do registo de correções",chain.length===0,chain.slice(0,3).join("; "));
    const del=(ctx.auditRows||[]).filter(r=>r.action==="venda_eliminada"&&inRange(env.dKey(new Date(r.ts)),from,to));
    add("eliminadas","Sem vendas eliminadas no período",del.length===0,del.length?del.length+" venda(s) eliminada(s) (registo original já não existe)":"");
    const av=ctx.auditVerify||{bad:[]};
    add("auditoria","Integridade da auditoria geral",av.bad.length===0,av.bad.slice(0,3).join("; "));
    add("sync","Sem dados pendentes de sincronização",(ctx.pending||0)===0,ctx.pending?ctx.pending+" alteração(ões) por sincronizar":"");
    const ok=checks.every(c=>c.ok);
    const dh=await hash(JSON.stringify([from,to,S.paid.map(o=>[o.id,r2(o.total),o.rec_no||""]).sort(),eff.filter(a=>inRange(env.dKey(new Date(a.ts)),from,to)).map(a=>[a.id,a.correction]).sort()]));
    return{checks,ok,dataHash:dh,S};
  }
  async function confirmRecon(from,to,rec){
    const user=env.user();
    if(!user||!["admin","owner"].includes(user.role))return{ok:false,error:"Apenas Administradores/Proprietários."};
    if(!rec.ok)return{ok:false,error:"Há verificações por resolver: o relatório não pode ser confirmado."};
    const cfg=await loadCfg();const l=Array.isArray(cfg.repRecon)?cfg.repRecon:[];
    const e={id:"rr"+Date.now().toString(36),from,to,dataHash:rec.dataHash,net:rec.S.net,netTax:rec.S.netTax,ts:env.now(),user:user.name||"",username:user.username||"",empresa_id:env.emp().id||"",empresa_nome:env.emp().nome||""};
    await saveCfg({repRecon:[...l,e]});
    try{env.logAct("relatorio_reconciliado",{de:from,ate:to,liquido:e.net,data:e.ts,utilizador:e.user,empresa:e.empresa_nome||e.empresa_id})}catch{}
    return{ok:true,entry:e};
  }
  async function status(from,to,rec){
    if(!rec.ok)return{official:false,label:"NÃO OFICIAL · dados não reconciliados"};
    const cfg=await loadCfg();const l=Array.isArray(cfg.repRecon)?cfg.repRecon:[];
    const m=[...l].reverse().find(x=>x.from===from&&x.to===to&&x.dataHash===rec.dataHash);
    return m?{official:true,label:"OFICIAL · reconciliado e confirmado",by:m}:{official:false,label:"NÃO OFICIAL · reconciliação por confirmar"};
  }
  return{TYPES,validate,addAdjustment,annul,summarize,reconcile,confirmRecon,status,verifyChain,effective,sumFor,loadCfg,r2};
}
/*RPA-CORE-END*/

/* ---------- Interface ---------- */
(function(){
  const $=id=>document.getElementById(id);
  const canUse=()=>typeof isAdmin==="function"&&isAdmin()&&licHas("repadv");
  const RPA=createRPA({
    dbGet:(s,k)=>dbGet(s,k),dbPut:(s,v)=>dbPut(s,v),
    dKey:e=>dKey(e),orderDate:e=>orderDate(e),taxRate:()=>taxRate(),calcTax:(v,r)=>calcTax(v,r),
    sha256:s=>sha256(s),logAct:(a,d)=>logAct(a,d),now:()=>new Date().toISOString(),
    user:()=>currentUser,emp:()=>EMP
  });
  window.RPA=RPA;
  const S={tab:"op",from:"",to:"",q:"",cache:null,msg:""};
  const today=()=>dKey(new Date());
  const monthStart=()=>{const d=new Date();d.setDate(1);return dKey(d)};
  const fmt=v=>fmtMZN(v);
  async function data(){
    const cfg=await RPA.loadCfg();
    const list=Array.isArray(cfg.repAdj)?cfg.repAdj:[];
    let orders;
    if(S.tab==="adj"||!S.from){orders=await dbGetAll("orders")}
    else{
      try{
        orders=await rpOrders(S.from,S.to);
        const have=new Set(orders.map(o=>String(o.id)));
        for(const a of list){
          if(!a||a.order==null||have.has(String(a.order)))continue;
          const k=dKey(new Date(a.ts));if(k<S.from||k>S.to)continue;
          let o=await dbGet("orders",a.order);
          if(o===undefined&&!isNaN(a.order))o=await dbGet("orders",Number(a.order));
          if(o){orders.push(o);have.add(String(a.order))}
        }
      }catch{orders=await dbGetAll("orders")}
    }
    let auditRows=[],av={bad:[]};
    try{auditRows=await dbGetAllC("audit_log")}catch{}
    try{av=await audVerify()}catch{}
    let pending=0;try{pending=Object.keys(outboxGet()).length}catch{}
    return{orders,list,auditRows,av,pending};
  }
  const kpi=(t,v,s)=>`<div class="kpi-card"><span class="kpi-title">${esc(t)}</span><span class="kpi-value sm">${esc(v)}</span><span class="kpi-sub">${esc(s||"")}</span></div>`;
  const badge=(ok,t)=>`<span class="status-pill ${ok?"status-success":"status-danger"}">${esc(t)}</span>`;
  const note=(t,warn)=>`<div style="padding:.6rem .8rem;border-radius:8px;border:1px solid ${warn?"var(--danger)":"var(--border-color)"};margin:.6rem 0;font-size:.85rem;${warn?"background:rgba(239,68,68,.12);color:var(--danger)":""}">${t}</div>`;
  function daysTable(s){
    const ks=Object.keys(s.days).sort();
    return`<div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Data</th><th>Vendas</th><th>Valor original</th><th>Correções</th><th>Líquido</th></tr></thead><tbody>${ks.map(k=>{const d=s.days[k];return`<tr><td>${esc(k)}</td><td>${d.n}</td><td>${fmt(d.gross)}</td><td>${fmt(d.corr)}</td><td><b>${fmt(RPA.r2(d.gross-d.corr))}</b></td></tr>`}).join("")||'<tr><td colspan="5">Sem dados.</td></tr>'}</tbody></table></div>`;
  }
  function adjTable(list,allList,canAnnul){
    const gone=new Set(allList.filter(a=>a.type==="anulacao").map(a=>a.ref));
    return`<div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Data</th><th>Tipo</th><th>Venda / Recibo</th><th>Valor original</th><th>Correção</th><th>Líquido após</th><th>Motivo</th><th>Utilizador</th><th>Empresa</th><th></th></tr></thead><tbody>${[...list].reverse().map(a=>`<tr${gone.has(a.id)?' style="opacity:.5;text-decoration:line-through"':""}><td>${esc(new Date(a.ts).toLocaleString(LANG==="en"?"en-GB":"pt-PT"))}</td><td>${esc(RPA.TYPES[a.type])}</td><td>${esc(a.order)} ${a.rec_no?"· "+esc(a.rec_no):""}</td><td>${fmt(a.original_value)}</td><td>${fmt(a.correction)}</td><td>${fmt(a.net_after)}</td><td>${esc(a.motivo)}${a.detail?"<br><small>"+esc(a.detail)+"</small>":""}</td><td>${esc(a.user)}</td><td>${esc(a.empresa_nome||a.empresa_id)}</td><td>${canAnnul&&a.type!=="anulacao"&&!gone.has(a.id)?`<button class="btn btn-secondary" onclick="RPAUI.annul('${esc(a.id)}')">Anular</button>`:""}</td></tr>`).join("")||'<tr><td colspan="10">Sem correções.</td></tr>'}</tbody></table></div>`;
  }
  async function draw(){
    const root=$("rpa-root");if(!root)return;
    if(!canUse()){root.innerHTML="<p>Sem permissão ou funcionalidade não incluída na licença.</p>";return}
    if(!S.from){S.from=monthStart();S.to=today()}
    const d=await data();S.cache=d;
    const sum=RPA.summarize(d.orders,d.list,S.from,S.to);
    const tabs=[["op","📈 Operacional"],["fisc","🏛️ Contabilístico / Fiscal"],["adj","✍️ Registar correção"],["hist","🗂️ Histórico de correções"]];
    let body="";
    if(S.tab==="op"){
      body=note("<b>Finalidade: gestão interna.</b> Mostra as vendas originais e as correções lado a lado. Não é documento fiscal.")+
      `<div class="kpi-grid">${kpi("Vendas concluídas",String(sum.n),"valor original: "+fmt(sum.gross))}${kpi("Devoluções",fmt(sum.corr.devolucao),"")}${kpi("Descontos autorizados",fmt(sum.corr.desconto),"")}${kpi("Cancelamentos",fmt(sum.corr.cancelamento),"")}${kpi("Líquido operacional",fmt(sum.net),"vendas − correções")}</div>`+daysTable(sum)+
      `<h3 style="margin:1rem 0 .4rem">Por operador (valor original)</h3><div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Operador</th><th>Vendas</th><th>Valor</th></tr></thead><tbody>${Object.entries(sum.ops).sort((a,b)=>b[1].v-a[1].v).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${v.n}</td><td>${fmt(v.v)}</td></tr>`).join("")||'<tr><td colspan="3">Sem dados.</td></tr>'}</tbody></table></div>`;
    }else if(S.tab==="fisc"){
      const rec=await RPA.reconcile(d.orders,d.list,S.from,S.to,{auditRows:d.auditRows,auditVerify:d.av,pending:d.pending});
      const st=await RPA.status(S.from,S.to,rec);
      S.rec=rec;S.st=st;
      body=(st.official?note("✅ <b>"+esc(st.label)+"</b> — confirmado por "+esc(st.by.user)+" em "+esc(new Date(st.by.ts).toLocaleString(LANG==="en"?"en-GB":"pt-PT"))+". Qualquer alteração posterior aos dados invalida esta confirmação. Não substitui a declaração submetida no portal fiscal."):note("⚠️ <b>"+esc(st.label)+"</b> — este relatório <b>não deve ser apresentado como oficial</b>.",true))+
      `<div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Verificação de reconciliação</th><th>Estado</th><th>Detalhe</th></tr></thead><tbody>${rec.checks.map(c=>`<tr><td>${esc(c.label)}</td><td>${badge(c.ok,c.ok?"OK":"Falha")}</td><td>${esc(c.detail)}</td></tr>`).join("")}</tbody></table></div>`+
      `<div class="kpi-grid" style="margin-top:1rem">${kpi("Vendas (c/ imposto)",fmt(sum.gross),"imposto: "+fmt(sum.tax))}${kpi("Correções (notas de crédito internas)",fmt(sum.corrTotal),"imposto: "+fmt(sum.corrTax))}${kpi("Base tributável líquida",fmt(sum.netBase),"")}${kpi("Imposto líquido",fmt(sum.netTax),"")}${kpi("Total líquido",fmt(sum.net),"")}</div>`+
      `<div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Taxa %</th><th>Vendas</th><th>Imposto</th><th>Correções</th><th>Imposto corrigido</th></tr></thead><tbody>${Object.entries(sum.byRate).map(([r,v])=>`<tr><td>${esc(r)}</td><td>${fmt(v.sales)}</td><td>${fmt(v.tax)}</td><td>${fmt(v.corr)}</td><td>${fmt(v.corrTax)}</td></tr>`).join("")||'<tr><td colspan="5">Sem dados.</td></tr>'}</tbody></table></div>`+
      `<p class="form-hint">As correções entram no período da data em que foram registadas (como uma nota de crédito); a venda original mantém-se no seu período.</p>`+
      `<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.6rem"><button class="btn btn-success" ${rec.ok&&!st.official?"":"disabled"} onclick="RPAUI.confirm()">✅ Confirmar reconciliação</button></div>`;
    }else if(S.tab==="adj"){
      const q=S.q.trim().toLowerCase();
      const cands=d.orders.filter(o=>o.status==="paid"&&o.items&&o.items.length&&(!q||String(o.id).toLowerCase().includes(q)||String(o.rec_no||"").toLowerCase().includes(q))).sort((a,b)=>env_od(b)-env_od(a)).slice(0,60);
      body=note("As correções são <b>novos registos</b>: a venda original, o stock, a caixa e os recibos <b>não são alterados</b>. Uma devolução aqui não repõe stock.")+
      `<div class="filter-bar"><div class="form-group"><label>Procurar venda (nº ou recibo)</label><input id="rpa-q" class="form-control" value="${esc(S.q)}" onchange="RPAUI.search(this.value)"></div>
      <div class="form-group"><label>Venda</label><select id="rpa-ord" class="form-control" onchange="RPAUI.pick()">${cands.map(o=>`<option value="${esc(o.id)}">${esc(o.id)}${o.rec_no?" · "+esc(o.rec_no):""} · ${esc(new Date(o.date_paid||o.date).toLocaleDateString(LANG==="en"?"en-GB":"pt-PT"))} · ${fmt(o.total)}</option>`).join("")}</select></div>
      <div class="form-group"><label>Tipo</label><select id="rpa-type" class="form-control" onchange="RPAUI.pick()"><option value="devolucao">Devolução</option><option value="desconto">Desconto autorizado</option><option value="cancelamento">Cancelamento (valor total restante)</option></select></div>
      <div class="form-group"><label>Valor da correção</label><input id="rpa-amt" type="number" min="0" step="0.01" class="form-control"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Motivo (obrigatório)</label><input id="rpa-mot" class="form-control" maxlength="200"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Detalhe (artigos devolvidos, quem autorizou…)</label><input id="rpa-det" class="form-control" maxlength="200"></div></div>
      <p class="form-hint" id="rpa-info"></p><button class="btn btn-primary" onclick="RPAUI.save()">Registar correção</button>`;
    }else{
      body=adjTable(d.list,d.list,true);
    }
    root.innerHTML=`<div class="panel-title">🧾 Gestão Avançada de Relatórios <span style="display:flex;gap:.4rem;flex-wrap:wrap"><button class="btn btn-secondary" onclick="RPAUI.csv()">⬇ CSV</button><button class="btn btn-primary" onclick="RPAUI.print()">🖨️ Imprimir</button></span></div>
    <div class="preset-row">${tabs.map(([k,l])=>`<button class="btn ${S.tab===k?"btn-primary":"btn-secondary"}" onclick="RPAUI.tab('${k}')">${l}</button>`).join("")}</div>
    <div class="filter-bar" style="margin-bottom:1rem"><div class="form-group"><label>De</label><input type="date" class="form-control" value="${S.from}" onchange="RPAUI.range(this.value,null)"></div><div class="form-group"><label>Até</label><input type="date" class="form-control" value="${S.to}" onchange="RPAUI.range(null,this.value)"></div></div>${body}`;
    if(S.tab==="adj")RPAUI.pick();
  }
  const env_od=o=>new Date(o.date_paid||o.date);
  window.RPAUI={
    tab:t=>{S.tab=t;draw()},range:(f,t)=>{if(f)S.from=f;if(t)S.to=t;draw()},search:v=>{S.q=v;draw()},
    pick:async()=>{const o=$("rpa-ord"),i=$("rpa-info");if(!o||!i||!o.value)return;const od=await dbGet("orders",o.value);const cfg=await RPA.loadCfg();const rem=RPA.r2((+od.total||0)-RPA.sumFor(cfg.repAdj||[],od.id));i.textContent="Valor original: "+fmt(od.total)+" · Saldo corrigível: "+fmt(rem);const ty=$("rpa-type").value,a=$("rpa-amt");a.disabled=ty==="cancelamento";if(ty==="cancelamento")a.value=rem},
    save:async()=>{
      if(!canUse())return;
      const r=await RPA.addAdjustment({orderId:$("rpa-ord").value,type:$("rpa-type").value,amount:parseFloat($("rpa-amt").value),motivo:$("rpa-mot").value,detail:$("rpa-det").value});
      if(!r.ok)return showToast(r.error,"error");
      showToast("Correção registada. Venda original, stock e caixa não foram alterados.","success");S.tab="hist";draw()},
    annul:async id=>{const m=prompt("Motivo da anulação desta correção:");if(m===null)return;const r=await RPA.annul(id,m);if(!r.ok)return showToast(r.error,"error");showToast("Correção anulada (o registo mantém-se no histórico).","success");draw()},
    confirm:async()=>{if(!S.rec)return;if(!confirm("Confirmar a reconciliação deste período? Fica registada em auditoria."))return;const r=await RPA.confirmRecon(S.from,S.to,S.rec);if(!r.ok)return showToast(r.error,"error");showToast("Reconciliação confirmada.","success");draw()},
    csv:async()=>{const d=S.cache||await data();const rows=[["Data","Tipo","Venda","Recibo","Valor original","Correção","Líquido após","Motivo","Utilizador","Empresa"].map(x=>T(x)),...d.list.map(a=>[a.ts,T(RPA.TYPES[a.type]),a.order,a.rec_no,a.original_value,a.correction,a.net_after,a.motivo,a.user,a.empresa_nome||a.empresa_id])];
      const csv=rows.map(r=>r.map(c=>'"'+String(c??"").replace(/"/g,'""')+'"').join(";")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));a.download="correcoes_"+S.from+"_"+S.to+".csv";a.click()},
    print:async()=>{const d=S.cache||await data();const s=RPA.summarize(d.orders,d.list,S.from,S.to);let mark="";
      if(S.tab==="fisc"&&S.st){mark=`<div style="border:2px solid ${S.st.official?"#16a34a":"#dc2626"};padding:6px;margin:6px 0;font-weight:700;text-align:center">${esc(S.st.label)}</div>`+(S.st.official?"":'<div style="text-align:center;font-size:42px;opacity:.15;transform:rotate(-20deg);font-weight:900">NÃO OFICIAL</div>')}
      printHTML(`<div style="font-family:sans-serif;font-size:12px"><h2>${esc(EMP.nome||"")} — ${S.tab==="fisc"?"Relatório contabilístico/fiscal":"Relatório operacional"}</h2><p>${esc(S.from)} a ${esc(S.to)}</p>${mark}<p>Vendas: ${s.n} · Original: ${fmt(s.gross)} · Correções: ${fmt(s.corrTotal)} · Líquido: ${fmt(s.net)} · Imposto líquido: ${fmt(s.netTax)}</p>${adjTable(s.adjs,d.list,false)}<p style="font-size:10px">Documento de apoio à gestão. A venda original, o stock e a caixa não são alterados por correções.</p></div>`)}
  };
  const _sw=switchTab;
  switchTab=function(e){if(e==="repadv"&&!canUse())return showToast("Funcionalidade não incluída na licença ou sem permissão.","error");_sw.apply(this,arguments);if(e==="repadv")draw()};
})();


