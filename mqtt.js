// Client MQTT minimal, le meme pour la page et pour le PC. Les relais ne voient passer que du chiffre.
(function(g){
const te=new TextEncoder,str=x=>{const b=te.encode(x),r=new Uint8Array(b.length+2);r[0]=b.length>>8;r[1]=b.length&255;r.set(b,2);return r};
const cat=(...a)=>{const r=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){r.set(x,i);i+=x.length}return r};
const pk=(t,b)=>{const l=[];let n=b.length;do{let d=n%128;n=Math.floor(n/128);if(n)d|=128;l.push(d)}while(n);return cat([t,...l],b)};
g.relais=(WS,url,topics,{ready,data,close})=>{
  const w=new WS(url,'mqtt');w.binaryType='arraybuffer';const acks=new Map();let pid=1,buf=new Uint8Array,seen=Date.now(),fin=false,up=false;
  const end=()=>{if(fin)return;fin=true;clearInterval(t);try{w.close()}catch{}for(const f of acks.values())f(false);acks.clear();close(up)};
  const t=setInterval(()=>{if(Date.now()-seen>(up?50000:10000))return end();if(up&&w.readyState===1&&Date.now()-ping>20000){ping=Date.now();w.send(new Uint8Array([0xC0,0]))}},1000);let ping=Date.now();
  w.onopen=()=>w.send(pk(0x10,cat(str('MQTT'),[4,2,0,60],str('t'+Array.from(crypto.getRandomValues(new Uint8Array(10)),v=>v.toString(16).padStart(2,'0')).join('')))));
  w.onerror=w.onclose=end;
  w.onmessage=e=>{seen=Date.now();buf=cat(buf,new Uint8Array(e.data));
    for(;;){let n=0,m=1,i=1;for(;;){if(i>=buf.length)return;const d=buf[i++];n+=(d&127)*m;m*=128;if(!(d&128))break;if(i>4)return end()}
      if(n>1<<20)return end();if(buf.length<i+n)return;
      const k=buf[0]>>4,b=buf.slice(i,i+n);buf=buf.slice(i+n);
      if(k===2){if(b[1])return end();w.send(pk(0x82,cat([0,1],...topics.map(t=>cat(str(t),[0])))))}
      else if(k===9){if(b.slice(2).includes(128))return end();up=true;ready()}
      else if(k===4){const i=b[0]*256+b[1],f=acks.get(i);acks.delete(i);if(f)f(true)}
      else if(k===3){const l=b[0]*256+b[1];data(b.slice(2+l),new TextDecoder().decode(b.slice(2,2+l)))}}};
  return{pub:(to,b)=>{if(w.readyState===1)w.send(pk(0x30,cat(str(to),b)))},
    // garde par le relais jusqu'a ce qu'on l'efface (contenu vide) ; rend vrai quand le relais a accuse reception
    keep:(to,b)=>new Promise(r=>{if(w.readyState!==1||fin)return r(false);pid=pid%65000+1;acks.set(pid,r);w.send(pk(0x33,cat(str(to),[pid>>8,pid&255],b)))}),end}};
g.RELAIS=['wss://broker.hivemq.com:8884/mqtt','wss://broker.emqx.io:8084/mqtt'];
})(typeof module==='object'?module.exports:window);
