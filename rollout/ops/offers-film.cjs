// Rebuild after changing the offer catalogue. Uses @napi-rs/canvas, a local
// Chinese font and FFmpeg/libx264. No network, audio, templates or external footage.
const {createCanvas,loadImage,GlobalFonts}=require('@napi-rs/canvas');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const path=require('node:path');
const {existsSync,writeFileSync}=require('node:fs');
const art=path.join(__dirname,'../offers/art');
const frameRate=20,W=1280,H=720;
const face=process.env.CJK_FONT_FAMILY||'Microsoft YaHei';
if(process.env.CJK_FONT_PATH)GlobalFonts.registerFromPath(process.env.CJK_FONT_PATH,face);
if(!GlobalFonts.has(face))throw Error('Set CJK_FONT_PATH and CJK_FONT_FAMILY');
const canvas=createCanvas(W,H),ctx=canvas.getContext('2d'),bg=createCanvas(W,H);
const gold='#ffdb9d',light='#fff9e9',sage='#c1dacb',mid='#234e3e',dark='#102e26';
const clamp=t=>Math.min(1,Math.max(0,t));
const ease=t=>1-(1-clamp(t))**3;
function text(str,x,y,size,col=light,bold=false,max=0){
 ctx.font=(bold?'bold ':'')+size+'px "'+face+'"';ctx.fillStyle=col;
 ctx.textBaseline='middle';
 if(max&&ctx.measureText(str).width>max+1)throw Error('Caption exceeds frame: '+str);
 ctx.fillText(str,x,y)
}
function round(x,y,w,h,r,col){
 ctx.fillStyle=col;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()
}
function appear(t,from,f){
 const v=ease((t-from)/.45);
 if(v<=0)return;
 ctx.save();ctx.globalAlpha=v;ctx.translate(0,(1-v)*13);f();ctx.restore()
}
function tick(x,y,v){
 ctx.save();ctx.translate(x,y);ctx.strokeStyle=gold;ctx.lineWidth=3.5;ctx.lineCap='round';ctx.lineJoin='round';
 ctx.beginPath();ctx.moveTo(-9,0);ctx.lineTo(-9+7*clamp(v*3),7*clamp(v*3));if(v>1/3)ctx.lineTo(-2+14*clamp((v-1/3)*1.5),7-16*clamp((v-1/3)*1.5));
 ctx.stroke();ctx.restore()
}
function backdrop(img){
 const c=bg.getContext('2d');c.fillStyle=dark;c.fillRect(0,0,W,H);
 // Locked landscape shot for each chapter. All motion is drawn in the task demo.
 c.drawImage(img,192,0,1280,720);
 let g=c.createLinearGradient(330,0,934,0);
 g.addColorStop(0,dark);g.addColorStop(.35,dark);g.addColorStop(.58,'#102e26d4');g.addColorStop(.85,'#102e2630');g.addColorStop(1,'#102e2600');
 c.fillStyle=g;c.fillRect(0,0,W,H);
 g=c.createLinearGradient(0,460,0,720);g.addColorStop(0,'#102e2600');g.addColorStop(1,'#081d17ce');c.fillStyle=g;c.fillRect(0,460,W,260)
}
function scene(i,t,offers){
 const p=offers[['quick','office','pair','code','help','study'][i]];
 const list=i===4?[['资料包 / 单题答疑','skills',' 起'],['API 接入','api'],['一对一实操教学','lesson']]:i===5?[['部署定时任务','clock'],['ChatGPT 一条龙','gpt'],['Claude 先核对授权','claude']]:null;
 const names=['已有账号，想尽快用上','想自己做出一份文件','常用两款软件','想改一个小项目','已经安装，只补一项','需要持续运行或账号协助'];
 const subtitles=['MyAgents 或 OpenCode，任选一款','合表、改文档、做 PPT，任选一项','含 1 个月 OpenCode Go 订阅','安装 OpenCode 和开发环境','接工具、学操作或排查问题','先核对设备、地区与订阅条件'];
 const notes=['一台电脑 · 3 天原配置答疑 · 用量另付','带你做一遍，换份资料自己再做一次','共享额度，设有 5 小时、周和月限制','在示例项目里练习，含 7 天原配置答疑','原套餐答疑期内，原范围不重复收费','选好套餐，提交意向时间，等客服确认'];
 ctx.drawImage(bg,0,0);
 text('喵喵屋   /   AI 安装与教学',61,62,24,sage);
 text('0'+(i+1)+'  /  06',480,63,24,gold,true);
 text(names[i],60,136,31,gold,false,605);
 text(p?.name||(i===4?'单项服务':'高阶套餐'),56,216,66,light,true);
 if(p)text(p.fee,380,219,58,gold,true);
 text(subtitles[i],60,295,30,light,false,618);
 if(i===0){
  const prompt='帮我列出今天的任务';
  appear(t,.25,()=>{round(117,358,446,68,19,'#f8e2b9');text(prompt.slice(0,Math.floor(11*ease((t-.25)/1.7))),145,392,29,dark,true)});
  appear(t,1.77,()=>{
   round(60,446,446,68,19,mid);
   if(t<2.4){for(let k=0;k<3;k++)round(91+k*19,476+Math.sin(t*11+k)*4,10,10,5,gold)}
   else{text('1. 整理资料    2. 汇总表格',85,480,27,light,false,410)}
  });
 }else if(i===1){
  for(let n=0;n<2;n++)appear(t,.20+n*.4,()=>{
   round(60,355+n*86,214,70,13,mid);text(n?'表 B    18 件':'表 A    12 件',82,389+n*86,27,light)
  });
  appear(t,1.15,()=>{text('→',285,432,42,sage);round(345,355,217,156,13,'#f6e8c9');text('合并汇总',390,395,30,dark,true);text(Math.round(30*ease((t-1.2)/1.2))+' 件',399,460,36,dark,true)})
 }else if(i===2){
  for(let n=0;n<2;n++)appear(t,.20+n*.5,()=>{
   round(60,356+n*86,460,69,13,mid);text(n?'MyAgents':'OpenCode',82,390+n*86,29,light,true);
   const v=ease((t-.8-n*.72)/.7);
   round(276,385+n*86,149,10,5,'#0c2a20');if(v)round(276,385+n*86,149*v,10,5,gold);
   tick(470,390+n*86,ease((t-1.43-n*.72)/.5))
  });
 }else if(i===3){
  round(60,355,520,155,15,'#09241c');
  const edit=t>1.2&&t<3.7;
  text('按钮颜色',86,397,25,sage);text(edit?'暖黄':'松绿',89,456,33,light,true);
  const v=clamp((t-1.2)/.35)-clamp((t-3.7)/.35);
  round(285,379,262,103,13,mid);ctx.globalAlpha=v;round(285,379,262,103,13,gold);ctx.globalAlpha=1;
  text('查看作品',350,431,32,edit?dark:light,true);
  appear(t,.1,()=>text(t<1.2?'运行项目':t<2.6?'修改样式':t<3.7?'检查效果':'撤回改动',60,553,25,gold))
 }else{
  for(const [j,[label,key,suffix]] of list.entries())appear(t,.05+j*.45,()=>{
   const y=371+70*j;
   round(60,y-28,544,59,11,mid);
   text(label,79,y,26,light,false,284);
   const amount=suffix?'¥'+offers[key].amount+suffix:offers[key].fee;
   text(amount,355,y,26,gold,true,242)
  })
 }
 appear(t,.75,()=>text(notes[i],60,613,27,sage,false,650));
 text('rgai.waaogg.cn',995,611,26,light,true);
 for(let n=0;n<6;n++){
  const x=60+n*194;
  round(x,666,178,5,2.5,'#edeed34a');
  const v=n<i?1:n===i?clamp(t/(i===5?7:5)):0;
  if(v>.01)round(x,666,178*v,5,2.5,gold)
 }
}
async function main(){
 const {items}=await import('../inbox/offers.mjs');
 const media=await Promise.all(['quick','office','pair','code','help','study'].map(n=>loadImage(path.join(art,n+'.webp'))));
 const frames=process.env.OFFER_FRAMES;
 if(frames){
  for(const [i,img] of media.entries()){
   backdrop(img);scene(i,3.3,items);writeFileSync(path.join(frames,'chapter-'+i+'.png'),canvas.toBuffer('image/png'))
  }
  return
 }
 const encode=spawn(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pixel_format','rgba','-video_size','1280x720','-framerate',String(frameRate),'-i','pipe:0','-an','-c:v','libx264','-threads','4','-crf','20','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',path.join(art,'intro.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
 const done=once(encode,'exit');
 try{
  for(const [i,img] of media.entries()){
   backdrop(img);
   for(let n=0;n<(i===5?7:5)*frameRate;n++){
    scene(i,n/frameRate,items);
    if(!encode.stdin.write(canvas.data()))await once(encode.stdin,'drain')
   }
  }
 }finally{encode.stdin.end()}
 const [code]=await done;if(code)throw Error('ffmpeg failed: '+code);
 console.log('Wrote 32 s MP4. Six chapters.')
}
main().catch(e=>{console.error(e);process.exitCode=1});
