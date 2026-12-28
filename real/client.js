'use strict';
const $=id=>document.getElementById(id);
const pretty=v=>v==null?'—':Math.round(v).toLocaleString('en-US');
const clock=()=>performance.now();
const colors={CES:'#ff907e',SES:'#48e5bf'};
let config, active=false, last=null;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(url,signal) {
  const r=await fetch(url,{signal,cache:'no-store'});
  if(!r.ok) throw Error(url.split('?')[0]+' · HTTP '+r.status);
  return r;
}
class Player {
  constructor(mode,profile) {
    this.mode=mode;
    this.profile=profile;
    this.id=crypto.randomUUID();
    this.ctx=$(mode).getContext('2d',{alpha:false});
    this.ctx.clearRect(0,0,864,352);
    this.abort=new AbortController();
    this.decoders=[];
    this.images={high:new Map(),low:new Map()};
    this.events=[];
    this.trace=[];
    this.stalls=[];
    this.start=null;
    this.pts=0;
    this.bytes=0;
    this.received=-1;
    this.cut=Infinity;
    this.render=null;
    this.stalledAt=null;
    this.stall=0;
    this.lastSample=-Infinity;
    this.decoded=0;
    this.ended=0;
    this.done=false;
    this.paint();
  }
  now(){return this.start===null?0:clock()-this.start;}
  log(event,pts=null){this.events.push({event,ms:Math.round(this.now()),pts,bytes:this.bytes});}
  url(route){return '/'+route+'?id='+this.id;}
  fail(e){if(!this.abort.signal.aborted) this.error=e;}
  control(route){return request(this.url(route),this.abort.signal).catch(e=>this.fail(e));}
  open(){
    this.read(this.url('high.flv')+'&mode='+this.mode+'&profile='+this.profile,false)
      .catch(e=>this.fail(e));
  }
  begin(){
    this.start=clock();
    this.control('play');
    this.log('开始播放',0);
    this.alarm=setTimeout(()=>{
      this.requestAt=this.now();
      this.log('发起降档',this.received);
      if(this.mode==='CES'){
        this.cut=Math.ceil((this.received+1)/config.gop)*config.gop;
        this.read(this.url('low.flv')+'&cut='+this.cut,true).catch(e=>this.fail(e));
      }else this.control('switch');
    },config.request);
  }
  decoder(payload,level){
    const decoder=new VideoDecoder({
      output:frame=>{
        try {
          const pts=frame.timestamp/1000;
          this.decoded++;
          if(this.abort.signal.aborted||(level==='high'&&pts>=this.cut))return;
          // Copy to an independent surface so queued frames never hold decoder slots.
          const c=new OffscreenCanvas(frame.displayWidth,frame.displayHeight);
          c.getContext('2d').drawImage(frame,0,0);
          this.images[level].set(pts,c.transferToImageBitmap());
        }catch(e){this.fail(e);}finally{frame.close();}
      },
      error:e=>this.fail(e)
    });
    const codec='avc1.'+Array.from(payload.slice(1,4),x=>x.toString(16).padStart(2,'0')).join('');
    decoder.configure({codec,description:payload,optimizeForLatency:true,hardwareAcceleration:'prefer-software'});
    this.decoders.push(decoder);
    return decoder;
  }
  async read(url,isNew){
    const response=await request(url,this.abort.signal);
    let decoder,level=isNew?'low':'high',lastPTS=null;
    const parser=new FlvReader(tag=>{
      if(tag.config) {
        if(decoder){
          if(this.mode!=='SES'||level!=='high') throw Error('Unexpected AVC header');
          // A new AVC configuration identifies the server splice within one response.
          decoder.flush().catch(e=>this.fail(e));
          level='low';
          this.cut=tag.pts;
        }
        decoder=this.decoder(tag.payload,level);
        return;
      }
      if(!decoder|| (lastPTS!==null && tag.pts!==lastPTS+config.frame))
        throw Error('FLV 帧时间戳不连续');
      lastPTS=tag.pts;
      if(level==='high') this.received=tag.pts;
      else if(this.newAt==null){
        if(!tag.key||tag.pts!==this.cut) throw Error('切点没有对齐新档关键帧');
        this.newAt=this.now();
        this.log('新档关键帧收齐',tag.pts);
      }
      decoder.decode(new EncodedVideoChunk({type:tag.key?'key':'delta',
        timestamp:tag.pts*1000,duration:config.frame*1000,data:tag.payload}));
    });
    const reader=response.body.getReader();
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      this.bytes+=value.byteLength;
      parser.push(value);
    }
    // CES may stop partway through an old tag once the new frame is shown.
    if(isNew||this.mode==='SES')parser.finish();
    if(!decoder)throw Error('没有收到 AVC 数据');
    await decoder.flush();
    this.ended++;
  }
  available(pts) {
    if(pts>=this.cut && this.mode==='CES' && this.received<this.cut) return false;
    return this.images[pts<this.cut?'high':'low'].has(pts);
  }
  buffer(){
    let p=this.pts;
    while(this.available(p)) p+=config.frame;
    return p-this.pts;
  }
  tick(){
    const t=this.now(), end=config.frames*config.frame;
    if(this.pts<end && t>=this.pts+this.stall) {
      const min=this.stalledAt===null?config.frame:Math.min(config.resume,end-this.pts);
      if(this.buffer()<min) {
        if(this.stalledAt===null){
          this.stalledAt=t;
          this.log('缓冲耗尽',this.pts);
        }
      }else{
        if(this.stalledAt!==null){
          this.stalls.push([this.stalledAt,t]);
          this.stall+=t-this.stalledAt;
          this.stalledAt=null;
          this.log('恢复播放',this.pts);
        }
        const lane=this.images[this.pts<this.cut?'high':'low'];
        const frame=lane.get(this.pts);
        this.ctx.drawImage(frame,0,0);
        frame.close();
        lane.delete(this.pts);
        if(this.pts===this.cut) {
          this.render=this.now();
          this.log('新档首帧绘制',this.pts);
          if(this.mode==='CES')this.control('stop');
        }
        this.pts+=config.frame;
      }
    }
    this.done=this.pts===end && this.ended===(this.mode==='CES'?2:1);
    if(t-this.lastSample>=95||this.done){
      this.trace.push({ms:Math.round(t),buffer:this.buffer(),bytes:this.bytes,
        head:this.pts,paused:this.stalledAt!==null});
      this.lastSample=t;
      this.paint();
    }
  }
  switchingStall(){
    if(this.requestAt==null)return 0;
    const until=this.render??this.now();
    const overlap=([a,b])=>Math.max(0,Math.min(until,b)-Math.max(a,this.requestAt));
    return this.stalls.reduce((s,v)=>s+overlap(v),0)+
      (this.stalledAt===null?0:overlap([this.stalledAt,until]));
  }
  paint(){
    const id=this.mode;
    $(id+'State').textContent=this.done?'已完成':this.start===null?'预缓冲':
      this.stalledAt!==null?'缓冲中':this.render!==null?'低档播放':this.requestAt!=null?'正在切流':'高档播放';
    $(id+'State').classList.toggle('waiting',this.stalledAt!==null);
    $(id+'Pts').textContent=(Math.max(0,this.pts-config.frame)/1000).toFixed(2)+' s';
    $(id+'Stall').textContent=this.requestAt==null?'—':pretty(this.switchingStall());
    $(id+'Latency').textContent=this.render===null?'—':pretty(this.render-this.requestAt);
    $(id+'Bytes').textContent=(this.bytes/1e6).toFixed(2);
    $(id+'Switch').textContent=this.render===null?'—':(this.cut/1000).toFixed(2)+' s';
  }
  result(){
    if(this.render===null||this.pts!==config.frames*config.frame) throw Error('未完整播放两档视频');
    return {mode:this.mode,profile:this.profile,cut:this.cut,request:Math.round(this.requestAt),
      key:Math.round(this.newAt),render:Math.round(this.render),latency:Math.round(this.render-this.requestAt),
      stall:Math.round(this.switchingStall()),all:Math.round(this.stall),bytes:this.bytes,
      shown:this.pts/config.frame,decoded:this.decoded,streams:this.ended,
      events:this.events,stalls:this.stalls.map(s=>s.map(Math.round)),trace:this.trace};
  }
  close(){
    clearTimeout(this.alarm);
    this.abort.abort();
    fetch(this.url('close')).catch(()=>{});
    for(const d of this.decoders)if(d.state!=='closed') d.close();
    for(const lane of Object.values(this.images))for(const frame of lane.values())frame.close();
  }
}
function graph(players) {
  const el=$('plot'),w=el.clientWidth;
  if(!w)return;
  const h=175, dpr=devicePixelRatio;
  el.width=w*dpr;el.height=h*dpr;
  const g=el.getContext('2d');g.scale(dpr,dpr);
  const left=45,right=w-16;
  const x=ms=>left+(right-left)*ms/16000;
  const max=Math.max(1000,Math.ceil(Math.max(0,...players.flatMap(p=>p.trace.map(v=>v.buffer)))/1000)*1000);
  const y=ms=>h-31-(h-55)*ms/max;
  g.font='11px Consolas,monospace';g.textAlign='right';
  for(let i=0;i<=2;i++){
    const v=i*max/2;
    g.fillStyle='#8fa4ba';g.fillText(v,left-8,y(v)+3);
    g.fillStyle='#263444';g.fillRect(left,y(v),right-left,1);
  }
  g.textAlign='center';
  for(let i=0;i<=16;i+=w<560?4:2){g.fillStyle='#97a8bc';g.fillText(i+'s',x(i*1000),h-4);}
  const p0=players[0];
  if((p0?.profile??$('profile').value)!=='control'){
    g.fillStyle='#f3bd6514';g.fillRect(x(config.change),23,right-x(config.change),h-54);
  }
  g.fillStyle='#ffd195';g.fillText('降档请求',x(config.request),13);
  g.fillRect(x(config.request),20,1,h-46);
  players.forEach((p,i)=>{
    g.strokeStyle=g.fillStyle=colors[p.mode];g.lineWidth=2;
    g.beginPath();
    for(const v of p.trace)g.lineTo(x(v.ms),y(v.buffer));
    g.stroke();
    for(const v of p.stalls)g.fillRect(x(v[0]),h-28+i*5,x(v[1])-x(v[0]),3);
    if(p.stalledAt!==null)g.fillRect(x(p.stalledAt),h-28+i*5,x(p.now())-x(p.stalledAt),3);
    if(p.render!=null){g.beginPath();g.arc(x(p.render),y(0),4,0,2*Math.PI);g.fill();}
  });
}
let current=[];
async function runPair(profile){
  if(active)throw Error('请等待当前实验结束');
  if(!window.VideoDecoder||!window.EncodedVideoChunk)throw Error('请在支持 H.264 WebCodecs 的桌面 Chrome 或 Edge 中打开本机地址');
  if(document.hidden)throw Error('请保持实验标签页在前台');
  const start=clock();
  $('start').disabled=$('profile').disabled=$('download').disabled=active=true;
  $('log').replaceChildren();
  $('status').textContent='正在接收高档 FLV，预缓冲 480 ms…';
  const players=current=['CES','SES'].map(m=>new Player(m,profile));
  graph(players);
  let hidden=false;
  const visibility=()=>{if(document.hidden)hidden=true;};
  document.addEventListener('visibilitychange',visibility);
  function check(){
    if(hidden)throw Error('页面进入后台，本次结果已作废。请保持窗口可见并重试。');
    for(const p of players) if(p.error)throw p.error;
    if(clock()-start>24000)throw Error('接收或解码超时，请检查终端及浏览器的 H.264 支持');
  }
  try{
    players.forEach(p=>p.open());
    while(players.some(p=>p.buffer()<config.preload)){check();await wait(10);}
    players.forEach(p=>p.begin());
    let plotted=-100;
    while(!players.every(p=>p.done)){
      await new Promise(resolve=>requestAnimationFrame(resolve));
      check();
      for(const p of players) if(!p.done)p.tick();
      const t=players[0].now();
      if(t-plotted>90){
        graph(players);plotted=t;
        $('status').textContent=(t/1000).toFixed(1)+' s · '+(t<config.change?'高档播放':
          t<config.request?'等待降档指令':'两侧使用独立限速链路，正在记录播放进度');
      }
    }
    check();
    const rows=players.map(p=>p.result());
    last={profile,config,rows};
    graph(players);
    const delta=rows[0].stall-rows[1].stall;
    $('status').textContent='本次完成 · '+(delta===0?'两侧切换卡顿相同':
      (delta>0?'SES':'CES')+' 少卡 '+Math.abs(delta)+' ms')+' · 两侧各绘制 250 帧';
    for(const row of rows){
      const list=document.createElement('div');
      for(const ev of row.events){
        const line=document.createElement('div');
        line.textContent=(ev.ms/1000).toFixed(3)+' s　'+ev.event+'　PTS '+(ev.pts/1000).toFixed(2)+' s';
        list.append(line);
      }
      $('log').append(list);
    }
    $('download').disabled=false;
    return last;
  }catch(e){
    $('status').textContent='本次无效 · '+e.message;
    throw e;
  }finally{
    document.removeEventListener('visibilitychange',visibility);
    players.forEach(p=>p.close());
    $('start').disabled=$('profile').disabled=active=false;
  }
}
$('download').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'}));
  a.download='http-flv-'+last.profile+'-'+Date.now()+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
for(const [mode,name] of [['CES','客户端交接'],['SES','边缘拼接']]){
  const card=document.createElement('article');
  card.className=mode;
  card.innerHTML='<div class="row"><h2>'+mode+'　'+name+'</h2><span id="'+mode+'State">等待启动</span></div>'+
    '<div class="video"><canvas id="'+mode+'" width="864" height="352"></canvas><span id="'+mode+'Pts">0.00 s</span></div>'+
    '<div class="metrics">'+[['Stall','切换卡顿 / ms'],['Latency','切换耗时 / ms'],['Bytes','接收 / MB'],['Switch','切点 PTS']].map(([key,title])=>
      '<div>'+title+'<b id="'+mode+key+'">—</b></div>').join('')+'</div>';
  $('players').append(card);
}
$('profile').onchange=()=>{
  current=[];
  for(const mode of ['CES','SES']){
    const canvas=$(mode);
    canvas.width=864;
    $(mode+'State').textContent='等待启动';
    $(mode+'State').classList.remove('waiting');
    $(mode+'Pts').textContent='0.00 s';
    for(const field of ['Stall','Latency','Bytes','Switch'])$(mode+field).textContent='—';
  }
  $('log').replaceChildren();
  $('download').disabled=true;
  $('status').textContent='已切换条件 · 点击开始实测';
  if(config)graph([]);
};
$('start').onclick=()=>runPair($('profile').value).catch(e=>{$('status').textContent=e.message;});
request('/config').then(r=>r.json()).then(c=>{
  config=c;
  graph([]);
  $('start').disabled=false;
  window.runPair=runPair;
  window.onresize=()=>graph(current);
}).catch(e=>$('status').textContent=e.message);
