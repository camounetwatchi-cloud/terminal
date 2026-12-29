// Le secret du lien est apres le # : il n'est jamais envoye a un serveur. Le mot de passe n'est ni envoye ni enregistre.
const $=i=>document.getElementById(i),te=new TextEncoder,td=new TextDecoder,S=crypto.subtle,wait=t=>new Promise(r=>setTimeout(r,t));
const b64=b=>{let s='';for(const x of new Uint8Array(b))s+=String.fromCharCode(x);return btoa(s)},un=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const hex=b=>[...new Uint8Array(b)].map(v=>v.toString(16).padStart(2,'0')).join(''),cat=(a,b)=>{const r=new Uint8Array(a.length+b.length);r.set(a);r.set(b,a.length);return r},rnd=n=>crypto.getRandomValues(new Uint8Array(n));
const h=async(k,info,salt=new Uint8Array)=>new Uint8Array(await S.deriveBits({name:'HKDF',hash:'SHA-256',salt,info:te.encode(info)},await S.importKey('raw',k,'HKDF',false,['deriveBits']),256));
const aes=k=>S.importKey('raw',k,'AES-GCM',false,['encrypt','decrypt']);
const mac=async(k,...m)=>b64(await S.sign('HMAC',await S.importKey('raw',k,{name:'HMAC',hash:'SHA-256'},false,['sign']),m.reduce(cat)));
const sealB=async(k,o)=>{const iv=rnd(12);return cat(iv,new Uint8Array(await S.encrypt({name:'AES-GCM',iv},k,te.encode(JSON.stringify(o)))))},seal=async(k,o)=>b64(await sealB(k,o));
const unseal=async(k,s)=>{const b=un(s);return JSON.parse(td.decode(await S.decrypt({name:'AES-GCM',iv:b.slice(0,12)},k,b.slice(12))))};
const ctr=n=>{const b=new Uint8Array(12);new DataView(b.buffer).setUint32(8,n);return b};

let L,A,K,favs=[],items=[],ws,run=0,state='',fails=0,editing=false,pending=[],hiddenAt=0;
let link=location.hash.slice(1)||localStorage.lien||'';if(/^[\w-]{43}$/.test(link))localStorage.lien=link;else link='';

const term=new Terminal({fontSize:12,scrollback:5000,cursorBlink:true,theme:{background:'#0b0f17',brightBlack:'#94a3b8',black:'#475569'}}),fit=new FitAddon.FitAddon();term.loadAddon(fit);term.open($('t'));
const status=(s,m)=>{state=s;$('dot').className=s;$('st').textContent=m};
const tx=o=>{if(ws&&ws.ready){ws.tx(o);return true}return false};
const resize=()=>{if(K){fit.fit();tx({t:'size',cols:term.cols,rows:term.rows})}};new ResizeObserver(resize).observe($('t'));
let replay=false,quiet;term.onData(d=>{if(!(replay&&/^\x1b[\[\]P].*[Rcnyt\\\x07]$/s.test(d)))tx({t:'i',d})});
// clavier de l'iPhone : la page se reduit a la partie visible
const vv=window.visualViewport,view=()=>{$('app').style.height=vv.height+'px';$('app').style.top=vv.offsetTop+'px';document.documentElement.classList.toggle('kb',innerHeight-vv.height>120)};if(vv){vv.onresize=vv.onscroll=view;view()}
let ty=null;$('t').addEventListener('touchstart',e=>{ty=e.touches[0].clientY},{passive:true});
$('t').addEventListener('touchmove',e=>{e.preventDefault();const y=e.touches[0].clientY,l=Math.trunc((ty-y)/15);if(l){term.scrollLines(l);ty-=l*15}},{passive:false});

// ---- Memoire du telephone, chiffree avec le mot de passe (elle sert aussi a le verifier quand le PC est eteint)
let saving=Promise.resolve();const save=()=>{const k=K&&K.store,o={favs,items};return saving=saving.then(async()=>{if(k)localStorage.coffre=await seal(k,o)}).catch(()=>{})};

async function unlock(mdp){
  L=un(link+'=');A={up:'tt/'+hex(await h(L,'topic-pc')).slice(0,40),down:'tt/'+hex(await h(L,'topic-tel')).slice(0,40)+'/',file:'tt/'+hex(await h(L,'topic-file')).slice(0,40)+'/',auth:await h(L,'auth-lien')};
  const p=await S.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:await h(L,'sel'),iterations:600000},await S.importKey('raw',te.encode(mdp.normalize('NFC')),'PBKDF2',false,['deriveBits']),256);
  const m=await h(cat(L,new Uint8Array(p)),'maitre'),k={m,pass:await h(m,'auth-mdp'),queue:await aes(await h(m,'file')),store:await aes(await h(m,'coffre'))};
  let known=null;if(localStorage.coffre)try{known=await unseal(k.store,localStorage.coffre)}catch{}
  return{k,known}}
function lock(m){run++;K=null;if(ws)ws.close();ws=null;pending=[];favs=[];items=[];term.reset();document.body.className='';$('p').value='';$('e').textContent=m||'';$('go').disabled=false;$('go').textContent='Ouvrir'}
function enter(){document.body.className='open';$('p').blur();draw();drawQ();resize()}
$('lock').onsubmit=async e=>{e.preventDefault();const v=$('p').value;if(!v||$('go').disabled)return;
  if(!link)return $('e').textContent='Lien incomplet : ouvre le lien du QR code.';
  $('go').disabled=true;$('go').textContent='Vérification…';$('e').textContent='';const me=++run;
  try{const{k,known}=await unlock(v);if(me!==run)return;$('p').value='';K=k;
    if(known){favs=known.favs;items=known.items}K.known=!!known;loop(me)}
  catch(x){lock('Erreur : '+x.message)}};

// ---- Connexion : les deux relais sont essayes ensemble, le premier par lequel le PC repond est garde
// rend 'ok' (a ete connecte), 'pc' (relais joint mais PC muet), 'net' (aucun relais) ou un code de refus
const dial=me=>new Promise(res=>{let win=null,net=false,fin=false,left=RELAIS.length;const cs=[];
  const end=r=>{if(fin)return;fin=true;clearTimeout(t);clearInterval(beat);for(const c of cs){if(c.ready)c.tx({t:'bye'});c.ready=false;const k=c.r;setTimeout(()=>k.end(),300)}res(r)};
  let t=setTimeout(()=>end(net?'pc':'net'),9000),beat;
  RELAIS.forEach(u=>{const c={ni:0,no:0},sid=hex(rnd(8)),nc=rnd(32),D=te.encode('D');let inq=Promise.resolve(),outq=Promise.resolve(),salt,kin,kout,seen;cs.push(c);
    const pub=(k,b)=>c.r.pub(A.up,cat(te.encode(k),b)),J=(k,o)=>pub(k,te.encode(JSON.stringify(o)));
    c.tx=o=>{const n=c.no++;outq=outq.then(async()=>{const x=new Uint8Array(await S.encrypt({name:'AES-GCM',iv:ctr(n)},kout,te.encode(JSON.stringify(o))));pub('D',cat(cat(Uint8Array.from(sid.match(/../g),v=>parseInt(v,16)),ctr(n).slice(8)),x))}).catch(()=>{})};
    c.close=()=>end(win?'ok':'pc');
    c.r=relais(WebSocket,u,[A.down+sid],{
      ready:async()=>{if(!net){net=true;clearTimeout(t);t=setTimeout(()=>end('pc'),6000)}J('H',{s:sid,n:b64(nc),a:await mac(A.auth,te.encode('bonjour'+sid),nc)})},
      close:()=>{if(win===c)end('ok');else if(!--left&&!win)end(net?'pc':'net')},
      data:b=>{inq=inq.then(async()=>{if(me!==run)return end('ok');if(fin||(win&&win!==c))return;
        if(b[0]!==D[0]){if(c.ready)return;const m=JSON.parse(td.decode(b));
          if(m.n&&!salt){const s=cat(un(m.n),nc);if(await mac(A.auth,te.encode('defi'),s)!==m.m||(win&&win!==c))return;
            win=c;salt=s;kout=await aes(await h(K.m,'vers-pc',s));kin=await aes(await h(K.m,'vers-tel',s));return J('A',{s:sid,a:await mac(A.auth,s),p:await mac(K.pass,s)})}
          if(m.e&&salt&&await mac(A.auth,te.encode('refus'+m.e),salt)===m.m)end(m.e);return}
        const n=new DataView(b.buffer,b.byteOffset).getUint32(1);if(n<c.ni)return;let m;
        try{m=JSON.parse(td.decode(await S.decrypt({name:'AES-GCM',iv:ctr(n)},kin,b.slice(5))))}catch{return}
        if(n!==c.ni)return end('ok');c.ni++;seen=Date.now();if(me!==run)return end('ok');
        if(m.t==='hello'){clearTimeout(t);ws=c;c.ready=true;fails=0;favs=m.favs;K.known=true;term.reset();replay=true;clearTimeout(quiet);enter();status('on','Connecté à '+m.pc);
          beat=setInterval(()=>{if(Date.now()-seen>16000)end('ok');else c.tx({t:'ping'})},5000);
          forget(m.done);if(items.length)tx({t:'q',items});const p=pending;pending=[];p.forEach(x=>tx({t:'i',d:x+'\r'}));save();quiet=setTimeout(()=>replay=false,600)}
        else if(m.t==='o'){if(replay){clearTimeout(quiet);term.write(m.d,()=>{clearTimeout(quiet);quiet=setTimeout(()=>replay=false,150)})}else term.write(m.d)}
        else if(m.t==='done')forget(m.ids);else if(m.t==='reset')term.reset();else if(m.t==='favs'){favs=m.favs;draw();save()}
      }).catch(()=>{})}})})});
async function loop(me){fails=0;if(K.known){enter();status('','Connexion…')}
  while(me===run){const r=await dial(me);if(me!==run)return;
    if(r===4001)return lock('Mot de passe incorrect.');
    if(r===4029)return lock('Trop d’erreurs : réessaie dans 15 minutes.');
    if(r==='ok'){status('','Reconnexion…');await wait(300);continue}
    if(!K.known)return lock(r==='net'?'Pas de connexion internet.':localStorage.coffre?'Mot de passe incorrect, ou PC éteint.':'PC éteint. La toute première ouverture doit se faire PC allumé.');
    fails++;status('off',r==='net'?'Pas d’internet':'PC éteint : tes commandes attendront');const p=pending;pending=[];p.forEach(add);repost();
    await wait(Math.min(3000+fails*1000,15000))}}
document.addEventListener('visibilitychange',()=>{if(document.hidden){hiddenAt=Date.now();return}
  if(!K)return;if(Date.now()-hiddenAt>120000)return lock();
  if(ws&&ws.ready&&Date.now()-hiddenAt<3000)return;status('','Connexion…');const o=ws;ws=null;loop(++run);if(o)o.close()});

// ---- File d'attente quand le PC est eteint
// depose sur les deux relais ; rend les numeros des relais qui ont accuse reception
const post=async o=>{const topic=A.file+o.id,b=await sealB(K.queue,o);return(await Promise.all(RELAIS.map((u,n)=>new Promise(res=>{let r;const t=setTimeout(()=>r.end(),9000);
  r=relais(WebSocket,u,[A.down+hex(rnd(8))],{data(){},close(){clearTimeout(t);res(-1)},ready:async()=>{if(await r.keep(topic,b))res(n);r.end()}})})))).filter(n=>n>=0)};
async function add(c){if(te.encode(JSON.stringify(c)).length>2700)return alertSt('Commande trop longue');const i={id:hex(rnd(16)),ts:Date.now(),c,sent:[]};items.push(i);drawQ();await save();repost()}
const alertSt=m=>{$('st').textContent=m};let posting=null;
// un relais qui n'a pas accuse reception est reessaye ; le PC n'execute chaque commande qu'une fois
const repost=()=>posting||(posting=(async()=>{const k=K;for(let i;K===k&&(i=items.find(i=>i.sent.length<RELAIS.length&&!(Date.now()-i.last<20000)));){i.last=Date.now();
  const s=await post({id:i.id,ts:i.ts,c:i.c});if(K!==k)return;i.sent=[...new Set([...i.sent,...s])];drawQ();await save()}})().catch(()=>{}).finally(()=>posting=null));
// l'annulation remplace la commande sur chaque relais qui l'a recue ; sinon elle reste affichee
async function cancel(i){const o={id:i.id,x:1,ts:Date.now()};if(!tx({t:'q',items:[o]})){alertSt('Annulation…');if(posting)await posting;if(!K)return;
    const s=await post(o);if(!K)return;if(i.sent.some(n=>!s.includes(n)))return alertSt('Annulation impossible, réessaie');alertSt('Commande annulée')}
  items=items.filter(x=>x!==i);drawQ();save()}
function forget(ids){const d=new Set(ids),n=items.length;items=items.filter(i=>!d.has(i.id)&&Date.now()-i.ts<7*864e5);if(items.length!==n){drawQ();save()}}
function drawQ(){const q=$('q');q.textContent='';items.forEach(i=>{const d=document.createElement('div'),s=document.createElement('span'),b=document.createElement('button');
  s.textContent=(i.sent.length?'⏳ ':'… ')+i.c;b.textContent='✕';b.setAttribute('aria-label','Annuler');b.onclick=()=>cancel(i);d.append(s,b);q.append(d)})}

// ---- Boutons
const go=c=>{if(!tx({t:'i',d:c+'\r'})){if(state==='off')add(c);else{pending.push(c);alertSt('Connexion… commande gardée')}}term.scrollToBottom()};
document.addEventListener('mousedown',e=>{if(e.target.tagName==='BUTTON')e.preventDefault()});
function draw(){const b=$('favs');b.textContent='';b.classList.toggle('edit',editing);$('edit').textContent=editing?'Terminé':'Modifier';
  favs.forEach((f,i)=>{const x=document.createElement('button');x.textContent=(editing?'✕ ':'')+f.n;x.onclick=()=>{if(!editing)go(f.c);else if(!tx({t:'favs',favs:favs.filter((_,j)=>j!==i)}))alertSt('PC éteint : boutons non modifiables')};b.append(x)})}
$('edit').onclick=()=>{editing=!editing;draw()};$('new').onclick=()=>tx({t:'new'});
$('save').onclick=()=>{const c=$('c').value.trim();if(!c)return;if(tx({t:'favs',favs:[...favs,{n:c.slice(0,24),c}]}))$('c').value='';else alertSt('PC éteint : boutons non modifiables')};
$('f').onsubmit=e=>{e.preventDefault();const c=$('c').value;if(!c&&state!=='on')return;go(c);$('c').value=''};
[['Stop','\x03'],['Entrée','\r'],['↑','\x1b[A'],['↓','\x1b[B'],['←','\x1b[D'],['→','\x1b[C'],['Tab','\t'],['Maj+Tab','\x1b[Z'],['Échap','\x1b']].forEach(([n,d])=>{const x=document.createElement('button');x.textContent=n;x.onclick=()=>tx({t:'i',d});$('keys').append(x)});
if(!link)$('e').textContent='Lien incomplet : ouvre le lien du QR code.';
