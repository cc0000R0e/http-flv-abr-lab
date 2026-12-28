/* Optional rebuild. Normal playback needs neither Playwright nor FFmpeg. */
const {launch}=require('./browser');
const {spawn}=require('node:child_process');
const fs=require('node:fs'), path=require('node:path');
const {once}=require('node:events');
const media=path.join(__dirname,'media');
const frames=250;
async function main(){
  const browser=await launch();
  try {
    const page=await browser.newPage();
    await page.setContent('<canvas width="864" height="352"></canvas>');
    await page.addScriptTag({path:path.join(__dirname,'../src/drive.js')});
    fs.mkdirSync(media,{recursive:true});
    const output=(name,rate)=>[
      '-map','0:v','-an','-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast',
      '-tune','zerolatency','-profile:v','high','-bf','0','-g','25','-keyint_min','25',
      '-sc_threshold','0','-b:v',rate+'k','-maxrate',rate+'k','-minrate',rate+'k',
      '-bufsize',(rate/2)+'k','-x264-params','nal-hrd=cbr:force-cfr=1:open-gop=0',
      '-flvflags','no_duration_filesize','-f','flv',path.join(media,name+'.flv')
    ];
    const ff=spawn(process.env.FFMPEG||'ffmpeg',[
      '-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','25',
      '-vcodec','png','-i','pipe:0',...output('high',6000),...output('low',1600)
    ],{stdio:['pipe','ignore','inherit'],windowsHide:true});
    const done=once(ff,'close');
    ff.stdin.on('error',e=>console.error(e.message));
    for(let i=0;i<frames;i++){
      const png=await page.evaluate(ms=>{
        const c=document.querySelector('canvas');
        drawDrive(c,ms);
        return c.toDataURL().split(',')[1];
      },i*40);
      if(ff.stdin.destroyed) throw Error('FFmpeg stopped before all frames were encoded');
      if(!ff.stdin.write(Buffer.from(png,'base64'))) await once(ff.stdin,'drain');
    }
    ff.stdin.end();
    if((await done)[0]!==0) throw Error('Encoding failed');
    const poster=spawn(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y',
      '-i',path.join(media,'high.flv'),'-frames:v','1','-q:v','3',path.join(media,'poster.jpg')],
      {stdio:'inherit',windowsHide:true});
    if((await once(poster,'close'))[0]!==0)throw Error('Poster extraction failed');
    console.log('Encoded 250 aligned frames per rendition.');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
