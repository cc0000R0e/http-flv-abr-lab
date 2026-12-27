// Original procedural race feed. Only presentation time drives the camera.
const drawDrive = (() => {
  const W=1080, H=440, Y=237;
  let ctx;
  function layer(w,h) {
    const c=document.createElement('canvas'); c.width=w; c.height=h;
    ctx=c.getContext('2d'); return c;
  }
  let seed=3829;
  function rng(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  function rect(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(x,y,w,h);}
  function gradient(y,h,...a) {
    const g=ctx.createLinearGradient(0,y,0,y+h);
    a.forEach((v,i)=>g.addColorStop(i/(a.length-1),v)); return g;
  }
  function glow(x,y,w,h,col) {
    ctx.save(); ctx.translate(x,y);ctx.scale(w,h);
    const g=ctx.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');
    rect(-1,-1,2,2,g);ctx.restore();
  }
  function polygon(c,...p){
    ctx.beginPath();ctx.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1]);
    ctx.closePath();ctx.fillStyle=c;ctx.fill();
  }
  function line(c,w,...p){
    ctx.beginPath();ctx.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1]);
    ctx.lineWidth=w;ctx.strokeStyle=c;ctx.stroke();
  }
  const sky=layer(W,H);
  rect(0,0,W,Y+1,gradient(0,Y,'#071332','#233276','#8249a8','#f56097','#ffae75'));
  glow(545,161,365,213,'#ff606dbb');
  for(let i=0;i<480;i++){
    let x=rng()*W,y=rng()*160,l=rng()*1.65;
    rect(x,y,l,l,'#f8fcff99'); if(l>1.62)glow(x,y,6,6,'#9fe6ffbb');
  }
  for(let i=0;i<90;i++){
    let x=rng()*W,y=26+rng()*148;
    polygon(i%3?'#ffabba30':'#47186525',x,y,x+80*rng()+4,y+0.5,x+140*rng(),y+2,x-20,y+2);
  }
  glow(540,145,190,186,'#ff9844ec');
  ctx.save();ctx.beginPath();ctx.arc(540,149,100,0,Math.PI*2);ctx.clip();
  let sun=gradient(47,165,'#fffaba','#ffcb68','#ff795a','#ff336c','#ff3698');
  rect(430,45,222,75,sun);
  for(let y=121,i=0;y<245;i++,y+=12) rect(430,y,220,11-i*0.89,sun);
  ctx.restore();
  for(let k=0;k<3;k++){
    const color=['#9951a4','#713685','#4e2877'][k];
    let bx=0,by=140;
    for(let x=0;x<=W+30;x+=10+rng()*25){
      const y=220-Math.abs(x-540)*0.19+35*Math.sin(x/60+k)*Math.min(1,Math.abs(x-540)/120)+rng()*27+k*18-32;
      polygon(color,bx,by,x,y,x,241,bx,241);
      if(y<by)polygon('#ff919938',x,y,bx,by,bx+4,by+16);
      bx=x;by=y;
    }
  }
  function city(x,base,w,h,k,side) {
    const top=base-h, dx=side?w*0.68:w*0.29, col=['#723b8d','#351e67','#101a45','#07132f'][k];
    rect(x,top,w,h,col);
    rect(x+dx,top,side?w-dx:-dx,h,'#25336d88');
    const light=rng()>.4?'#42dfff':'#fb5faf';
    if(rng()>.72){
      rect(x+w*.2,top-h*.065,w*.5,h*.07,col);rect(x+w*.4,top-h*.2,1,h*.2,col);
      rect(x+w*.4,top-h*.2,1.5,2,'#ffc6d5');
    }
    if(k>0){
      line(light+'aa',1,x,top,x+w,top);rect(x+dx,top,1,h,light+'55');
      if(w>22 && rng()>.3){rect(x+w*.12,top+5,2,h*.54,light);glow(x+w*.12,top+h*.25,14,h*.5,light+'88');}
    }
    const sx=Math.max(3,w/8);
    for(let i=2;i<w-2;i+=sx)for(let j=4;j<h-2;j+=3+k*1.2) {
      if (rng()>.65)rect(x+i,top+j,sx*.53,1.3,rng()>.87?'#ffbd9588':light+(rng()>.45?'8a':'45'));
    }
    if(k>=2 && w>30 && rng()>.63) {
      let a=x+w*.2,b=top+h*.21;
      rect(a,b,w*.6,7,light+'aa');rect(a+2,b+2,w*.4,1,'#ffffff');
    }
  }
  for(let k=0;k<4;k++){
    for(let x=0;x<W;){
      let r=Math.abs(x-540)/540, w=(8+rng()*26)*(0.4+k*.42);
      if (r>.07+k*.15)city(x,240,w,13+Math.pow(r,1.55)*(80+rng()*160)*(0.5+k*.32),k,x<540);
      x+=w+1+rng()*4;
    }
  }
  glow(538,223,236,70,'#ff7487ee');
  glow(540,238,115,30,'#ffce96ce');
  for(let i=0;i<17000;i++) rect(rng()*W,rng()*Y,1,1,'#fff8e714');
  const car=layer(440,216);
  ctx.translate(220,0);
  glow(0,156,212,48,'#030520ff');glow(0,155,179,23,'#000007ff');
  glow(0,163,155,22,'#0accfbd0');glow(0,170,170,32,'#1453ff99');
  // Rear silhouette, wheel wells, glass, deck, and paired tail lamps.
  for(let side of [-1,1]){
    ctx.save();ctx.scale(side,1);
    polygon('#050419',104,105,166,106,164,159,157,166,118,166,115,152);
    polygon('#4c396f',112,61,132,55,151,56,149,64,125,66,119,73);
    line('#9af6ff',1.5,125,57,151,56);
    ctx.restore();
  }
  polygon('#141033',-166,127,-175,93,-164,77,-120,64,-83,28,-53,23,53,23,83,28,120,64,164,77,175,93,166,127,153,151,-153,151);
  polygon(gradient(22,55,'#ffe2ff','#bb7fd7','#55348a','#211e54'),-139,75,-85,28,-53,22,53,22,85,28,139,75);
  polygon(gradient(30,47,'#0f1240','#3d2862','#8d5496'),-111,65,-74,31,-52,29,52,29,74,31,111,65);
  for (let y=37;y<65;y+=6) line('#100c2ebb',2,-y-35,y,y+35,y);
  polygon(gradient(62,37,'#975bba','#df85b4','#37264e','#171539'),-172,91,-162,76,-108,62,108,62,162,76,172,91,125,99,-125,99);
  polygon('#100c26',-175,96,-151,86,151,86,175,96,159,116,86,122,-86,122,-159,116);
  polygon(gradient(112,43,'#533379','#101129','#121429'),-167,116,-79,122,79,122,167,116,157,139,132,149,-132,149,-157,139);
  polygon('#050717',-150,140,-87,127,87,127,150,140,119,153,-119,153);
  for(let side of [-1,1]) {
    ctx.save();ctx.scale(side,1);
    line(side===1?'#4ef7ff':'#f590fd',3,48,23,83,28,124,65,163,77,174,95,167,120,156,140);
    polygon('#564399',119,64,165,78,172,91,148,84,55,79);
    polygon('#0c0924',118,78,125,56,133,56,130,80);
    line('#b58ab7',1.5,30,74,154,82,172,91);
    line('#ff2258',8,23,97,145,93,156,95,146,106,70,108);
    ctx.shadowBlur=13;ctx.shadowColor='#ff0044';
    line('#ff295d',6,23,97,145,93,156,95,146,106,70,108);
    line('#fff6e9',2.6,23,96,145,92,156,94,146,105,70,107);
    ctx.shadowBlur=0;
    for(let i=0;i<6;i++)line('#ff85a0',1,96+i*8,99,92+i*8,103);
    line('#65b7ff',1.5,156,130,151,137,79,149);
    for(let i=0;i<5;i++)polygon('#423066',34+i*9,135,36+i*9,135,44+i*9,153,39+i*9,153);
    rect(95,135,41,9,'#8588bb');rect(97,137,37,5,'#06041c');
    glow(108,101,102,28,'#ff154690');glow(126,98,92,4,'#ff909799');
    ctx.restore();
  }
  polygon('#100f2e',-167,51,-155,47,155,47,167,51,164,58,143,57,138,54,-138,54,-143,57,-164,58);
  line('#ddadff',1.6,-166,50,-153,47,153,47,166,50);
  rect(-27,116,54,16,'#b2ccff');rect(-26,117,52,14,'#171432');
  ctx.textAlign='center';ctx.font='bold 11px Consolas,monospace';ctx.fillStyle='#fff';ctx.fillText('FLV-01',0,128);
  polygon('#ffecdf',-10,97,0,99,10,97,0,104);
  const path=layer(W,H);
  const road=gradient(Y,H-Y,'#ff84a7','#542958','#17204c','#101431','#090c20');
  let sparks=Array.from({length:470},()=>[rng(),rng()*2-1,rng()]);
  function frame(t) {
    ctx=path.getContext('2d');
    ctx.drawImage(sky,0,0); rect(0,Y,W,H-Y,road);
    const sway=Math.sin(t*.96)*42+Math.sin(t*1.81)*24;
    const center=y=>540+sway*(y/200)**1.25;
    const pos=(x,y)=>center(y)+x*(y*2.69+4);
    function ribbon(x,x2,a,b,c) {
      polygon(c,pos(x,a),Y+a,pos(x2,a),Y+a,pos(x2,b),Y+b,pos(x,b),Y+b);
    }
    for(let s of [-1,1]){
      ribbon(s*.95,s*4,0,208,'#172453');
      ribbon(s*.96,s*1.08,0,208,s<0?'#f83f9a':'#16b6eb');
      ribbon(s*.94,s*.95,0,208,'#fff3e8');
      ribbon(s*.86,s*.875,0,208,'#7081ba');
      ribbon(s*.31,s*.32,0,208,'#b799bf70');
      glow(540+s*392,369,226,122,(s===1?'#16caff4f':'#fc10794f'));
      for(let j=0;j<5;j++) {
        const h=Y-4-j*4, w=540+s*573;
        line('#101539',9,540,h+2,w,Y+105-j*24);
        line(j%2?'#ccccff':s>0?'#23ecff':'#ff388a',j%2?1.4:3,540,h+3,w,Y+99-j*24);
      }
    }
    // 1/z projection of lane stripes and light poles at fixed world intervals.
    for (let i=26;i>=0;i--) {
      let z=i+1-(t*2.55%1), y=101/z, m=101/(z+.38);
      for(let s of [-1,1]){
        ribbon(s*.3,s*.33,m,y,'#e5d9ff');
        ribbon(s*.875,s*.93,m,y,'#f7ddfb');
        if(y>180) continue;
        const x=pos(s*1.04,y),h=y*1.97, col=s<0?'#ff509e':'#4cedff';
        line('#0c1735',Math.max(1,y*.072),x,Y+y*.62,x,Y+y*.62-h,x-s*y*.37,Y+y*.62-h-y*.12);
        line(col,Math.max(1,y*.014),x-s*y*.02,Y+y*.56,x-s*y*.02,Y+y*.65-h);
        line('#fff4fc',Math.max(1,y*.044),x,Y+y*.63-h,x-s*y*.36,Y+y*.5-h);
        glow(x-s*y*.25,Y+y*.56-h,y*.54,y*.35,col+'e8');
      }
    }
    for(const [f,x,r] of sparks){
      const y=13/((f-t*.20%1+1)%1+.055);
      line(r>.5?'#bbacfd30':'#ff95b327',0.8,pos(x,y),Y+y,pos(x,y+y*r*.25),Y+y+y*r*.25);
    }
    let carX=540+sway*.6+Math.sin(t*2.02)*51;
    for(let s of [-1,1])glow(carX+83*s,399,60,69,'#ff1c624f');
    ctx.save();ctx.translate(carX,251+Math.sin(t*17)*.86);
    ctx.rotate(.009*Math.cos(t*1.38));ctx.scale(.86,.86);
    ctx.drawImage(car,-220,0);ctx.restore();
    rect(0,372,W,68,gradient(372,68,'#03081700','#02081994'));
  }
  let prior=-1;
  return (canvas,ms)=>{
    let pts=Math.floor(ms/40)*40;
    if (canvas._at===pts) return;
    if(prior!==pts){frame(pts/1000);prior=pts;}
    canvas.getContext('2d').drawImage(path,0,0,canvas.width,canvas.height);
    canvas._at=pts;
  };
})();
