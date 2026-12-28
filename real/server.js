// A lab edge on loopback. Each player has an independent paced link.
// Only the two responses inside CES compete for the same byte budget.
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {performance}=require('node:perf_hooks');
const FlvReader=require('./flv');
const cfg={frame:40,frames:250,preload:480,change:3600,request:4100,
  before:12,weak:2.6,control:12,delay:70,resume:160,gop:1000};

function readTrack(name) {
  const frames=[];
  let config;
  const parser=new FlvReader(tag=>{
    if(tag.config) config=tag.raw;
    else frames.push(tag);
  });
  parser.push(fs.readFileSync(path.join(__dirname,'media',name+'.flv')));
  parser.finish();
  if(!config || frames.length!==cfg.frames ||
      frames.some((f,i)=>f.pts!==cfg.frame*i||f.key!==(f.pts%cfg.gop===0)))
    throw Error('Expected aligned 25 fps video with 1 s closed GOPs: '+name);
  return {frames,config,init:Buffer.concat([parser.header,config])};
}
const high=readTrack('high'), low=readTrack('low');

// Every payload, including the AVC sequence header, passes through the pacer.
class Feed {
  constructor(res,track,index=0) {
    this.res=res;
    this.track=track;
    this.index=index;
    this.bytes=track.init;
    this.ended=false;
    res.writeHead(200,{'Content-Type':'video/x-flv','Cache-Control':'no-store'});
    res.flushHeaders();
    res.socket.setNoDelay(true);
  }
  take(limit,live) {
    const parts=[];
    let used=0;
    if(this.ended||this.res.destroyed||this.res.writableNeedDrain) return 0;
    while(used<limit) {
      if(!this.bytes.length) {
        const f=this.track.frames[this.index];
        if(!f){this.end(); break;}
        if(f.pts>=live) break;
        if(this.splice && f.key) {
          // A second AVC sequence header is legal inside this same FLV response.
          this.track=low;
          this.splice=false;
          const header=Buffer.from(low.config);
          header.writeUIntBE(f.pts,4,3);
          this.bytes=header;
        } else {
          this.bytes=f.raw;
          this.index++;
        }
      }
      const n=Math.min(limit-used,this.bytes.length);
      parts.push(this.bytes.subarray(0,n));
      this.bytes=this.bytes.subarray(n);
      used+=n;
    }
    if(used) {
      const block=Buffer.concat(parts);
      setTimeout(()=>{if(!this.res.destroyed) this.res.write(block);},cfg.delay);
    }
    if(this.finishPending) this.flushEnd();
    return used;
  }
  end() {
    this.ended=true;
    this.finishPending=true;
  }
  flushEnd() {
    this.finishPending=false;
    setTimeout(()=>{if(!this.res.destroyed) this.res.end();},cfg.delay);
  }
}

class Link {
  constructor(res,mode,profile) {
    this.mode=mode;
    this.profile=profile;
    this.old=new Feed(res,high);
    this.start=null;
    this.last=performance.now();
    this.fraction=0;
    this.timer=setInterval(()=>this.tick(),8);
  }
  tick() {
    const now=performance.now(), prev=this.last;
    this.last=now;
    const t=this.start===null?0:now-this.start;
    const dt=Math.min(80,now-prev);
    const slow=Math.min(dt,Math.max(0,t-cfg.change));
    const budget=this.fraction+125*((dt-slow)*cfg.before+slow*cfg[this.profile]);
    let left=Math.floor(budget);
    this.fraction=budget-left;
    const live=t+cfg.preload; // release the next frame at its media time
    const feeds=[this.old,this.next].filter(f=>f&&!f.ended&&!f.res.destroyed);
    if(!feeds.length){clearInterval(this.timer);return;}
    // Share equally while both are backlogged. Return unused capacity.
    for(let i=0;i<feeds.length;i++) left-=feeds[i].take(Math.floor(left/(feeds.length-i)),live);
    if(left && feeds.length===2) feeds[0].take(left,live);
  }
  close() {
    clearInterval(this.timer);
    for(const f of [this.old,this.next]) if(f&&!f.res.writableEnded) f.res.destroy();
  }
}
const assets=new Map([
  ['/poster.jpg',['media/poster.jpg','image/jpeg']],
  ['/', ['index.html','text/html']], ['/lab.css',['lab.css','text/css']],
  ['/client.js',['client.js','text/javascript']], ['/flv.js',['flv.js','text/javascript']],
  ['/report',['../results/实测与仿真.html','text/html']]
]);
function createServer() {
  const links=new Map();
  const server=http.createServer((req,res)=>{
    function reply(status,text='') {
      if(!res.destroyed) {res.writeHead(status,{'Content-Type':'text/plain;charset=utf-8'});res.end(text);}
    }
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    if(!/^127[.]0[.]0[.]1(:[0-9]+)?$/.test(req.headers.host||'')||
       (req.headers['sec-fetch-site']==='cross-site' && req.url!=='/')) return reply(403);
    const {pathname,searchParams:q}=new URL(req.url,'http://127.0.0.1');
    if(assets.has(pathname)){
      const [f,mime]=assets.get(pathname);
      return fs.readFile(path.join(__dirname,f),(err,body)=>{
        if(err) return reply(404,'Run node real/report.js first');
        res.writeHead(200,{'Content-Type':mime.startsWith('text/')?mime+'; charset=utf-8':mime});res.end(body);
      });
    }
    if(pathname==='/config') return reply(200,JSON.stringify(cfg));
    const id=q.get('id'), profile=q.get('profile'), mode=q.get('mode');
    if(!id||!/^[a-zA-Z0-9-]{1,64}$/.test(id)) return reply(404);
    const link=links.get(id);
    function drop() {
      const l=links.get(id);
      if(l){clearTimeout(l.timeout);l.close();links.delete(id);}
    }
    if(pathname==='/high.flv') {
      if(link||links.size>=16||!['CES','SES'].includes(mode)||
        !['weak','control'].includes(profile)) return reply(400);
      const l=new Link(res,mode,profile);
      links.set(id,l);
      l.timeout=setTimeout(drop,30000);
      return;
    }
    if(!link) return reply(404);
    if(pathname==='/play' && link.start===null) {
      link.start=performance.now();return reply(204);
    }
    if(pathname==='/close') {drop();return reply(204);}
    if(link.start===null) return reply(409);
    // Uplink propagation applies to requests and resets; downlink to media.
    const cut=Number(q.get('cut'));
    const ces=link.mode==='CES';
    if(pathname==='/stop' && ces && link.next) {
      setTimeout(()=>{link.old.end();link.old.flushEnd();reply(204);},cfg.delay);
      return;
    }
    if(link.requested || (ces ? pathname!=='/low.flv'||!Number.isInteger(cut)||
        cut<cfg.gop||cut>=cfg.frames*cfg.frame||cut%cfg.gop : pathname!=='/switch')) return reply(400);
    link.requested=true;
    setTimeout(()=>{
      if(!links.has(id)||res.destroyed) return reply(410);
      if(ces) link.next=new Feed(res,low,cut/cfg.frame);
      else {link.old.splice=true;reply(204);}
    },cfg.delay);
  });
  server.on('close',()=>{for(const l of links.values()){clearTimeout(l.timeout);l.close();}});
  return server;
}
if(require.main===module){
  const server=createServer();
  server.on('error',e=>{console.error(e.message);process.exitCode=1;});
  server.listen(Number(process.argv[2]||8787),'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+server.address().port;
    console.log('HTTP-FLV · '+url+'   Ctrl+C to stop');
    if(process.platform==='win32' && process.argv.includes('--open'))
      require('node:child_process').execFile('explorer.exe',[url],{windowsHide:true},()=>{});
  });
}
module.exports={createServer,readTrack,cfg};
