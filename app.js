'use strict';
const C=M1Core,$=id=>document.getElementById(id);
const MAX_AUDIO=200*1024*1024;
let db=null,records=[],current=null,page='home',audioURL=null,editing=null,busy=false,resultTarget=null,saveChain=Promise.resolve(),active=-1;
const id=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
function say(msg,again){$('message-box').hidden=!msg;$('message').textContent=msg||'';$('retry').hidden=!again;$('retry').onclick=again||null;}
function storageWarn(msg){$('storage-warning').hidden=!msg;$('storage-warning').textContent=msg||'';}
async function sha(blob){if(!crypto.subtle)throw Error('当前打开方式不能校验文件，请通过安全网页地址打开。');return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('');}
function openDB(){return new Promise((res,rej)=>{const q=indexedDB.open('m1-test-only-r3',1);q.onupgradeneeded=()=>q.result.createObjectStore('recordings',{keyPath:'id'});q.onerror=()=>rej(q.error);q.onblocked=()=>rej(Error('blocked'));q.onsuccess=()=>res(q.result);});}
function getAll(){return new Promise((res,rej)=>{const q=db.transaction('recordings').objectStore('recordings').getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
function put(snapshot){return new Promise((res,rej)=>{const tx=db.transaction('recordings','readwrite');tx.objectStore('recordings').put(snapshot);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error);});}
function persist(r){
 r.updatedAt=new Date().toISOString();const snap=structuredClone(r);
 const task=saveChain.catch(()=>{}).then(async()=>{
  if(!db)throw Error('no store');await put(snap);
 });
 saveChain=task;
 return task.then(()=>{storageWarn('');return true;},()=>{storageWarn(r.segments.length?'未能保存到本机。当前页面内容还在，请立即导出备份，暂勿关闭页面。':'未能保存到本机。请保留手机上的原始录音，暂勿关闭页面。');return false;});
}
function awaitingResult(){return !!current&&!current.segments.length;}
function syncResultState(){
 const waiting=awaitingResult();
 $('transcription-steps').hidden=!waiting;
 $('listen-tools').classList.toggle('awaiting-result',waiting);
 $('import-result').className=waiting?'primary':'text-button';
 $('heard-count').hidden=waiting;$('t1-controls').hidden=waiting;
 $('primary').disabled=busy||((page==='listen'||page==='export')&&waiting);
 $('primary').textContent=page==='listen'&&waiting?'导出（先导入转写结果）':{home:'导入录音',listen:'去导出',export:'导出给审核'}[page];
}
async function work(fn){
 if(busy)return;busy=true;
 document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{await fn();}catch(e){say(/[\u4e00-\u9fff]/.test(e.message||'')?e.message:'操作未完成，请重试或保留文件供核对。');}
 finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);syncResultState();}
}
function setPage(next){
 if(next==='export'&&(!current||awaitingResult())){say('请先导入转写结果文件，再导出。');return;}
 page=next;['home','listen','export'].forEach(p=>$(p).hidden=p!==page);$('back').hidden=page==='home';
 $('page-title').textContent=page==='home'?'录音听校':(current?.name||'回听核对');
 $('primary').textContent={home:'导入录音',listen:'去导出',export:'导出给审核'}[page];$('all-files').hidden=page!=='home';
 $('back').setAttribute('aria-label',page==='export'?'返回听校页':'返回首页');
 closeEditor();say('');
 if(page!=='listen')$('audio').pause();
 if(page==='home')renderHome();if(page==='listen')renderSentences();if(page==='export')renderExport();
 syncResultState();window.scrollTo(0,0);
}
function renderHome(){
 $('record-list').replaceChildren();
 if(!records.length){const p=document.createElement('p');p.className='empty';p.textContent='暂无录音';$('record-list').append(p);}
 for(const r of [...records].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))){
  const b=document.createElement('button');b.className='record';const n=document.createElement('strong'),s=document.createElement('span');
  n.textContent=r.name;s.textContent=(r.durationMs===null?'时长待核':C.formatTime(r.durationMs))+' · '+C.statusOf(r);b.append(n,s);b.onclick=()=>work(()=>selectRecord(r));$('record-list').append(b);
 }
}
async function loadAudio(r){
 const a=$('audio');a.pause();if(audioURL)URL.revokeObjectURL(audioURL);
 audioURL=URL.createObjectURL(r.audio);a.src=audioURL;
 return new Promise(resolve=>{
  let finished=false;
  const done=ok=>{if(finished)return;finished=true;clearTimeout(timer);a.removeEventListener('loadedmetadata',loaded);a.removeEventListener('error',failed);resolve(ok);};
  const loaded=()=>{if(Number.isFinite(a.duration))r.durationMs=Math.round(a.duration*1000);done(true);};
  const failed=()=>done(false);const timer=setTimeout(()=>done(false),8000);
  a.addEventListener('loadedmetadata',loaded);a.addEventListener('error',failed);a.load();
 });
}
async function selectRecord(r){
 current=r;active=-1;setPage('listen');const playable=await loadAudio(r);
 if(!playable)say('当前浏览器不能播放或尚未读完这段录音。原件已保留，可换浏览器核对。',()=>work(()=>selectRecord(r)));
 await persist(r);updatePlayer();
}
async function importAudio(file){
 if(!file)return;
 if(!file.size||file.size>MAX_AUDIO)throw Error('录音为空或超过200MB，请保留原件并选择较小的测试录音。');
 const mime=C.sniffAudio(await file.slice(0,32).arrayBuffer(),file.name),hash=await sha(file);
 const same=records.find(r=>r.audioSha256===hash);
 if(same){await selectRecord(same);say('这段录音已在本机，已打开原记录。');return;}
 const r={schema:'m1-record-v1',id:id(),name:file.name,mime,audio:file,audioSha256:hash,durationMs:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),segments:[],resultStatus:null,resultSource:null,versions:[],manual:{take:'unknown',scores:{}}};
 records.push(r);await persist(r);await selectRecord(r);
}
function updatePlayer(){
 const a=$('audio'),durationKnown=Number.isFinite(a.duration)&&a.duration>0;
 $('progress').max=durationKnown?a.duration:1;$('progress').value=Number.isFinite(a.currentTime)?a.currentTime:0;
 $('time').textContent=C.formatTime((a.currentTime||0)*1000)+' / '+(durationKnown?C.formatTime(a.duration*1000):'时长待核');
 $('play').textContent=a.paused?'▶':'Ⅱ';$('play').setAttribute('aria-label',a.paused?'播放':'暂停');
 if(!current)return;let first=-1;
 current.segments.forEach((s,i)=>{
  const hit=C.timed(s)&&a.currentTime*1000>=s.start_ms&&a.currentTime*1000<s.end_ms;
  $('sentences').children[i]?.classList.toggle('active',hit);
  if(hit&&first<0)first=i;
 });active=first;
}
function counts(){$('heard-count').textContent=current?current.segments.filter(s=>s.heard).length+'/'+current.segments.length+' 已听':'';}
async function jump(s){
 if(!C.timed(s)){say('本句没有有效时间，不能点句回听。');return;}
 const a=$('audio');
 if(!Number.isFinite(a.duration)||s.start_ms>=a.duration*1000){say('录音尚不能播放，或本句时间超出录音。');return;}
 a.currentTime=s.start_ms/1000;try{await a.play();say('');}catch{say('播放未开始，请点击播放按钮重试。');}
 updatePlayer();
}
const clickGuard=M1Gestures.createClickGuard();
document.addEventListener('click',e=>{if(clickGuard.blocked()){e.preventDefault();e.stopImmediatePropagation();}},true);
function attachLongPress(button,index){
 M1Gestures.bindSentence(button,{guard:clickGuard,open:()=>openEditor(index),play:()=>{if(!$('editor').open)jump(current.segments[index]);}});
}
function closeEditor(){
 editing=null;if($('editor').open)$('editor').close();document.documentElement.classList.remove('edit-open');
}
function renderSentences(){
 $('sentences').replaceChildren();syncResultState();if(!current)return;
 $('partial').hidden=current.resultStatus!=='PARTIAL';$('t1-mode').checked=!!current.t1Mode;counts();
 for(const [i,s]of current.segments.entries()){
  const assessment=C.review(s.text,{t1:!!current.t1Mode});s.hints=assessment.hints;s.review=assessment;
  const row=document.createElement('article');row.className='sentence'+(assessment.orange?' review':'')+(assessment.level==='highest'?' highest':'');row.dataset.index=i;
  const box=document.createElement('div');box.className='sentence-main';
  const meta=document.createElement('div');meta.className='sentence-meta';
  for(const value of [C.formatTime(s.start_ms),s.speaker_label]){const p=document.createElement('span');p.textContent=value;meta.append(p);}
  const b=document.createElement('button');b.className='sentence-text';b.textContent=s.text;b.title='长按修改文字';attachLongPress(b,i);box.append(meta,b);
  if(assessment.hints.length){const hint=document.createElement('span');hint.className='review-hint';hint.textContent=assessment.level==='highest'?'优先回听 · 可能漏否定':'需回听';hint.title=assessment.hints.join('；');box.append(hint);}
  const label=document.createElement('label');label.className='heard';const cb=document.createElement('input');cb.type='checkbox';cb.checked=s.heard;cb.setAttribute('aria-label','第'+(i+1)+'句已听');
  cb.onchange=()=>{s.heard=cb.checked;counts();persist(current);};label.append(cb,document.createTextNode('已听'));row.append(box,label);
  if(s.edits.length){const before=document.createElement('button');before.className='before';before.textContent='查看修改前';const orig=document.createElement('p');orig.className='original-text';orig.textContent=s.original_text;orig.hidden=true;before.onclick=()=>{orig.hidden=!orig.hidden;};box.append(before,orig);}
  $('sentences').append(row);
 }
}
function openEditor(i){
 if(busy||!current)return;editing=i;$('original').textContent='修改前：'+current.segments[i].original_text;
 $('audio').pause();clickGuard.blockFor(500);
 $('new-text').value=current.segments[i].text;document.documentElement.classList.add('edit-open');
 if(!$('editor').open)$('editor').showModal();$('new-text').focus({preventScroll:true});
}
async function importResult(file,target){
 if(!file||!target)return;
 if(file.size>8*1024*1024)throw Error('结果文件超过8MB，请选择较小的结果。');
 const raw=await file.text(),res=await C.transcribe(target.audio,{resultText:raw,filename:file.name,durationMs:target.durationMs});
 if(res.status==='FAILED'||res.status==='TIMEOUT'){say('转写结果导入失败：'+res.error,()=>{$('result-file').click();});return;}
 if(target.segments.length)target.versions.push({importedAt:new Date().toISOString(),segments:structuredClone(target.segments),source:target.resultSource,status:target.resultStatus,manual:structuredClone(target.manual)});
 target.segments=res.segments;target.resultStatus=res.status;
 target.resultSource={filename:file.name,sha256:await sha(file),raw,importedAt:new Date().toISOString(),adapter:res.engine,source:res.source};
 target.manual={take:target.manual.take,scores:{}};await persist(target);
 if(current?.id===target.id){renderSentences();say(res.status==='PARTIAL'?'已导入。缺少有效时间的句子不能点句回听。':'已导入，请对照录音逐句核对。');}
}
function renderExport(){
 if(!current)return;$('export-summary').replaceChildren();
 const p=document.createElement('p');p.textContent=current.name+' · '+C.statusOf(current)+' · '+current.segments.filter(s=>s.heard).length+'/'+current.segments.length+'句已听';$('export-summary').append(p);
 $('take').value=current.manual.take;$('key-scores').replaceChildren();
 for(const [key,title]of C.manualKeys){
  const label=document.createElement('label');label.className='score-row';const t=document.createElement('span');t.textContent=key+' '+title;
  const select=document.createElement('select');select.setAttribute('aria-label',key+'人工判分');
  const vals=key==='K15'||key==='K16'?['未判','基本正确','存在问题','待核']:['未判','正确','致命错误','待核'];
  for(const v of vals){const o=document.createElement('option');o.value=v;o.textContent=v;select.append(o);}
  select.value=current.manual.scores[key]||'未判';select.onchange=()=>{current.manual.scores[key]=select.value;persist(current);scoreCount();};label.append(t,select);$('key-scores').append(label);
 }scoreCount();
}
function scoreCount(){
 const vals=C.manualKeys.slice(0,14).map(([k])=>current.manual.scores[k]||'未判');
 $('score-count').textContent='人工记录：致命错误'+vals.filter(v=>v==='致命错误').length+'项，未判或待核'+vals.filter(v=>v==='未判'||v==='待核').length+'项。K15、K16单独记录。';
}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
async function exportCurrent(){
 if(!current)return;if(awaitingResult()){say('请先导入转写结果文件，再导出。');return;}await saveChain.catch(()=>{});
 const blob=await M1Export.exportRecord(current);download(blob,'M1_听校备份_'+new Date().toISOString().slice(0,10)+'.zip');say('已生成备份，请确认文件已保存到手机。');
}
async function restore(file){
 if(!file)return;if(file.size>600*1024*1024)throw Error('备份超过600MB，无法在此设备恢复。');
 const files=C.unzipStore(await file.arrayBuffer()),bytes=files.get('result.json');
 if(bytes.length>40*1024*1024)throw Error('备份文字记录过大。');
 let r;try{r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('备份结果损坏。');}
 if(r.schema!=='m1-backup-v1'||typeof r.name!=='string'||!Array.isArray(r.segments)||r.segments.length>20000||!Array.isArray(r.versions)||!r.manual?.scores)throw Error('不是本工具可恢复的备份。');
 if(!['audio/wav','audio/mp4','audio/mpeg','audio/amr','audio/aac'].includes(r.mime))throw Error('备份录音格式无效。');
 for(const s of r.segments){
  if(typeof s.text!=='string'||typeof s.original_text!=='string'||typeof s.heard!=='boolean'||!Array.isArray(s.edits)||typeof s.speaker_label!=='string'||!(C.timed(s)||(s.start_ms===null&&s.end_ms===null)))throw Error('备份句子记录损坏。');
  for(const e of s.edits)if(typeof e.before!=='string'||typeof e.after!=='string'||typeof e.time!=='string')throw Error('备份修改记录损坏。');
  s.hints=C.hints(s.text);
 }
 r.audio=new Blob([files.get('audio.bin')],{type:r.mime});
 if(r.audio.size>MAX_AUDIO||await sha(r.audio)!==r.audioSha256)throw Error('录音校验不一致，未恢复。');
 const fingerprint=await sha(new Blob([bytes])),same=records.find(x=>x.restoredFingerprint===fingerprint);
 if(same){await selectRecord(same);say('这个备份已恢复，已打开原记录。');return;}
 r.sourceRecordId=r.id;r.id=id();r.schema='m1-record-v1';r.restoredFingerprint=fingerprint;records.push(r);await persist(r);await selectRecord(r);say('备份已恢复。');
}
$('back').onclick=()=>setPage(page==='export'?'listen':'home');
$('primary').onclick=()=>{if(page==='home')$('audio-file').click();else if(page==='listen')setPage('export');else work(exportCurrent);};
$('all-files').onclick=()=>$('any-file').click();$('restore').onclick=()=>$('backup-file').click();
for(const name of ['audio-file','any-file'])$(name).onchange=()=>{const f=$(name).files[0];$(name).value='';work(()=>importAudio(f));};
$('import-result').onclick=()=>{if(!current)return;resultTarget=current;$('result-file').click();};
$('result-file').onchange=()=>{const f=$('result-file').files[0],target=resultTarget;$('result-file').value='';work(()=>importResult(f,target));};
$('backup-file').onchange=()=>{const f=$('backup-file').files[0];$('backup-file').value='';work(()=>restore(f));};
$('play').onclick=async()=>{const a=$('audio');if(!current)return;if(a.paused){try{await a.play();}catch{say('这段录音暂时不能播放，请换浏览器或核对录音格式。');}}else a.pause();updatePlayer();};
$('progress').oninput=()=>{if(Number.isFinite($('audio').duration))$('audio').currentTime=Number($('progress').value);updatePlayer();};
$('speed').onclick=()=>{const a=$('audio'),next=({1:1.5,1.5:2,2:1})[a.playbackRate]||1;a.playbackRate=next;$('speed').textContent=next.toFixed(1)+'倍';};
for(const e of ['timeupdate','play','pause','ended','loadedmetadata','durationchange','emptied'])$('audio').addEventListener(e,updatePlayer);
$('cancel-edit').onclick=closeEditor;
$('editor').addEventListener('cancel',e=>{e.preventDefault();closeEditor();});
$('editor').addEventListener('close',()=>document.documentElement.classList.remove('edit-open'));
$('save-edit').onclick=()=>work(async()=>{if(editing===null)return;C.editSegment(current.segments[editing],$('new-text').value,new Date().toISOString());await persist(current);closeEditor();renderSentences();});
$('t1-mode').onchange=()=>{current.t1Mode=$('t1-mode').checked;renderSentences();persist(current);};
$('take').onchange=()=>{current.manual.take=$('take').value;persist(current);};
$('wechat').hidden=!/MicroMessenger/i.test(navigator.userAgent);
window.addEventListener('beforeunload',()=>{if(audioURL)URL.revokeObjectURL(audioURL);});
(async()=>{
 try{db=await openDB();records=await getAll();}catch{storageWarn('本机保存暂不可用。请导出备份后再关闭页面。');}
 renderHome();
 if('serviceWorker'in navigator&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register('./sw.js').catch(()=>{});
})();
