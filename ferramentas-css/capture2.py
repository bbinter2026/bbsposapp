import sys, json, os, hashlib, time
from playwright.sync_api import sync_playwright
site_dir, out = sys.argv[1], sys.argv[2]
import threading, http.server, functools, socketserver
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
socketserver.TCPServer.allow_reuse_address=True
_srv=socketserver.ThreadingTCPServer(("127.0.0.1",0),functools.partial(Q,directory=site_dir))
site_port=_srv.server_address[1]
threading.Thread(target=_srv.serve_forever,daemon=True).start()
THEMES = sys.argv[3].split(",") if len(sys.argv)>3 else ["amber","white","neon"]
VPS = {"desk":(1366,768),"mob":(390,844)}
TABS = ["floor","kitchen","menu-mgr","analytics","history","customers","purchases","costing","apporders","payroll","apartments","alerts","audit","repadv","settings"]
PROPS = ["display","position","top","left","right","bottom","width","height","min-width","max-width","margin-top","margin-right","margin-bottom","margin-left","padding-top","padding-right","padding-bottom","padding-left","color","background-color","background-image","border-top-width","border-top-color","border-top-style","border-radius","font-size","font-weight","font-family","line-height","text-align","text-transform","letter-spacing","flex-direction","flex-wrap","flex-grow","flex-shrink","justify-content","align-items","gap","grid-template-columns","opacity","transform","box-shadow","z-index","overflow-x","overflow-y","white-space","visibility","cursor","filter","backdrop-filter"]
JS = """(props)=>{const out={};const roots=[document.querySelector('.app-header'),document.querySelector('.view-panel.active'),document.getElementById('m-nav'),document.querySelector('.order-sidebar'),document.querySelector('.modal-overlay.active')].filter(Boolean);
for(const r of roots){const all=[r,...r.querySelectorAll('*')];for(const el of all){const cs=getComputedStyle(el);if(cs.display==='none'&&el!==r)continue;
 let p=[],n=el;while(n&&n!==document.body){let i=0,s=n;while((s=s.previousElementSibling))i++;p.push(n.tagName[0]+i+(n.id?'#'+n.id:''));n=n.parentElement}
 const rc=el.getBoundingClientRect();out[p.reverse().join('>')]=props.map(k=>cs.getPropertyValue(k)).join('|')+'|'+[Math.round(rc.x),Math.round(rc.y),Math.round(rc.width),Math.round(rc.height)].join(',');}}return out}"""
MODALS=[("m-caixa","openCashRegisterModal()"),("m-product","openProductModal()"),("m-custnew","openCustNew()"),("m-cats","openCatsModal()"),("m-theme","openThemeModal()"),("m-user","openUserModal()"),("m-pricecalc","openPriceCalc()")]
SEED_JS = """async()=>{const out=[];const T=(a,b)=>new Promise(r=>setTimeout(r,b));
 const now=Date.now(), d=n=>new Date(now+n*864e5).toISOString().slice(0,10);
 try{await dbPut('apt_types',{id:'aty_1',name:'T1',price:2500,capacity:2,desc:'Quarto + sala'});await dbPut('apt_types',{id:'aty_2',name:'Suite',price:4200,capacity:3,desc:''});
 await dbPut('apt_units',{id:'apu_1',name:'101',typeId:'aty_1',price:null,status:'ativo',notes:''});await dbPut('apt_units',{id:'apu_2',name:'102',typeId:'aty_1',price:null,status:'ativo',notes:''});await dbPut('apt_units',{id:'apu_3',name:'201',typeId:'aty_2',price:null,status:'ativo',notes:''});
 const bk=(id,u,g,i,o,st,paid)=>({id,unitId:u,guest:g,phone:'840000000',guests:2,checkIn:d(i),checkOut:d(o),nights:o-i,price:2500,subtotal:2500*(o-i),extras:[],extrasTotal:0,discType:'v',discVal:0,discount:0,total:2500*(o-i),taxRate:16,taxName:'IVA',tax:0,paid:paid,status:st,notes:''});
 await dbPut('apt_bookings',bk('bk_1','apu_1','Hóspede A',-1,3,'in',2500));await dbPut('apt_bookings',bk('bk_2','apu_2','Hóspede B',2,5,'reserved',0));await dbPut('apt_bookings',bk('bk_3','apu_3','Hóspede C',-6,-3,'out',12600));
 out.push('apt ok')}catch(e){out.push('apt ERR '+e.message)}
 return out.join(';')}"""
def seed(pg):
    res=[]
    res.append(pg.evaluate("async()=>{const n=await addExampleMenu();await loadAppResources();return 'menu '+n}"))
    pg.wait_for_timeout(600)
    def table(i,items,send=False):
        pg.evaluate("()=>{if(typeof toggleFloorOrMenuMode==='function'){}}")
        pg.evaluate("n=>selectTable('T'+n)",i+1); pg.wait_for_timeout(400)
        if not pg.locator(".menu-card").first.is_visible():
            pg.evaluate("()=>{try{toggleFloorOrMenuMode()}catch(e){}}"); pg.wait_for_timeout(400)
        for k in items: pg.click(f".menu-card >> nth={k}"); pg.wait_for_timeout(120)
        if send: pg.evaluate("sendToKitchen()"); pg.wait_for_timeout(400)
    table(0,[0,3],True)
    table(1,[1,2,5],True)
    pg.evaluate("openPaymentModal()"); pg.wait_for_timeout(500)
    res.append("pay "+str(pg.evaluate("async()=>{try{await confirmPaymentAndPrint();return 'ok'}catch(e){return 'ERR '+e.message}}")))
    pg.wait_for_timeout(900)
    pg.evaluate("()=>document.querySelectorAll('.modal-overlay').forEach(m=>m.classList.remove('active'))")
    # cliente via UI
    pg.evaluate("openCustNew()"); pg.wait_for_timeout(300)
    pg.fill("#cn-name","Cliente Exemplo"); pg.fill("#cn-phone","840000001"); pg.fill("#cn-nuit","123456789")
    pg.evaluate("saveCustNew()"); pg.wait_for_timeout(500)
    pg.evaluate("()=>document.querySelectorAll('.modal-overlay').forEach(m=>m.classList.remove('active'))")
    table(2,[4,6,8],False)
    res.append(pg.evaluate(SEED_JS))
    res.append(pg.evaluate("async()=>{const o=await dbGetAll('orders');const c=await dbGetAll('customers');return 'orders '+o.map(x=>x.status).join(',')+' | clientes '+c.length}"))
    return res
def run():
    os.makedirs(out+"/img",exist_ok=True)
    meta={"errors":[]}
    VSEL=os.environ.get("VPS","desk,mob").split(",")
    with sync_playwright() as p:
        b=p.chromium.launch()
        for vn in VSEL:
            w,h=VPS[vn]
            ctx=b.new_context(viewport={'width':w,'height':h},reduced_motion="reduce")
            ctx.route("**/*",lambda r: r.continue_() if r.request.url.startswith(f"http://127.0.0.1:{site_port}") else r.abort())
            pg=ctx.new_page()
            pg.on("pageerror",lambda e:meta["errors"].append(str(e)[:150]))
            pg.add_init_script("try{localStorage.setItem('bbs_lite','0')}catch(e){};window.print=()=>{};window.confirm=()=>true;window.alert=()=>{}")
            pg.goto(f"http://127.0.0.1:{site_port}/index.html",wait_until="load"); pg.wait_for_timeout(2500)
            pg.add_style_tag(content="*{animation:none!important;transition:none!important}.clock-display,.app-ver,.app-ver-l,.net-pill,.toast-container{visibility:hidden!important}")
            meta["enter_"+vn]=pg.evaluate("""async()=>{try{if(!db)await initDB();await enterApp({name:'Admin Teste',username:'admin',role:'owner'});return 'ok'}catch(e){return 'ERR '+e.message}}""")
            pg.wait_for_timeout(1200)
            meta["seed_"+vn]=seed(pg)
            for th in THEMES:
                pg.evaluate("t=>{document.documentElement.dataset.theme=t}",th)
                for tab in TABS:
                    pg.evaluate("t=>{try{switchTab(t)}catch(e){}}",tab); pg.wait_for_timeout(700)
                    key=f"{vn}_{th}_{tab}"
                    pg.mouse.move(0,0); pg.wait_for_timeout(80); json.dump(pg.evaluate(JS,PROPS),open(f"{out}/{key}.json","w")); pg.screenshot(path=f"{out}/img/{key}.png")
                pg.evaluate("t=>{try{switchTab(t)}catch(e){}}","floor"); pg.wait_for_timeout(500)
                for mk,call in MODALS:
                    pg.evaluate("c=>{try{eval(c)}catch(e){}}",call); pg.wait_for_timeout(450)
                    key=f"{vn}_{th}_{mk}"
                    pg.mouse.move(0,0); pg.wait_for_timeout(80); json.dump(pg.evaluate(JS,PROPS),open(f"{out}/{key}.json","w")); pg.screenshot(path=f"{out}/img/{key}.png")
                    pg.evaluate("()=>document.querySelectorAll('.modal-overlay').forEach(m=>m.classList.remove('active'))")
            ctx.close()
        b.close()
    json.dump(meta,open(out+"/meta.json","w"),indent=0)
    print({k:v for k,v in meta.items() if k.startswith(("enter","seed"))},"| erros:",len(meta["errors"]),sorted(set(meta["errors"]))[:3])
t=time.time(); run(); print("tempo",round(time.time()-t))
