'use strict';
const $=id=>document.getElementById(id), {DT,DURATION,CHANGE,presets}=FLV;
const icons={
  full:'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4',
  adjust:'M4 7h5m4 0h7M4 17h9m4 0h3M9 4v6m7 4v6',
  focus:'M7 4H4v3m13-3h3v3M4 17v3h3m10 0h3v-3M8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0',
  list:'M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1',
  reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  play:'M6 4L19 12 6 20Z', pause:'M7 5v14h3V5H7m7 0v14h3V5h-3',
  down:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',x:'M5 5l14 14M19 5 5 19',
};
function icon(k){return '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="'+(['play','pause'].includes(k)?'currentColor':'none')+'" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>';}
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
const arms=['ces','ses'], names=Object.keys(presets);
let page='live', current='weak', config, data, ms=0, playing=false, factor=1, prev=0, focusAt=0;
let batch, chosen='weak';
const fmt=t=>(t/1000).toFixed(2);
const signed=n=>(n>0?'+':'')+n.toFixed(1);
const pct=n=>(n*100).toFixed(0)+'%';
function tabs(el,fn) {
  $(el).innerHTML=names.map(n=>'<button data-name="'+n+'">'+(el!=='scenes' && n==='cold'?'弱网 + 回源':presets[n].label)+'</button>').join('');
  $(el).querySelectorAll('button').forEach(b=>b.onclick=()=>fn(b.dataset.name));
}
function mark(id,k){$(id).querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.dataset.name===k);b.setAttribute('aria-pressed',b.dataset.name===k);});}
tabs('scenes',n=>{current=n;reload({...presets[n]});});
tabs('trialbuttons',trial);
$('screens').innerHTML=arms.map((a,i)=>'<article class="monitor panel '+a+'" id="'+a+'">'+
  '<div class="row mhead"><span class="tag">'+a.toUpperCase()+'</span><strong>'+(i?'服务端执行':'客户端执行')+'</strong><span class="tier"></span></div>'+
  '<div class="view"><canvas width="1080" height="440" aria-label="按播放进度绘制的赛车画面"></canvas><div class="freeze"><span></span></div><div class="badge"></div><span class="hud pts"></span><span class="hud gop"></span></div>'+
  '<div class="stats">'+['全程卡顿','切换卡顿','可播缓冲','双流并发'].map(s=>'<div class="stat">'+s+'<div><b></b> <span class="unit">ms</span></div></div>').join('')+'</div>'+
  '<div class="flow" title="最近 200 ms 内两路实际发送速率。蓝色为旧流，黄色为新流，余量为空闲带宽。"><span>旧流 <b></b> Mbps</span><i><em></em><em></em></i><span>新流 <b></b> Mbps</span></div></article>').join('');
const monitors=arms.map(a=>{
  const card=$(a), get=s=>card.querySelector(s);
  return {card,canvas:get('canvas'),stats:card.querySelectorAll('.stat b'),speed:card.querySelectorAll('.flow b'),bars:card.querySelectorAll('em'),badge:get('.badge'),pts:get('.pts'),gop:get('.gop'),tier:get('.tier')};
});
function reload(c) {
  play(false);data=FLV.pair(c);config=c;
  mark('scenes',current);
  $('policy').querySelector('option[value="custom"]')?.remove();
  if(![50,80].includes(c.share)) $('policy').add(new Option('旧流 '+c.share+'%','custom'));
  $('policy').value=c.policy==='key'?'key':([50,80].includes(c.share)?String(c.share):'custom');
  $('qtype').value=c.queueKB==null?'off':String(c.queueKB);
  $('seedInfo').textContent='#'+c.seed+' · 损耗 '+c.loss+'% · 等效 RTT '+data.ses.result.effectiveRTT+' ms';

  let custom=Object.keys(c).some(k=>c[k]!==presets[current][k]);
  $('brief').innerHTML=(custom?'自定义 &nbsp; ':'')+'带宽 <b>'+c.before+' → '+c.after+'</b> Mbps &nbsp; · &nbsp; RTT <b>'+c.rtt+'</b> ms &nbsp; · &nbsp; 回源 <b>'+c.fetch+'</b> ms';
  let best=-1;
  for(let i=c.request/DT;i<data.ces.out.length;i++) {
    const a=data.ces.out[i],b=data.ses.out[i];
    const score=(a.paused!==b.paused?100:0)+(a.changed!==b.changed?20:0)+(a.old>0 && a.next>0?3:0)+(a.waiting||b.waiting?10:0)+(a.changed!==b.changed && a.t-Math.min(data.ces.result.render??Infinity,data.ses.result.render??Infinity)>=350?4:0);
    if(score>best){best=score;focusAt=a.t;}
  }
  if(best<10) focusAt=data.ces.events.find(e=>e.kind==='key')?.t??c.request;
  else if(data.ces.out[focusAt/DT].paused!==data.ses.out[focusAt/DT].paused) {
    let j=focusAt/DT;
    while(j<data.ces.out.length && data.ces.out[j].paused!==data.ses.out[j].paused && j<focusAt/DT+60) j++;
    focusAt+=Math.floor((j-focusAt/DT)/2)*DT;
  }
  plot(); seek(0); play(false);
}
function seek(t) {
  ms=Math.max(0,Math.min(DURATION,t));
  const idx=Math.min(data.ces.out.length-1,Math.floor(ms/DT));
  $('seek').value=ms;
  $('time').textContent=fmt(ms);
  $('cursor').style.left='calc(44px + (100% - 58px) * '+(ms/DURATION)+')';
  const states=arms.map(a=>data[a].out[idx]);
  states.forEach((s,i)=>{
    const v=monitors[i],arm=data[arms[i]],end=ms===DURATION;
    const pts=s.paused?Math.max(0,s.head-DT):s.head;
    drawDrive(v.canvas,pts);
    v.card.classList.toggle('frozen',s.paused);
    if(s.paused)v.card.style.setProperty('--rot',(ms*.48%360)+'deg');
    v.badge.textContent=s.paused?'缓冲中':end?'结束':s.changed?'新流播放':s.attempts?'切换中':'旧流播放';
    v.pts.textContent='PTS  '+fmt(Math.floor(pts/40)*40)+' s';
    v.gop.textContent='GOP  '+String(1+Math.floor(pts/config.gop)).padStart(2,'0');
    v.tier.textContent=(s.changed?config.next:config.old).toFixed(1)+' Mbps';
    [end?arm.result.all:s.stall,ms<config.request?'—':(end?arm.result.stall??'未完成':s.switchStall),s.buffer,s.dual].forEach((n,j)=>v.stats[j].textContent=n.toLocaleString('en-US'));
    let old=0,next=0,cap=0,n=0;
    for(let j=Math.max(0,idx-19);j<=idx;j++){
      const z=arm.out[j];old+=z.old;next+=z.next;cap+=z.rate;n++;
    }
    [old,next].forEach((m,j)=>{v.speed[j].textContent=(m/n).toFixed(1);v.bars[j].style.width=(m*100/cap)+'%';});
  });
  const [a,b]=states, c=config;
  drawGops(states);
  let msg='';
  if(ms<CHANGE)msg='第 3.60 秒改变带宽，随后两组同时请求从 <b>'+c.old+' 切到 '+c.next+' Mbps</b>。';
  else if(ms<c.request)msg='带宽已变为 <b>'+c.after+' Mbps</b>，客户端将在 '+fmt(c.request)+' 秒发出指令。';
  else if(ms>=DURATION && (!a.changed||!b.changed))msg='观察窗结束，仍有切换未完成。详见事件记录。';
  else if(a.changed && b.changed){
    const diff=data.ces.result.stall-data.ses.result.stall;
    msg=diff===0?'两组切换卡顿相同，CES 仍有 <b>'+a.dual+' ms</b> 双流并发。':
      '本次从请求到新流首帧，<b>'+(diff>0?'SES':'CES')+' 少卡 '+Math.abs(diff)+' ms</b>。';
  } else if(b.waiting) msg='边缘正在等待目标档位，已暂停发送下一个旧 GOP。';
  else if(b.paused && !a.paused) msg=data.ses.events.some(e=>e.kind==='defer'&&e.t<=ms)?'边缘错过切换点，续发旧 GOP，SES 缓冲耗尽。':'SES 缓冲耗尽，CES 仍在播放。可查阅事件记录定位原因。';
  else if(b.changed)msg='SES 已播新流。CES 仍需播完旧 GOP 并确认边界。';
  else if(a.changed)msg='CES 已播新流。SES 仍在等待新帧进入播放队列。';
  else if(c.fetch && ms<c.request+c.fetch+Math.ceil(c.rtt/20)*10)msg='新档位正在回源。CES 可重试，SES 可能错过当前切点。';
  else if(a.dual>0)msg='CES 旧流和新流共享带宽，SES 在关键帧边界串行发送。';
  else msg='已发出同一条切换指令，等待合适的 GOP 边界。';
  if($('insight').innerHTML!==msg)$('insight').innerHTML=msg;
}
function play(on) {
  if(on && ms===DURATION) seek(0);
  playing=on;prev=performance.now();
  $('play').innerHTML=icon(on?'pause':'play')+(on?'暂停演示':ms===DURATION?'重新播放':ms?'继续播放':'开始演示');
}
function loop(t){
  if(playing){
    const dt=Math.max(0,t-prev);prev=t;
    if(dt>0) seek(ms+Math.min(dt,160)*factor);
    if(ms>=DURATION) play(false);
  }
  requestAnimationFrame(loop);
}
function canvasFor(id) {
  const c=$(id), w=c.clientWidth,h=c.clientHeight,d=Math.min(2,devicePixelRatio||1);
  c.width=Math.round(w*d);c.height=Math.round(h*d);
  const g=c.getContext('2d');g.scale(d,d);g.font='12px "Consolas",monospace';
  return {g,w,h};
}
function plot(){
  const {g,w,h}=canvasFor('plot');
  const max=Math.max(600,Math.ceil(Math.max(...arms.flatMap(a=>data[a].out.map(x=>x.buffer)))/400)*400);
  const x=t=>44+(w-58)*t/DURATION,y=n=>h-25-n/max*(h-38);
  g.textAlign='right';g.fillStyle='#92a5bb';g.strokeStyle='#253343';
  for (let z of [0,max/2,max]){
    g.fillText(z,34,y(z)+4);g.beginPath();g.moveTo(44,y(z));g.lineTo(w-14,y(z));g.stroke();
  }
  g.textAlign='center';
  for(let i=0;i<=14;i+=(w<500?4:2))g.fillText(i+'s',x(i*1000),h-5);
  arms.forEach((a,i)=>{
    const pts=data[a].out;
    const col=i?'#45e9c5':'#ff876f';
    g.fillStyle=col;
    for(let j=0;j<pts.length;j++)if(pts[j].paused) g.fillRect(x(pts[j].t),h-24+4*i,Math.max(.6,(w-58)*DT/DURATION),3);
    g.strokeStyle=col;g.lineWidth=1.85;g.lineJoin='round';
    if(i)g.setLineDash([5,3]);
    g.beginPath();
    for(const z of pts)g.lineTo(x(z.t),y(z.buffer));
    g.stroke();g.setLineDash([]);
  });
  let last=-100;
  const sesAt=data.ses.result.render, cesAt=data.ces.result.render;
  const close=sesAt!==null && cesAt!==null && Math.abs(x(sesAt)-x(cesAt))<67;
  [[config.request,'发起切换','#dae3f1'],[sesAt,close?'两组首帧':'SES 首帧',close?'#dae3f1':'#45e9c5'],[cesAt,close?'两组首帧':'CES 首帧',close?'#dae3f1':'#ff876f']]
    .filter(v=>v[0]!=null).sort((a,b)=>a[0]-b[0]).forEach(([t,s,col])=>{
      const xx=x(t);
      g.lineWidth=1;g.strokeStyle=col+'b0';g.setLineDash([3,3]);g.beginPath();g.moveTo(xx,15);g.lineTo(xx,h-25);g.stroke();g.setLineDash([]);
      if(xx-last>67 && xx<w-29){g.fillStyle=col;g.fillText(s,xx,11);last=xx;}
    });
}
function dialog(title,html){
  play(false);$('drawerTitle').textContent=title;$('content').innerHTML=html;
  $('drawer').showModal();$('drawer').scrollTop=0;
}
$('settings').onclick=()=>{
  const sliders=[
    ['after','变化后的带宽',1.6,18,.01,'Mbps'],['rtt','往返时延 RTT',10,300,10,'ms'],
    ['loss','损耗比例',0,5,.01,'%'],['buffer','初始可播缓冲',240,1200,40,'ms'],
    ['fetch','目标档位回源耗时',0,2400,50,'ms'],['share','CES 并发时旧流优先份额',20,80,5,'%'],
    ['lag','新档进度落后',0,1000,10,'ms'],['cacheWindow','缓存保留时长',400,4000,40,'ms'],
    ['cacheWait','首次缓存等待上限',0,600,10,'ms'],['dtsWait','首次 DTS 等待上限',0,300,10,'ms'],
    ['gop','GOP 时长',400,2000,200,'ms'],['request','发出切换指令的时刻',3700,5200,10,'ms']
  ];
  dialog('调整单次演示','<p class="note">两组的链路参数保持一致。关键帧优先模式下，旧流份额在优先阶段结束后生效。RTT 的一半向上取整至 10 ms。</p><form>'+
    sliders.map(([k,label,min,max,step,u])=>'<label><div class="row">'+label+'<output>'+config[k]+' '+u+'</output></div><input type="range" name="'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+config[k]+'"></label>').join('')+
    '<div class="row"><button type="button" id="defaults">恢复预设</button><button class="primary" type="submit">应用并重算</button></div></form>');
  const form=$('content').querySelector('form');
  for(const [k,,,,,u] of sliders)form.elements[k].oninput=e=>e.target.closest('label').querySelector('output').textContent=e.target.value+' '+u;
  $('defaults').onclick=()=>{$('drawer').close();reload({...presets[current]});};
  form.onsubmit=e=>{e.preventDefault();$('drawer').close();reload({...config,...Object.fromEntries(sliders.map(([k])=>[k,+form.elements[k].value]))});};
};
$('events').onclick=()=>{
  const logs=arms.flatMap(a=>data[a].events.map(e=>({...e,a}))).sort((a,b)=>a.t-b.t);
  dialog('切换事件记录','<p class="note">点击事件定位到该时刻。图表底部两条短带表示各自的卡顿区间。发送速率为最近 200 ms 均值。</p><br><div class="row"><button id="trace"><i>'+icon('down')+'</i>导出逐步数据</button><span class="muted">时间步长 10 ms</span></div><br>'+
    logs.map(e=>'<button class="log" data-t="'+e.t+'"><span class="logtime">'+fmt(e.t)+'s</span><b class="'+(e.a==='ces'?'red':'mint')+'">'+e.a.toUpperCase()+'</b>'+e.label+'</button>').join(''));
  $('content').querySelectorAll('.log').forEach(b=>b.onclick=()=>{$('drawer').close();seek(+b.dataset.t);play(false);});
  $('trace').onclick=()=>{
    const keys=['t','head','buffer','stall','paused','dual','rate','old','next','changed','attempts','cut','switchStall','queueKB','oldEnd','newStart','newEnd','waiting'];
    const text=['mode,'+keys.join(','),...arms.flatMap(a=>data[a].out.map(s=>a+','+keys.map(k=>s[k]).join(',')))].join('\r\n');
    save('STM01_trace.csv',text);
  };
};
function save(name,text) {
  const link=document.createElement('a'), url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/csv;charset=utf-8'}));
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
$('close').onclick=()=>$('drawer').close();
$('drawer').onclick=e=>{if(e.clientX<$('drawer').getBoundingClientRect().left)$('drawer').close();};
$('play').onclick=()=>play(!playing);
$('replay').onclick=()=>{seek(0);play(false);};
$('moment').onclick=()=>{seek(focusAt);play(false);};
$('speed').onclick=()=>{factor=({1:2,2:0.25,0.25:0.5,0.5:1})[factor];$('speed').textContent=factor+'×';};
$('seek').oninput=e=>{seek(+e.target.value);play(false);};
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{$('full').title='请使用浏览器全屏快捷键 F11';}};
document.addEventListener('keydown',e=>{
  if(e.target.tagName==='SELECT' || (e.target.tagName==='INPUT' && e.target!==$('seek')))return;
  if($('drawer').open||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.code==='KeyF')$('full').click();
  if(page!=='live')return;
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)play(!playing);}
  if(e.code==='KeyR')$('replay').click();
  if(['ArrowRight','ArrowLeft'].includes(e.key)){
    e.preventDefault();seek(ms+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?10:100));play(false);
  }
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false);});
function buildBatch() {
  if(batch)return;
  batch={};$('rows').innerHTML=names.map(k=>{
    const rows=batch[k]=FLV.run(k), r=FLV.summary(rows,'stall');
    return '<tr><td>'+(k==='cold'?'弱网 + 回源':presets[k].label)+'</td><td>'+r.ces.toFixed(1)+'</td><td>'+r.ses.toFixed(1)+'</td><td class="'+(r.delta>0?'mint':'')+'">'+signed(r.delta)+'</td><td>['+r.lo.toFixed(1)+', '+r.hi.toFixed(1)+']</td><td>'+r.n+' / 100</td></tr>';
  }).join('');
}
function trial(k) {
  chosen=k;mark('trialbuttons',k);
  const rows=batch[k];
  $('trialName').textContent=(k==='cold'?'弱网 + 回源':presets[k].label)+' · 每对卡顿差';
  const entries=[['attemptStall','末次请求卡顿 / ms'],['first','首次请求即完成'],['smooth','平滑切换比例'],['overlap','双流并发 / ms'],['waste','额外丢弃 / kB'],['latency','切换耗时 / ms']];
  $('more').innerHTML=entries.map(([key,n])=>{
    let r=FLV.summary(rows,key), f=['first','smooth'].includes(key)?pct:v=>v.toFixed(1);
    return '<tr><td>'+n+'</td><td>'+f(r.ces)+'</td><td>'+f(r.ses)+'</td></tr>';
  }).join('');
  sortedPairs=rows.filter(p=>p.ces.success&&p.ses.success).sort((a,b)=>(a.ces.stall-a.ses.stall)-(b.ces.stall-b.ses.stall));
  const deltas=sortedPairs.map(p=>p.ces.stall-p.ses.stall);
  $('sampleId').innerHTML=sortedPairs.map((p,i)=>'<option value="'+i+'">#'+p.c.seed+'　'+signed(deltas[i])+' ms</option>').join('');
  const {g,w,h}=canvasFor('dist');
  const top=Math.max(500,Math.ceil(Math.max(...deltas)/500)*500),low=Math.min(-500,Math.floor(Math.min(...deltas)/500)*500);
  const y=v=>h-22-(h-42)*(v-low)/(top-low);
  g.fillStyle='#94a6bf';g.textAlign='right';
  for(const n of [low,0,top]){g.fillText(n,44,y(n)+3);g.fillRect(52,y(n),w-52,1);}
  deltas.forEach((d,i)=>{
    const x=52+(w-56)*i/deltas.length;g.fillStyle=d>0?'#45e9c5':d<0?'#ff876f':'#90a5c4';
    g.fillRect(x,Math.min(y(0),y(d)),Math.max(1,(w-56)/deltas.length-1),Math.max(2,Math.abs(y(d)-y(0))));
  });
  g.textAlign='left';g.fillStyle='#adc0d5';g.fillText('ms',15,11);g.fillText('按 CES − SES 从小到大排列',52,h-2);
  $('distinfo').innerHTML='<span class="mint">SES 少卡 '+deltas.filter(n=>n>0).length+' 对</span>　持平 '+deltas.filter(n=>n===0).length+' 对　<span class="red">CES 少卡 '+deltas.filter(n=>n<0).length+' 对</span>';
}
$('csv').onclick=()=>save('STM01_400_pairs.csv',FLV.csv(names.flatMap(n=>batch[n])));
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{
  play(false);page=b.dataset.page;
  document.querySelectorAll('main > section').forEach(s=>s.hidden=s.id!==page);
  document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on',x===b));
  if(page==='data'){buildBatch();trial(chosen);}
  if(page==='live'){plot();seek(ms);}
  if(page==='study')study(studyName);
});
window.addEventListener('resize',()=>{if(page==='live'){plot();seek(ms);}if(page==='data'&&batch)trial(chosen);});

// The graph above uses wall time. Both media lanes below share one PTS scale.
function drawGops(states) {
  const el=$('gops');
  if (!el.clientWidth) return;
  const {g,w,h}=canvasFor('gops'), G=config.gop, left=45, right=w-9;
  const last=Math.max(...states.map(s=>Math.max(s.head,s.oldEnd,s.newEnd||0)));
  const first=Math.max(0,Math.floor(Math.min(...states.map(s=>s.head))/G)-2);
  const end=Math.max(first+(w<600?5:9),Math.ceil(last/G)+1);
  const x=pts=>left+(right-left)*(pts/G-first)/(end-first);
  const stride=Math.max(1,Math.ceil(40*(end-first)/(right-left)));
  g.fillStyle='#94a6bf';g.textAlign='center';g.lineWidth=1;
  for(let j=first;j<=end;j++){
    const u=x(j*G);
    g.fillStyle='#253447';g.fillRect(u,20,1,h-24);
    g.fillStyle='#9db1cb';
    if(j%stride===0 && u<w-20)g.fillText(+(j*G/1000).toFixed(2)+'s',u,13);
  }
  states.forEach((s,i)=>{
    const y=25+i*42;
    g.fillStyle=i?'#45e9c5':'#ff876f';g.textAlign='left';g.fillText(i?'SES':'CES',1,y+18);
    function lane(a,b,v,color) {
      if(a==null || b==null || b<=a) return;
      const start=Math.max(x(a),left);
      if(x(b)<=start)return;
      g.fillStyle=color;g.fillRect(start,y+v,x(b)-start,10);
      g.fillStyle='#111e33';
      for(let j=first;j<end;j++) if(j*G>=a && j*G<b)g.fillRect(x(j*G),y+v,1.5,10);
    }
    lane(config.buffer,s.oldEnd,0,'#929fff');
    lane(s.newStart,s.newEnd,13,'#f5c869');
    lane(s.newStart,Math.min(s.oldEnd,s.newEnd),0,'#ff816b');
    const cursor=x(s.head);
    g.fillStyle='#f0f7ff';g.fillRect(cursor,y-2,1.5,29);
    g.save();g.translate(cursor,y+1);g.rotate(Math.PI/4);g.fillRect(-3,-3,6,6);g.restore();
    const r=data[arms[i]].result;
    const status=(s.cut==null?'切点待定':(s.changed?'切点 ':i?'已拼接 ':'候选 ')+fmt(s.cut)+' s')+
      (s.changed?' · 新流 PTS '+fmt(r.start)+' s · 呈现 '+fmt(r.render)+' s':' · 新流尚未呈现');
    $(arms[i]+'Status').textContent=(i?'SES':'CES')+'　'+status+
      (i && config.queueKB!=null?' · 队列 '+s.queueKB.toFixed(1)+' kB':'');
  });
}
let sortedPairs=[], studyName='weak', studyRows=[], studySeed=1032;
function replayPair(n,c) {
  current=n;
  $('drawer').open && $('drawer').close();
  document.querySelector('[data-page="live"]').click();
  reload({...c});
  studySeed=c.seed;
  $('moment').click();
  window.scrollTo(0,0);
}
$('policy').onchange=e=>{
  const k=e.target.value;
  reload({...config,policy:k==='key'?'key':'share',share:k==='key'?50:k==='custom'?config.share:+k});
};
$('qtype').onchange=e=>reload({...config,queueKB:e.target.value==='off'?null:+e.target.value});
$('example').onclick=()=>replayPair('weak',FLV.run('weak',33)[32].c);
$('loadPair').onclick=()=>replayPair(chosen,sortedPairs[+$('sampleId').value].c);
function barAt(e) {
  const box=$('dist').getBoundingClientRect(), u=e.clientX-box.left-52;
  if(u<0 || u>=box.width-56 || !sortedPairs.length)return -1;
  return Math.floor(u/(box.width-56)*sortedPairs.length);
}
$('dist').onmousemove=e=>{
  const i=barAt(e),r=sortedPairs[i];
  $('dist').title=r?'#'+r.c.seed+' · CES '+r.ces.stall+' ms · SES '+r.ses.stall+' ms · 点击回放':'';
};
$('dist').onclick=e=>{
  const i=barAt(e);
  if(i>=0)replayPair(chosen,sortedPairs[i].c);
};
tabs('studyScenes',study);
const studiesByName={};
function study(name) {
  studyName=name;mark('studyScenes',name);
  studyRows=studiesByName[name]??=FLV.studies.map(s=>FLV.run(name,100,s.params));
  const avg=values=>values.length?(values.reduce((a,b)=>a+b,0)/values.length).toFixed(1):'—';
  const val=(rows,a,k)=>avg(rows.map(x=>x[a][k]).filter(v=>v!=null));
  $('baseline').textContent='SES 基准 '+val(studyRows[0],'ses','window')+' ms';
  for(const queue of [false,true]) {
    const keys=queue?['SES 卡顿 / ms','拼接时积压 / kB','等待 / ms','完成数']:['CES 卡顿 / ms','丢弃 / kB','并发 / ms','完成数'];
    const id=queue?'queues':'strategies';
    const values=studyRows.map(rows=>+val(rows,queue?'ses':'ces','window'));
    const max=Math.max(1,...values.slice(queue?3:0,queue?7:3));
    $(id).innerHTML='<table><thead><tr><th>方案</th>'+keys.map(k=>'<th>'+k+'</th>').join('')+'<th>同轨迹</th></tr></thead><tbody>'+
      studyRows.map((rows,i)=>{
        if(queue!==(i>=3))return '';
        const a=queue?'ses':'ces',pct=100*values[i]/max;
        const x=val(rows,a,queue?'queueAtCutKB':'waste'),y=val(rows,a,queue?'drainMs':'overlap');
        return '<tr><td>'+FLV.studies[i].label+'</td><td><div class="meter" style="--v:'+pct+'%">'+values[i].toFixed(1)+'</div></td><td>'+x+'</td><td>'+y+'</td><td>'+rows.filter(r=>r[a].success).length+' / 100</td><td><button data-study="'+i+'">回放 #'+studySeed+'</button></td></tr>';
      }).join('')+'</tbody></table>';
    $(id).querySelectorAll('button').forEach(b=>b.onclick=()=>replayPair(name,studyRows[+b.dataset.study].find(r=>r.c.seed===studySeed).c));
  }
}
$('exportStudy').onclick=()=>save('STM01_'+studyName+'_700.csv',FLV.csv(studyRows.flat()));
const _embed=location.search+location.hash;
if(_embed.includes('embed=demo')) document.body.classList.add('embed-demo');
reload({...presets.weak});
if(_embed.includes('example=1032')) $('example').click();
requestAnimationFrame(loop);
