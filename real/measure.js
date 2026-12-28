// Automated playback uses the same visible canvas player and fetch paths as the demo.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {once}=require('node:events');
const {createServer,cfg}=require('./server');
const {launch}=require('./browser');
async function main(){
  const n=Number(process.argv[2]||5);
  assert(Number.isInteger(n)&&n>=1&&n<=100,'Usage: node real/measure.js [1..100] [out.json]');
  const dest=path.resolve(process.argv[3]||path.join(__dirname,'../results/http-runs.json'));
  const server=createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  let browser;
  try{
    browser=await launch();
    const page=await browser.newPage({viewport:{width:1360,height:980}});
    page.on('pageerror',err=>console.error(err));
    page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.waitForFunction(()=>typeof window.runPair==='function');
    const out={recorded:new Date().toISOString(),browser:browser.version(),node:process.version,
      platform:process.platform,config:cfg,runs:[]};
    for(let i=1;i<=n;i++)for(const profile of i%2?['weak','control']:['control','weak']){
      const {rows}=await page.evaluate(async p=>{
        document.querySelector('#profile').value=p;
        return window.runPair(p);
      },profile);
      for(const r of rows){
        assert.equal(r.shown,cfg.frames);
        assert.equal(r.streams,r.mode==='CES'?2:1);
        assert(r.request>=cfg.request-5&&r.request<cfg.request+200);
        assert(r.key>=r.request && r.render>=r.key && r.stall<=r.latency+1);
        assert(r.bytes>0 && r.cut%cfg.gop===0);
        assert(r.trace.every((s,j,a)=>!j||(s.head>=a[j-1].head&&s.bytes>=a[j-1].bytes)));
      }
      console.log(profile,i,rows.map(r=>[r.mode,r.cut,r.stall,r.latency,r.bytes,r.all,r.shown]));
      out.runs.push({round:i,profile,rows});
      if(process.env.LAB_PREVIEW && profile==='weak' && i===1)
        await page.screenshot({path:process.env.LAB_PREVIEW,fullPage:true});
    }
    fs.writeFileSync(dest,JSON.stringify(out)+'\n');
    console.log('Wrote '+dest);
  }finally{
    if(browser) await browser.close();
    server.closeAllConnections();server.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
