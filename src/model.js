/* Paired HTTP-FLV handoff model. Time and media PTS are in ms, payload in kbit.
 * This file is shared by the standalone page and the command-line experiment.
 * It simulates the switching protocol, not the QUIC congestion controller.
 */
(function (root) {
  'use strict';
  const DT = 10, FRAME = 40, DURATION = 14000, CHANGE = 3600;
  const base = {
    before: 12, after: 2.6, rtt: 140, loss: 2, buffer: 480, fetch: 0,
    gop: 1000, request: 4100, old: 6, next: 1.6, share: 50,
    policy:'share', queueKB:null, // SES only: null=direct, 0=unbounded, >0=key-frame gate
    cacheWindow: 2400, cacheWait: 180, dtsWait: 100, lag: 0, resume: 160, seed: 26,
  };
  const presets = {
    weak:  {...base, label:'弱网降档'},
    good:  {...base, label:'充足带宽', after:14, rtt:30, loss:0.1},
    cold:  {...base, label:'回源延迟', fetch:1100, after:6, rtt:120, loss:1.5},
    up:    {...base, label:'恢复升档', before:2.8, after:12, old:1.6, next:6, rtt:40, loss:0.1}
  };
  function random(seed) {
    let s=seed>>>0;
    return function () {
      s=(Math.imul(s,1664525)+1013904223)>>>0;
      return s/4294967296;
    };
  }
  const ceil=(x,b)=>Math.ceil(x/b)*b;
  const floor=(x,b)=>Math.floor(x/b)*b;
  function network(c) {
    const rng=random(c.seed), cap=[];
    let a=0;
    for (let t=0; t<DURATION; t+=DT) {
      if (t%100===0) a=0.55*a+0.45*(2*rng()-1);
      const rate=t<CHANGE ? c.before : c.after;
      cap.push(rate*(1+0.14*a)*(1-c.loss/100));
    }
    return cap;
  }
  function size(pts,rate,gop) {
    // Key frame = 4 times the mean frame. One GOP carries exactly rate*gop kbit.
    const n=gop/FRAME;
    return rate*FRAME*(pts%gop===0?4:(n-4)/(n-1));
  }
  function simulate(c,mode,trace,detail=true) {
    const ces=mode==='CES', G=c.gop, d=ceil(c.rtt/2,DT);
    const queued=!ces && c.queueKB!=null;
    let queue=0, peak=0, queueAtCut=null, gateMs=0, firstSend=null, spliceAt=null;
    const out=[], events=[], arrivals=[], controls=[], streams=[];
    const add=(t,kind,label)=>{ if(detail)events.push({t,kind,label}); };
    function stream(pts,rate) {
      const s={pts,rate,from:pts,partial:0,received:pts,admit:pts,sent:0,dead:false};
      streams.push(s);
      return s;
    }
    const old=stream(c.buffer,c.old);
    let fresh=null, edgeNew=null, plan=null, serverCut=null, switched=null;
    let head=0, stalls=0, count=0, waiting=false, total=0, dual=0, sentOld=0, sentNew=0;
    let trials=0, canceled=0, retryAt=null, lastAttempt=0, initialStalls=0, lastStalls=0;
    let cacheAt=Infinity, firstCheck=null, n=0, hold=false, session=false;
    let oldStop=Infinity, ignore=0, checkCount=0, latest='稳定播放';
    let cursor=0, ctrl=0, oldFirstKey=null;
    // A CANCEL and its request cross the same uplink. A late CANCEL never
    // changes a subsequent attempt, even if a shared cache fetch continues.
    function cancel(t,msg) {
      msg.cancelAt=t+d;
      controls.push({cancel:msg.id,at:t+d});
      if (fresh) {
        fresh.stop=msg.cancelAt;
        ignore+=fresh.sent;
        fresh=null;
      }
    }
    function admit(s,live) {
      // During SES one FIFO holds old bytes, followed by new bytes. A gate is
      // checked only before a key frame, never in the middle of its GOP.
      while (s.admit<=live) {
        if (s.admit%G===0) {
          if (c.queueKB>0 && queue>=c.queueKB*8) { gateMs+=DT; break; }
          if (session && s===old && s.admit!==oldFirstKey) break;
        }
        queue+=size(s.admit,s.rate,G);
        s.admit+=FRAME;
      }
      peak=Math.max(peak,queue);
    }
    const tell=(t,k,s)=>{ add(t,k,s); latest=s; };
    function request(t) {
      // Latest complete old frame has PTS old.received - FRAME.
      const pos=old.received-FRAME+1;
      trials++; lastAttempt=t; lastStalls=stalls;
      plan={id:trials,pos,boundary:ceil(pos,G),at:t+d};
      controls.push(plan);
      tell(t,'request',ces?(trials>1?'重试 · ':'')+'请求新流，start_pos = '+pos+' ms':'携带会话标识请求切换');
    }
    function send(s,budget,t,live) {
      if (!s || s.dead || budget<=0) return 0;
      let used=0;
      while(s.pts<=live && budget-used>1e-8) {
        // Never cross into a new old GOP without rechecking the edge decision.
        if (!queued && !ces && s===old && session && s.pts%G===0 && s.partial===0 && oldFirstKey!==s.pts) break;
        const z=size(s.pts,s.rate,G);
        const q=Math.min(z-s.partial,budget-used);
        used+=q; s.partial+=q; s.sent+=q;
        if (s.partial+1e-7>=z) {
          arrivals.push({at:t+DT+d,s,pts:s.pts});
          s.partial=0; s.pts+=FRAME;
        }
      }
      return used;
    }
    for(let t=0;t<DURATION;t+=DT) {
      const live=t+c.buffer, newLive=live-c.lag;
      const minKey=ceil(Math.max(0,newLive-c.cacheWindow),G);
      while(cursor<arrivals.length && arrivals[cursor].at<=t) {
        const f=arrivals[cursor++];
        f.s.received=f.pts+FRAME;
        if(f.s===fresh && f.pts===fresh.from) add(t,'key','新流首个关键帧收齐');
      }
      if (t===CHANGE) tell(t,'network','链路切换至 '+c.after+' Mbps');
      if (t===c.request) { initialStalls=stalls; request(t); }
      if (retryAt!==null && old.received>retryAt) {
        retryAt=null; request(t);
      }
      while(ctrl<controls.length && controls[ctrl].at<=t) {
        const msg=controls[ctrl++];
        if(msg.cancel) {
          if(edgeNew?.id===msg.cancel) edgeNew=null;
          add(t,'cancelAck','边缘收到撤销指令 #'+msg.cancel);
          continue;
        }
        cacheAt=Math.min(cacheAt,t+c.fetch);
        if (!ces) session=true;
        if (ces) edgeNew=msg;
        if (t<cacheAt) tell(t,'fetch','缓存未命中，等待回源');
      }
      if (t===cacheAt && c.fetch) tell(t,'cache','目标档位已到达边缘');
      if (ces && edgeNew && !fresh && t>=cacheAt) {
        const arriving=stream(Math.max(edgeNew.boundary,minKey),c.next);
        if (edgeNew.cancelAt!=null) {
          // The client has given up, but the edge has not yet heard about it.
          arriving.stop=edgeNew.cancelAt;
          add(t,'inflight','撤销在途，边缘仍发送已放弃的新流');
        } else {
          fresh=arriving;
          tell(t,'parallel','并行拉流，等待两路关键帧');
        }
        edgeNew=null;
      }
      if (queued && !fresh) admit(old,live);
      const pending=queued?old.admit:old.pts;
      const gated=queued && c.queueKB>0 && queue>=c.queueKB*8;
      if (!ces && session && !fresh && pending%G===0 && (queued || old.partial===0)
          && oldFirstKey!==pending && pending<=live && !gated) {
        // Algorithm 1: the two finite waits only apply at the first old key frame.
        if(firstCheck===null) firstCheck=t;
        const a=Math.max(firstCheck,Math.min(cacheAt,firstCheck+c.cacheWait));
        const ready=t>=cacheAt && newLive>=pending;
        hold=n===0 && !ready && t<a+c.dtsWait;
        if (!hold) {
          checkCount++;
          const match=ready && pending>=minKey;
          const skip=t>=cacheAt && minKey>pending && minKey<=newLive;
          if(match || skip) {
            serverCut=pending;
            fresh=stream(match?pending:minKey,c.next);
            spliceAt=t;
            queueAtCut=queue/8;
            if(!queued) old.dead=true;
            tell(t,'splice',match?'边缘在同一 PTS 拼接新流':'旧帧已过期，向前跳到可用关键帧');
          } else {
            oldFirstKey=pending;
            n++;
            tell(t,'defer','本次未对齐，续发一个旧 GOP');
          }
        } else if(firstCheck===t) tell(t,'wait','首个 GOP 边界，限时等待新流');
      }
      if (ces && !switched && plan && head>=plan.boundary-100 && !(fresh && fresh.received>fresh.from)) {
        // Defer a same-target retry until reception has advanced, avoiding a retry loop.
        cancel(t,plan);
        canceled++;
        retryAt=plan.boundary;
        plan=null;
        tell(t,'abort','新帧未到，撤销请求并续播旧流');
        if(old.received>retryAt) {retryAt=null; request(t);}
      }
      const cut=ces?(plan?plan.boundary:Infinity):(serverCut??Infinity);
      const both=!!fresh && fresh.received>fresh.from && (!ces || old.received>cut);
      const threshold=waiting ? c.resume : DT;
      if(!switched && head>=cut && both && fresh.received-fresh.from>=threshold) {
        switched={t,cut,start:fresh.from,gap:fresh.from-cut+FRAME,
          stall:stalls-initialStalls,attemptStall:stalls-lastStalls,attemptAt:lastAttempt};
        head=fresh.from;
        if (ces) oldStop=t+d;
        tell(t,'render',ces?'新流首帧呈现，发出旧流重置':'新流首帧呈现');
      }
      if(t===oldStop) {old.dead=true; add(t,'reset','边缘停止发送旧流');}
      const playable=switched?fresh.received-head:
        Math.min(old.received,cut)-head+(both?fresh.received-fresh.from:0);
      const paused=playable<threshold;
      if (paused!==waiting) {
        if(paused) count++;
        add(t,paused?'stall':'resume',paused?'可播缓冲耗尽，画面冻结':'可播帧到达，恢复播放');
        waiting=paused;
      }
      const rate=trace[t/DT], budget=rate*DT;
      // Requests reset in flight can still use the link until the edge receives the reset.
      const extra=streams.filter(s=>s.stop && t<s.stop);
      let o=0,j=0,ab=0;
      for (const s of extra) {
        const b=send(s,budget/(extra.length+1),t,newLive);
        ab+=b; ignore+=b;
      }
      const left=budget-ab;
      if(queued) {
        if(fresh) admit(fresh,newLive);
        else if(!hold && !gated) admit(old,live);
        // Do not release new bytes ahead of already admitted old bytes.
        o=send(old,left,t,old.admit-FRAME);
        if(!o && fresh) j=send(fresh,left,t,fresh.admit-FRAME);
        queue=Math.max(0,queue-o-j);
      } else {
        let share=fresh?c.share/100:1;
        if(ces && fresh && c.policy==='key') {
          // A media-aware scheduler, independent of who executes the switch.
          if(fresh.pts===fresh.from) share=0;
          else if(old.pts<=fresh.from) share=1;
        }
        if(!hold) o=send(old,left*share,t,live);
        j=send(fresh,left-o,t,newLive);
        if(!hold) o+=send(old,left-o-j,t,live);
      }
      if(j>0 && firstSend==null) {
        firstSend=t;
        if(queued) add(t,'dequeue','新流首次发送，拼接后等待 '+(t-spliceAt)+' ms');
      }
      if (o>0.000001 && j+ab>0.000001) dual+=DT;
      total+=o+j+ab; sentOld+=o; sentNew+=j+ab;
      if (detail) out.push({t,head,buffer:playable,stall:stalls,paused,dual,
        rate,old:o/DT,next:(j+ab)/DT,used:total,changed:!!switched,latest,
        waiting:hold,attempts:trials,queueKB:queue/8,
        oldEnd:old.pts,newStart:fresh?.from??null,newEnd:fresh?.pts??null,
        switchStall:t<c.request?0:(switched?switched.stall:stalls-initialStalls),
        cut:Number.isFinite(cut)?cut:null});
      if(paused) stalls+=DT; else head+=DT;
    }
    let discarded=ignore;
    if(ces && switched) {
      for (let p=switched.cut;p<old.pts;p+=FRAME) discarded+=size(p,c.old,G);
      if(old.pts>=switched.cut) discarded+=old.partial;
    }
    const s=switched;
    const result={
      mode,success:+!!s,first:+(!!s && trials===1),attempts:trials,aborts:canceled,
      smooth:s?+(s.gap<100):null,gap:s?s.gap:null,render:s?s.t:null,
      latency:s?s.t-c.request:null,stall:s?s.stall:null,attemptStall:s?s.attemptStall:null,
      window:stalls-initialStalls,all:stalls,episodes:count,overlap:dual,waste:discarded/8,
      kb:total/8,oldKB:sentOld/8,nextKB:sentNew/8,checks:checkCount,
      effectiveRTT:d*2,cut:s?.cut??null,start:s?.start??null,
      queueAtCutKB:queueAtCut,peakKB:peak/8,gateMs,spliceAt,firstSend,
      drainMs:spliceAt!=null && firstSend!=null?firstSend-spliceAt:null,
    };
    return {result,events,out};
  }
  function pair(c,detail=true) {
    const trace=network(c);
    return {c,ces:simulate(c,'CES',trace,detail),ses:simulate(c,'SES',trace,detail)};
  }
  function sample(name,i) {
    const c={...presets[name]}, r=random(98765+i*7919), weak=name==='weak'||name==='cold';
    c.after=+(weak?2+3*r():11+6*r()).toFixed(2);
    c.rtt=weak?50+10*Math.floor(16*r()):10+10*Math.floor(4*r());
    c.loss=+(weak?0.5+4.5*r():0.18*r()).toFixed(2);
    c.buffer=40*(8+Math.floor(13*r()));
    c.request=3900+10*Math.floor(81*r());
    c.seed=1000+i;
    return c;
  }
  function run(name,n=100,overrides={}) {
    return Array.from({length:n},(_,i)=>{
      const c={...sample(name,i),...overrides};
      const p=pair(c,false);
      return {c,ces:p.ces.result,ses:p.ses.result};
    });
  }
  function mean(a){return a.length?a.reduce((x,y)=>x+y,0)/a.length:null;}
  function summary(rows,key) {
    const pairs=rows.filter(p=>p.ces[key]!=null && p.ses[key]!=null);
    const ces=mean(pairs.map(p=>p.ces[key])),ses=mean(pairs.map(p=>p.ses[key]));
    if (!pairs.length) return {n:0,ces:null,ses:null,delta:null,lo:null,hi:null};
    const d=pairs.map(p=>p.ces[key]-p.ses[key]), r=random(3829169);
    const scores=Array.from({length:1000},()=>{
      let s=0;
      for(let i=0;i<d.length;i++)s+=d[Math.floor(r()*d.length)];
      return s/d.length;
    }).sort((x,y)=>x-y);
    return {n:d.length,ces,ses,delta:mean(d),lo:scores[24],hi:scores[974]};
  }
  function csv(rows) {
    const cols=['scenario','seed','before','after','rtt','loss','buffer','request','fetch','share','gop','old','next','lag','cacheWindow','cacheWait','dtsWait','resume','policy','queueKB'];
    const keys=Object.keys(rows[0].ces);
    return [cols.concat(keys.map(k=>'CES_'+k),keys.map(k=>'SES_'+k)).join(','),
      ...rows.map(x=>[x.c.label,...cols.slice(1).map(k=>x.c[k]),...keys.map(k=>x.ces[k]),...keys.map(k=>x.ses[k])].join(','))].join('\r\n');
  }
  const studies=[
    {label:'固定均分',params:{share:50}},
    {label:'旧流 80%',params:{share:80}},
    {label:'关键帧优先',params:{policy:'key'}},
    {label:'队列不限',params:{queueKB:0}},
    ...[512,128,32].map(k=>({label:'门限 '+k+' kB',params:{queueKB:k}}))
  ];
  const api={studies,DT,FRAME,DURATION,CHANGE,presets,network,size,pair,run,summary,csv};
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.FLV=api;
})(globalThis);
