'use strict';
const assert=require('node:assert/strict'), m=require('./src/model');
const base=m.presets.weak;
const eq=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' != '+b);
for(const g of [400,600,800,1000,1200,1400,1600,1800,2000]){
  for(const rate of [6,1.6]){
    let kbits=0;
    for(let p=0;p<g;p+=m.FRAME) kbits+=m.size(p,rate,g);
    eq(kbits,g*rate);
  }
}
function verify(config){
  const {ces,ses}=m.pair(config);
  assert.equal(ses.result.overlap,0);
  for(const a of [ces,ses]){
    let last=-1,stalls=0,sent=0,dual=0,headGap=0;
    const r=a.result;
    assert.equal(a.out.length,m.DURATION/m.DT);
    for(let i=0;i<a.out.length;i++){
      const x=a.out[i];
      assert.equal(x.t,i*m.DT);
      assert.equal(x.rate,ces.out[i].rate);
      assert(x.old>=0 && x.next>=0 && x.old+x.next<=x.rate+1e-8);
      assert(x.head>=last && x.buffer>=0);
      if(i){
        // A resume can jump forward exactly once, to an unexpired cache key.
        const jump=x.head-last-(a.out[i-1].paused?0:m.DT);
        if(jump)assert.equal(x.t,r.render);
        headGap+=jump;
      }
      last=x.head;
      if(x.t<config.request) assert.equal(x.head,ces.out[i].head);
      assert.equal(stalls,x.stall);
      if(x.paused)stalls+=m.DT;
      if(x.old>1e-7 && x.next>1e-7)dual+=m.DT;
      sent+=(x.old+x.next)*m.DT;
    }
    eq(r.kb,sent/8);eq(r.kb,r.oldKB+r.nextKB);eq(dual,r.overlap);
    assert(r.waste>=0 && r.waste<=r.kb+1e-5);
    assert.equal(r.all,stalls);
    assert.equal(r.window,stalls-a.out[config.request/m.DT].stall);
    assert.equal(r.attempts,a.events.filter(e=>e.kind==='request').length);
    if(r.success){
      const x=a.out[r.render/m.DT];
      assert(x.changed && !x.paused);
      assert.equal(x.head%config.gop,0);
      assert.equal(r.stall,x.stall-a.out[config.request/m.DT].stall);
      assert(r.stall>=r.attemptStall && r.stall<=r.latency);
      assert.equal(r.gap,m.FRAME+headGap);
      assert.equal(r.smooth,+(r.gap<100));
    }else assert.equal(r.stall,null);
  }
}
for(const c of Object.values(m.presets))verify(c);
for(const n of Object.keys(m.presets)){
  const rows=m.run(n);
  for(const row of rows)verify(row.c);
  assert.deepEqual(m.summary(rows,'stall'),m.summary(m.run(n),'stall'));
}
const ex=m.pair(base);
assert(ex.ces.result.stall>ex.ses.result.stall);
assert(ex.ces.result.waste>0);
assert.equal(ex.ses.result.waste,0);
assert(ex.ces.events.find(e=>e.kind==='key').t<ex.ces.result.render);
assert.equal(m.pair(m.presets.good).ces.result.all,0);
const cold=m.pair(m.presets.cold);
assert(cold.ses.result.checks>1 && cold.ces.result.aborts>0);
assert(cold.ces.result.stall<cold.ses.result.stall);
const noSwitch=m.pair({...base,fetch:20000});
assert.equal(noSwitch.ses.result.success,0);
assert.equal(noSwitch.ces.result.success,0);
for(const buffer of [240,1200])for(const gop of [400,2000])
  for(const share of [20,80])for(const after of [1.6,18])
    verify({...base,buffer,gop,share,after,fetch:2400,loss:5,rtt:300});
const fallback=m.pair({...base,cacheWindow:400});
assert(fallback.ses.result.gap>=100);
assert.equal(fallback.ses.result.smooth,0);
console.log('PASS: GOP payload, 400 paired runs, reproducibility, common trace, link budget, playback, rebuffering, concurrency, retry, fallback, censoring and edge cases.');
