// Build the offline file and reproducible tables, with Node.js only.
const fs=require('node:fs'), path=require('node:path'),m=require('./src/model');
process.chdir(__dirname);
const read=f=>fs.readFileSync('src/'+f,'utf8');
let html=read('shell.html');
for (const [key,f] of Object.entries({STYLE:'style.css',MODEL:'model.js',APP:'app.js',DRIVE:'drive.js'}))
  html=html.replace('/*'+key+'*/',()=>read(f));
fs.writeFileSync('实验室.html',html);
fs.mkdirSync('results',{recursive:true});
const sets=Object.keys(m.presets), results=sets.map(name=>m.run(name));
const single=sets.map(n=>{
  const p=m.pair(m.presets[n],false);
  return {c:p.c,ces:p.ces.result,ses:p.ses.result};
});
function write(f,s){fs.writeFileSync(path.join('results',f),'\uFEFF'+s);}
write('pairs.csv',m.csv(results.flat()));
write('demos.csv',m.csv(single));
const measures=['stall','attemptStall','window','all','success','first','smooth','latency','waste','overlap'];
const header=['scenario,metric,n,CES,SES,CES_minus_SES,ci025,ci975'];
function stats(name,rows,keys) {
  return keys.map(k=>[name,k,...Object.values(m.summary(rows,k)).map(x=>x==null?'':+x.toFixed(4))].join(','));
}
write('summary.csv',header.concat(results.flatMap((rows,i)=>stats(sets[i],rows,measures))).join('\r\n'));
const sensitivity=[];
for (const share of [20,35,50,65,80])
  sensitivity.push(...stats('share_'+share,m.run('weak',100,{share}),['stall','window','success','overlap']));
for (const cacheWait of [0,80,180,350,600])
  sensitivity.push(...stats('cacheWait_'+cacheWait,m.run('cold',100,{cacheWait}),['stall','window','success','smooth']));
write('sensitivity.csv',header.concat(sensitivity).join('\r\n'));
console.log('Wrote 实验室.html and results/*.csv.');
