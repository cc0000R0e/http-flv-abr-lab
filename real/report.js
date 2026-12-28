// Build standalone, slide-ready SVGs and one offline page from recorded HTTP
// trials and the existing deterministic V2 model. This never runs a new trial.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const model=require('../src/model');
const root=path.join(__dirname,'../results');
const source=JSON.parse(fs.readFileSync(path.join(root,'http-runs.json'),'utf8'));
const {runs,config}=source;
const groups=['weak','control'].map(p=>runs.filter(r=>r.profile===p));
const n=groups[0].length;
assert(n>0&&groups[1].length===n);
const ces='#bd452d',ses='#007b68',ink='#12253b',muted='#4e6376',grid='#dce4e9';
const f=x=>Number(x.toFixed(1)).toLocaleString('en-US');
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const arm=(g,k,i)=>mean(g.map(pair=>pair.rows[i][k]));
const pairAvg=(g,k)=>[arm(g,k,0),arm(g,k,1)];
const charts=[];
const text=(x,y,label,size=18,color=ink,anchor='start',weight=500)=>
  '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" text-anchor="'+anchor+'" font-weight="'+weight+'">'+label+'</text>';
const line=(x,y,u,v,c=grid,w=1)=>'<path d="M'+x+' '+y+'L'+u+' '+v+'" stroke="'+c+'" stroke-width="'+w+'"/>';
const rect=(x,y,w,h,c,rx=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+c+'"/>';
const dot=(x,y,c,r=6)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
function chart(name,title,sub,body,note,sourceName,legend=true){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 630" width="1120" height="630" role="img" aria-label="'+title+
    '" font-family="Segoe UI, Microsoft YaHei, sans-serif">'+rect(0,0,1120,630,'#fff')+
    text(50,49,sourceName,17,ses,'start',700)+text(1070,49,'STM_01   /   0'+(charts.length+1),17,muted,'end',700)+
    text(50,105,title,34,ink,'start',700)+text(50,148,sub,19,muted)+
    (legend?dot(899,140,ces)+text(914,147,'CES',18,ces,'start',700)+dot(1000,140,ses)+text(1015,147,'SES',18,ses,'start',700):'')+
    body+line(50,560,1070,560)+text(50,600,note,17,muted)+'</svg>';
  charts.push({name,title,svg});
}
function bars(labels,series,scale,steps){
  const x0=224,w=775,top=193,space=324/labels.length;
  let b='';
  for(let j=0;j<=steps;j++) {
    const x=x0+w*j/steps;
    b+=line(x,top,x,518)+text(x,545,f(scale*j/steps),16,muted,'middle');
  }
  labels.forEach((label,i)=>{
    const y=top+space*(i+.5),h=labels.length===2?33:22;
    b+=text(x0-20,y+6,label,19,ink,'end',600);
    series[i].forEach((v,k)=>{
      const length=w*v/scale,cy=y+(k?1:-1)*(h/2+4),color=k?ses:ces;
      b+=rect(x0,cy-h/2,length,h,color,3)+text(x0+length+10,cy+6,f(v),18,color,'start',700);
    });
  });
  return b;
}
const weak=groups[0],avgs=groups.map(g=>pairAvg(g,'stall'));
const diff=avgs[0][0]-avgs[0][1];
const conclusion=Math.abs(diff)<.05?'弱网下两侧平均切换卡顿相同':
  '弱网下，'+(diff>0?'边缘拼接':'客户端交接')+'平均少卡 '+f(Math.abs(diff))+' ms';
chart('01-http',conclusion,'平均切换卡顿（ms）　每种带宽条件 '+n+' 轮配对播放',
  bars(['12 → '+config.weak+' Mbps','恒定 12 Mbps'],avgs,Math.max(3000,Math.ceil(Math.max(...avgs.flat())/500)*500),5),
  '同一段 10 秒赛车视频，HTTP/1.1 回环传输。每次重复使用同一组链路参数，不能据此估计线上收益。','本机实测   /   带宽对照');
const sample=weak[0].rows;
{
  const x=ms=>98+ms/14000*948;
  const max=Math.max(1000,Math.ceil(Math.max(...sample.flatMap(p=>p.trace.map(t=>t.buffer)))/1000)*1000);
  const y=b=>476-b/max*268;
  let b=rect(x(config.change),203,x(14000)-x(config.change),273,'#fdf7ed');
  for(let i=0;i<=4;i++){
    const v=i*max/4;
    b+=line(98,y(v),1046,y(v))+text(84,y(v)+6,f(v),16,muted,'end');
  }
  for(let i=0;i<=14;i+=2)b+=text(x(i*1000),541,i+' s',16,muted,'middle');
  b+=line(x(config.request),203,x(config.request),513,'#9c7850',2)+text(x(config.request),193,'请求降档',16,'#8b5c27','middle');
  sample.forEach((row,j)=>{
    const color=j?ses:ces;
    b+='<polyline fill="none" stroke="'+color+'" stroke-width="3.4" stroke-linejoin="round" points="'+
      row.trace.map(v=>x(v.ms).toFixed(1)+','+y(v.buffer).toFixed(1)).join(' ')+'"/>';
    for(const [a,z] of row.stalls)b+=rect(x(a),486+13*j,x(z)-x(a),8,color);
    b+=dot(x(row.render),y(0),color,6)+text(1030,195+26*j,row.mode+' 首帧 '+(row.render/1000).toFixed(2)+' s',17,color,'end',700);
  });
  chart('02-buffer','相同弱网条件下，缓冲如何耗尽？','第 1 轮连续可播缓冲（ms）　横轴为开始播放后的实际时间',b,
    '浅色区为限速阶段，底部短条为各次停顿，圆点为低档首帧绘制时刻。曲线约每 100 ms 采样。','本机实测   /   播放轨迹');
}
const sets=['weak','cold','good','up'].map(k=>model.run(k));
const sim=sets.map(rows=>model.summary(rows,'stall'));
chart('03-scenarios','回源进一步拉大了弱网降档时的卡顿差距',
  '平均切换卡顿（ms）　每组 100 对，含重试，仅比较双方完成的样本',
  bars(['弱网降档','弱网加回源','充足带宽降档','带宽恢复升档'],sim.map(s=>[s.ces,s.ses]),2500,5),
  '弱网及回源组带宽为 2–5 Mbps，回源额外等待 1,100 ms。两组高带宽场景均无切换卡顿。','V2 仿真   /   四种场景');
{
  const d=sets[0].map(p=>p.ces.stall-p.ses.stall).sort((a,b)=>a-b);
  const y=v=>460-250*v/(Math.ceil(Math.max(...d)/1000)*1000);
  let b='';
  for(let v=0;v<=Math.ceil(Math.max(...d)/1000)*1000;v+=1000)
    b+=line(105,y(v),1050,y(v))+text(91,y(v)+5,f(v),16,muted,'end');
  d.forEach((v,i)=>{
    b+=rect(107+9.4*i,Math.min(y(v),y(0)),7,Math.max(2,Math.abs(y(v)-y(0))),v>0?ses:v<0?ces:'#899aa9');
  });
  b+=text(106,530,'CES 少卡 '+d.filter(v=>v<0).length+' 对',18,ces,'start',700)+
     text(560,530,'持平 '+d.filter(v=>v===0).length+' 对',18,muted,'middle',700)+
     text(1048,530,'SES 少卡 '+d.filter(v=>v>0).length+' 对',18,ses,'end',700);
  chart('04-pairs','平均优势也有例外','弱网降档 100 对样本，按 CES 减 SES 的切换卡顿差（ms）从小到大排序',b,
    '均差 '+f(sim[0].delta)+' ms，配对自助抽样 95% 区间为 '+f(sim[0].lo)+' 至 '+f(sim[0].hi)+' ms。反例 #1032 中，CES 少卡 170 ms。','V2 仿真   /   配对分布',false);
}
function trend(values,labels,limit,color) {
  const y=v=>476-246*v/limit,step=875/(values.length-1);
  let b='';
  for(let v=0;v<=limit;v+=limit/4)b+=line(105,y(v),1050,y(v))+text(91,y(v)+6,f(v),16,muted,'end');
  values.forEach((v,i)=>{
    const x=145+step*i;
    if(i)b+=line(x-step,y(values[i-1]),x,y(v),color,4);
    b+=dot(x,y(v),color,7)+text(x,y(v)-21,f(v),20,color,'middle',700)+text(x,520,labels[i],18,ink,'middle');
  });
  return b;
}
const shares=[20,35,50,65,80];
const schedule=shares.map(share=>model.summary(model.run('weak',100,{share}),'window').ces);
chart('05-share','给旧流分配更多带宽，能否减少交接等待？',
  'CES 平均卡顿（ms）　横轴为并行发送时旧流的带宽份额',trend(schedule,shares.map(v=>v+'%'),2400,ces),
  '旧流份额 20% 时有 2 例未完成。采用首次请求至第 14 秒的固定观察窗，保留全部 100 对样本。','V2 仿真   /   CES 发送调度',false);
const queues=[0,512,128,32].map(queueKB=>model.summary(model.run('weak',100,{queueKB}),'window').ses);
chart('06-queue','限制入队前的积压，缩短新档等待',
  'SES 平均卡顿（ms）　同一组弱网输入，按关键帧入队门限排列',trend(queues,['不限','512 kB','128 kB','32 kB'],800,ses),
  '门限仅在关键帧入队前检查。各组使用 FIFO 队列，观察至第 14 秒。直接发送基线为 '+f(sim[0].ses)+' ms。','V2 仿真   /   SES 发送队列',false);

const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HTTP-FLV · 实测与仿真</title><link rel="icon" href="data:,"><style>
*{box-sizing:border-box}body{margin:0;background:#edf2f5;font:16px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;color:#12253b}
main{width:min(1120px,94%);margin:36px auto}h1{font-size:clamp(25px,4vw,42px);line-height:1.32;margin:10px 0}
h2{margin:32px 0 8px;font-size:23px}strong,a{color:#007b68}a{text-underline-offset:4px}p{margin:9px 0;color:#465e70}
figure{margin:22px 0 36px}svg{display:block;width:100%;height:auto;border:1px solid #d6e1e9;border-radius:12px}
figcaption{display:flex;justify-content:space-between;gap:10px;align-items:center;margin:8px 2px;color:#4e6376;font-size:14px}
button{background:transparent;color:#006954;border:none;cursor:pointer;font:inherit;text-decoration:underline;text-underline-offset:4px}
.scroll{overflow:auto}table{border-spacing:0;width:100%;white-space:nowrap;background:white;font-size:15px;font-variant-numeric:tabular-nums}
td,th{text-align:right;padding:9px 15px;border-bottom:1px solid #e1e8ee}th{background:#14283c;color:#fff}td:first-child,th:first-child{text-align:left}
nav{display:flex;gap:24px;flex-wrap:wrap;margin-top:18px}details{margin:12px 0 35px}summary{cursor:pointer;font-weight:600}
@media print{body{background:#fff}main{width:100%;margin:0}figure{break-inside:avoid}nav,button{display:none}}
</style></head><body><main>
<strong>STM_01　 /　 HTTP-FLV　 /　 实验结果</strong><h1>${conclusion}</h1>
<p>两侧播放同一段视频，客户端都在 4.10 秒请求降档。CES 并行请求新旧流，SES 由边缘在一条响应中拼接。下列实测采用真实 FLV 字节、浏览器解码和画布绘制，带宽与延迟由本机程序控制。</p>
<nav><a href="#live">01　本机实测</a><a href="#raw">逐轮数据</a><a href="#sim">02　仿真对照</a><a href="#policy">03　策略分析</a></nav>
<h2 id="live">01　真实视频的本机回环传输</h2>
<p>两侧各有独立的带宽预算。预缓冲 480 ms，3.60 秒改变带宽，上下行分别延迟 70 ms。每组重复 ${n} 轮，切换卡顿只累计请求到低档首帧绘制之间的缓冲停顿。</p>
${fig(0)}${fig(1)}
<h2 id="raw">逐轮结果</h2><p>表中每组数字均按 CES / SES 排列。耗时含正常播放，接收量含预缓冲和切流后收到的 FLV 响应体，不计 HTTP 头。</p>
<div class="scroll"><table><thead><tr><th>条件与轮次</th><th>卡顿（ms）</th><th>耗时（ms）</th><th>接收（MB）</th><th>切点 PTS（s）</th></tr></thead><tbody>
${groups.map((g,i)=>g.map(r=>row((i?'充足':'弱网')+' · '+r.round,r.rows)).join('')+
 row((i?'充足':'弱网')+' · 均值',[0,1].map(j=>Object.fromEntries(['stall','latency','bytes','cut'].map(k=>[k,arm(g,k,j)]))),true)).join('')}
</tbody></table></div>
<p>浏览器 ${source.browser}，Node.js ${source.node}，平台 ${source.platform}。每轮两侧各绘制 250 帧。结果会受浏览器计时、电脑负载及解码速度影响。</p>
<h2 id="sim">02　V2 离散时间仿真</h2><p>下面四张图单独使用 V2 的合成网络轨迹。它们用于检验不同场景和发送策略，不能与上面的重复实测合并计算平均值。</p>
${fig(2)}${fig(3)}<h2 id="policy">03　V2 策略分析</h2><p>固定一侧的策略，分别改变另一侧的带宽份额或队列门限。两次实验都复用原来的 100 对弱网输入。</p>
${fig(4)}${fig(5)}
</main><script>document.querySelectorAll('button').forEach(b=>b.onclick=()=>{
const svg=b.closest('figure').querySelector('svg').outerHTML;
const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
a.download=b.dataset.file;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
});</script></body></html>`;
function row(label,rows,bold=false){
  const format=(r,k)=>k==='bytes'?(r[k]/1e6).toFixed(3):k==='cut'?(r[k]/1000).toFixed(2):f(r[k]);
  return '<tr'+(bold?' style="font-weight:700;background:#e4f5ef"':'')+'><td>'+label+'</td>'+
    ['stall','latency','bytes','cut'].map(k=>'<td>'+rows.map(r=>format(r,k)).join(' / ')+'</td>').join('')+'</tr>';
}
function fig(i){
  const c=charts[i];
  return '<figure>'+c.svg+'<figcaption>图 '+(i+1)+'　'+(i<2?'本机实测':'V2 仿真')+
    '<button data-file="'+c.name+'.svg">下载 SVG</button></figcaption></figure>';
}
fs.mkdirSync(path.join(root,'figures'),{recursive:true});
for(const c of charts)fs.writeFileSync(path.join(root,'figures',c.name+'.svg'),c.svg+'\n');
fs.writeFileSync(path.join(root,'实测与仿真.html'),html+'\n');
console.log(conclusion,avgs);
