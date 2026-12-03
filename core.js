(function(root){
'use strict';
const VERSION='M1-R4';
const Review=root.M1Review||(typeof require==='function'?require('./review.js'):null);
const manualKeys=[
['K01','入职日期'],['K02','解除日期'],['K03','不是因为业绩'],['K04','部门撤销'],['K05','没有同意调岗'],['K06','没有签过调岗文件'],['K07','月工资金额'],['K08','补偿月数'],['K09','补偿金额'],['K10','代通知金不给'],['K11','打款期限'],['K12','我可以保证'],['K13','书面通知期限'],['K14','不签协议'],['K15','说话人区分（人工记录）'],['K16','重叠发言（人工记录）']];
const text=x=>typeof x==='string'?x:'';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
function timed(s){return finite(s.start_ms)&&finite(s.end_ms)&&s.start_ms>=0&&s.end_ms>s.start_ms;}
function formatTime(ms){if(!finite(ms)||ms<0)return '时间待核';const t=Math.floor(ms/1000);return Math.floor(t/60)+'分'+String(t%60)+'秒';}
function numberMatch(sentence,n){
 const cleaned=String(sentence).replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1');
 return new RegExp('(^|[^0-9.,+\\-])'+String(n)+'(?![0-9.,])').test(cleaned);
}
function hints(sentence,opts){return Review.assess(sentence,opts).hints;}
function review(sentence,opts){return Review.assess(sentence,opts);}
function classifyContext(t){
 if(/不是不|并不是|不是说|不代表|不能保证|不可以保证|无法保证/.test(t))return '否定或转折，请结合整句回听';
 if(/不|没有|没|未/.test(t))return '含否定表达，请回听';
 return '需人工判断';
}
function parseClock(t){
 const m=String(t).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{3})$/);
 if(!m||Number(m[2])>=60||Number(m[3])>=60)throw Error('时间格式无法识别，请检查结果文件。');
 return ((Number(m[1]||0)*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]);
}
function subtitles(raw){
 const lines=raw.replace(/\r/g,'').split('\n'), arr=[];
 for(let i=0;i<lines.length;i++){
  if(!lines[i].includes('-->'))continue;
  const m=lines[i].match(/^(\S+)\s*-->\s*(\S+)/);
  if(!m)throw Error('字幕时间格式有误。');
  const start_ms=parseClock(m[1]), end_ms=parseClock(m[2]);let parts=[];
  while(++i<lines.length&&lines[i].trim())parts.push(lines[i]);
  let t=parts.join('\n');let speaker=null;
  const voice=t.match(/^<v\s+([^>]+)>([\s\S]*?)(?:<\/v>)?$/);
  if(voice){speaker=voice[1];t=voice[2].replace(/<\/v>$/,'');}
  arr.push({start_ms,end_ms,speaker,text:t});
 }
 if(!arr.length)throw Error('没有读到字幕内容。');
 return arr;
}
function normalizeSegments(rows,durationMs){
 if(!Array.isArray(rows)||!rows.length||rows.length>20000)throw Error('结果为空或句子过多，未替换已有文字。');
 const map=new Map();
 return rows.map((s,i)=>{
  if(!s||typeof s!=='object'||!text(s.text).trim()||s.text.length>30000)throw Error('第'+(i+1)+'句文字无效。');
  const v={start_ms:s.start_ms,end_ms:s.end_ms};
  const valid=timed(v)&&(!finite(durationMs)||v.end_ms<=durationMs+2000);
  const sp=s.speaker===null||s.speaker===undefined||s.speaker==='?'?'':String(s.speaker).trim().slice(0,100);
  if(sp&&!map.has(sp))map.set(sp,map.size+1);
  return {id:'s'+i,start_ms:valid?s.start_ms:null,end_ms:valid?s.end_ms:null,
   timing_issue:valid?null:'缺少或无效的分句时间',source_timing:{start_ms:s.start_ms??null,end_ms:s.end_ms??null},
   speaker:sp?s.speaker:null,speaker_label:sp?'说话人'+map.get(sp):'说话人待核',
   text:s.text,original_text:s.text,heard:false,edits:[],hints:hints(s.text),context_hint:classifyContext(s.text)};
 });
}
function parseResult(raw,filename,durationMs){
 if(typeof raw!=='string'||raw.length>8*1024*1024)throw Error('结果文件太大或无法读取。');
 raw=raw.replace(/^\uFEFF/,'');if(!raw.trim())throw Error('结果文件没有文字。');
 let rows, origin='文本文件', declared='SUCCESS', inputEngine=null;
 if(/\.json$/i.test(filename)||/^[\s]*[\[{]/.test(raw)){
  let obj;try{obj=JSON.parse(raw);}catch{throw Error('结果文件格式损坏，未替换已有文字。');}
  if(!obj||typeof obj!=='object')throw Error('结果结构无法识别。');
  declared=obj.status||'SUCCESS';
  if(['FAILED','TIMEOUT'].includes(declared))return {status:declared,segments:[],engine:{name:'file-import',model:'unknown',version:VERSION,where:'device'},error:declared==='TIMEOUT'?'原转写任务超时。':'原转写任务失败。'};
  if(!['SUCCESS','PARTIAL'].includes(declared))throw Error('结果状态无法识别。');
  if(Array.isArray(obj.segments)){rows=obj.segments;origin='分句结果';inputEngine=obj.engine;}
  else {
   const d=obj.Response?.Data||obj.Data||obj;
   if(Array.isArray(d.ResultDetail)){rows=d.ResultDetail.map(s=>({start_ms:s.StartMs,end_ms:s.EndMs,speaker:s.SpeakerId,text:s.FinalSentence}));origin='腾讯云分句结果';}
   else if(typeof d.Result==='string'&&d.Result.trim()){rows=[{text:d.Result}];origin='腾讯云全文结果';}
   else throw Error('暂不支持这个结果结构，请保留原文件供核对。');
  }
 }else if(/\.srt$|\.vtt$/i.test(filename)||raw.includes('-->')){rows=subtitles(raw);origin='字幕文件';}
 else if(/\.txt$/i.test(filename)){
  rows=raw.split(/\n+/).map(t=>t.trim()).filter(Boolean).map(t=>({text:t}));
 }else throw Error('请选择文字、字幕或分句结果文件。');
 const segments=normalizeSegments(rows,durationMs);
 return {status:declared==='PARTIAL'||segments.some(s=>!timed(s))?'PARTIAL':'SUCCESS',segments,
  engine:{name:'file-import',model:'unknown',version:VERSION,where:'device'},
  source:{kind:origin,declared_engine:inputEngine||null},error:undefined};
}
async function transcribe(audio,opts){
 // Contract retained. No network call and no speech recognition performed here.
 if(!opts?.resultText)return {status:'FAILED',segments:[],engine:{name:'file-import',model:'unknown',version:VERSION,where:'device'},error:'请先导入转写结果文件。'};
 try{return parseResult(opts.resultText,opts.filename||'',opts.durationMs);}
 catch(e){return {status:'FAILED',segments:[],engine:{name:'file-import',model:'unknown',version:VERSION,where:'device'},error:/[\u4e00-\u9fff]/.test(e.message)?e.message:'结果文件无法解析，请保留原文件并重新选择。'};}
}
function editSegment(s,value,now){
 value=String(value).trim();if(!value)throw Error('文字不能为空。');
 if(value!==s.text){s.edits.push({before:s.text,after:value,time:now});s.text=value;s.hints=hints(value);s.context_hint=classifyContext(value);}
 return s; // Explicitly preserve heard, per Jay/Claude review.
}
function statusOf(r){if(!r.segments?.length)return '未转写';return r.segments.every(s=>s.heard)?'已听校':'待听校';}
function movedTooFar(a,b){return Math.hypot(a.x-b.x,a.y-b.y)>10;}
function sniffAudio(bytes,name){
 const b=new Uint8Array(bytes), s=String.fromCharCode(...b.slice(0,16)),ext=String(name).toLowerCase().split('.').pop();
 if(ext==='wav'&&s.startsWith('RIFF')&&s.slice(8,12)==='WAVE')return 'audio/wav';
 if(ext==='m4a'&&s.slice(4,8)==='ftyp')return 'audio/mp4';
 if(ext==='amr'&&s.startsWith('#!AMR'))return 'audio/amr';
 if(ext==='mp3'&&(s.startsWith('ID3')||(b[0]===255&&(b[1]&224)===224)))return 'audio/mpeg';
 if(ext==='aac'&&b[0]===255&&(b[1]&246)===240)return 'audio/aac';
 throw Error('这不是支持的录音文件，请选择原始录音。');
}
const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(a){let c=0xffffffff;for(const x of a)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function u16(v,n,x){v.setUint16(n,x,true);}function u32(v,n,x){v.setUint32(n,x,true);}
function zipStore(entries){
 const encoder=new TextEncoder(),parts=[],central=[];let offset=0,cdSize=0;
 for(const e of entries){
  const name=encoder.encode(e.name),data=e.data instanceof Uint8Array?e.data:encoder.encode(e.data);
  const crc=crc32(data),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);
  u32(v,0,0x04034b50);u16(v,4,20);u16(v,6,0x800);u32(v,14,crc);u32(v,18,data.length);u32(v,22,data.length);u16(v,26,name.length);h.set(name,30);
  const c=new Uint8Array(46+name.length),cv=new DataView(c.buffer);
  u32(cv,0,0x02014b50);u16(cv,4,20);u16(cv,6,20);u16(cv,8,0x800);u32(cv,16,crc);u32(cv,20,data.length);u32(cv,24,data.length);u16(cv,28,name.length);u32(cv,42,offset);c.set(name,46);
  parts.push(h,data);central.push(c);offset+=h.length+data.length;cdSize+=c.length;
 }
 const end=new Uint8Array(22),v=new DataView(end.buffer);u32(v,0,0x06054b50);u16(v,8,entries.length);u16(v,10,entries.length);u32(v,12,cdSize);u32(v,16,offset);
 return new Blob([...parts,...central,end],{type:'application/zip'});
}
function unzipStore(buffer){
 const a=new Uint8Array(buffer),v=new DataView(a.buffer,a.byteOffset,a.byteLength),out=new Map();let p=0,bytes=0;
 while(p+4<=a.length&&v.getUint32(p,true)===0x04034b50){
  if(p+30>a.length)throw Error('备份文件不完整。');
  const flags=v.getUint16(p+6,true),method=v.getUint16(p+8,true),crc=v.getUint32(p+14,true),size=v.getUint32(p+18,true),un=v.getUint32(p+22,true),nl=v.getUint16(p+26,true),ex=v.getUint16(p+28,true);
  const start=p+30+nl+ex,end=start+size;
  if(method!==0||(flags&9)||un!==size||end>a.length||nl>256||out.size>20)throw Error('只支持本工具导出的完整备份包。');
  const name=new TextDecoder('utf-8',{fatal:true}).decode(a.slice(p+30,p+30+nl));
  if(name.includes('..')||name.includes('/')||name.includes('\\')||out.has(name))throw Error('备份内文件名无效。');
  const data=a.slice(start,end);bytes+=data.length;if(bytes>600*1024*1024||crc32(data)!==crc)throw Error('备份完整性检查失败。');
  out.set(name,data);p=end;
 }
 if(!out.has('result.json')||!out.has('audio.bin'))throw Error('备份缺少录音或结果。');
 return out;
}
const api={VERSION,manualKeys,timed,formatTime,numberMatch,hints,review,classifyContext,parseClock,parseResult,transcribe,editSegment,statusOf,movedTooFar,sniffAudio,crc32,zipStore,unzipStore};
root.M1Core=api;if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
