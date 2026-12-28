// Fast offline checks: fail if the media, parser or recorded pairs disagree.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const FlvReader=require('./flv');
const {cfg,readTrack}=require('./server');
const recording=require('../results/http-runs.json');
assert.deepEqual(recording.config,cfg);
const hi=readTrack('high'), lo=readTrack('low');
for(const [name,media,target] of [['high',hi,6],['low',lo,1.6]]) {
  const data=fs.readFileSync(path.join(__dirname,'media',name+'.flv'));
  const rate=data.length*8/(cfg.frames*cfg.frame*1000);
  assert(Math.abs(rate-target)<target*.05);
  const received=[];
  const parser=new FlvReader(t=>received.push(t));
  const steps=[1,2,11,853,7001,8192];
  for(let offset=0,i=0;offset<data.length;i++){
    const next=offset+steps[i%steps.length];
    parser.push(data.subarray(offset,next));
    offset=next;
  }
  parser.finish();
  assert.equal(received.length,cfg.frames+1);
  assert.deepEqual(received.shift().raw,media.config);
  received.forEach((f,i)=>{
    assert.deepEqual(f.raw,media.frames[i].raw);
    assert.equal(f.pts,i*cfg.frame);
    assert.equal(f.key,i%25===0);
  });
  assert.throws(()=>new FlvReader(()=>{}).push(new Uint8Array(13)),/header/);
  const incomplete=new FlvReader(()=>{});
  incomplete.push(data.subarray(0,110));
  assert.throws(()=>incomplete.finish(),/Truncated/);
}
const profiles={weak:new Set(),control:new Set()};
for(const {profile,round,rows} of recording.runs){
  assert(!profiles[profile].has(round));
  profiles[profile].add(round);
  assert.deepEqual(rows.map(r=>r.mode),['CES','SES']);
  for(const r of rows){
    assert.equal(r.profile,profile);
    assert.equal(r.shown,cfg.frames);
    assert(r.decoded>=cfg.frames);
    assert.equal(r.streams,r.mode==='CES'?2:1);
    assert.equal(r.cut%cfg.gop,0);
    assert(r.request<=r.key&&r.key<=r.render);
    assert(Math.abs(r.latency-(r.render-r.request))<=1);
    const sum=r.stalls.reduce((total,[a,b])=>total+Math.max(0,Math.min(r.render,b)-Math.max(a,r.request)),0);
    assert(Math.abs(sum-r.stall)<=r.stalls.length+1);
    assert.equal(r.trace.at(-1).head,cfg.frames*cfg.frame);
    assert.equal(r.trace.at(-1).bytes,r.bytes);
    assert(r.trace.every((t,i,a)=>t.buffer>=0&&(!i||t.ms>=a[i-1].ms&&t.head>=a[i-1].head&&t.bytes>=a[i-1].bytes)));
    const base=hi.init.length+hi.frames.filter(f=>f.pts<r.cut).reduce((s,f)=>s+f.raw.length,0)
      +lo.config.length+lo.frames.filter(f=>f.pts>=r.cut).reduce((s,f)=>s+f.raw.length,0);
    // SES sends exactly the two relevant GOP ranges plus two AVC headers.
    // CES additionally receives a second FLV header and at least the old boundary key.
    if(r.mode==='SES')assert.equal(r.bytes,base);
    else assert(r.bytes>=base+13+hi.frames[r.cut/cfg.frame].raw.length);
  }
}
assert(profiles.weak.size>0);
assert.deepEqual(profiles.weak,profiles.control);
console.log('PASS: aligned FLVs, fragmented demux, invalid/truncated input, byte counts and '+recording.runs.length+' recorded HTTP pairs.');
