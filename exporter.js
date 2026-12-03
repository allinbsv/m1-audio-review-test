(function(root){
'use strict';
const C=root.M1Core;
function safeJSON(x){return JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
async function base64(blob){
 let a=[];const size=3*32768;
 for(let i=0;i<blob.size;i+=size){const bytes=new Uint8Array(await blob.slice(i,i+size).arrayBuffer());a.push(btoa(String.fromCharCode(...bytes)));}
 return a.join('');
}
function offlineHtml(meta,b64){
 const payload={name:meta.name,mime:meta.mime,segments:meta.segments||[],manual:meta.manual||{},sha256:meta.audioSha256,base64:b64};
 return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; media-src data: blob:; connect-src \'none\'; object-src \'none\'"><title>离线听校</title><style>body{font:16px/1.6 system-ui;margin:16px auto;padding:0 12px;max-width:600px;color:#1b2535}header{position:sticky;top:0;background:white;padding:8px 0}h1{font-size:20px;overflow-wrap:anywhere}audio{width:100%}article{border:1px solid #dce2ec;border-radius:10px;padding:10px;margin:8px 0;display:grid;grid-template-columns:1fr 64px;gap:8px}article.on{outline:2px solid #225aca}button{background:none;border:0;text-align:left;color:inherit;font:18px/1.6 system-ui;min-height:44px;padding:0;overflow-wrap:anywhere}label{display:flex;align-items:center;gap:4px;min-height:44px}small{font-size:16px;color:#566273}details{grid-column:1/-1}summary{min-height:44px;color:#225aca}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:16px/1.6 system-ui}.hint{color:#566273}</style></head><body><header><h1 id="name"></h1><audio id="audio" controls></audio></header><p class="hint">内部测试 · 请勿用于真实案件。此页仅供离线回听；勾选变化不保存。</p><p id="error" role="status"></p><div id="rows"></div><script id="data" type="application/json">'+safeJSON(payload)+'</script><script>'+
 'const d=JSON.parse(document.getElementById("data").textContent),a=document.getElementById("audio"),rows=document.getElementById("rows");document.getElementById("name").textContent=d.name;a.src="data:"+d.mime+";base64,"+d.base64;const timed=s=>Number.isFinite(s.start_ms)&&Number.isFinite(s.end_ms)&&s.start_ms>=0&&s.end_ms>s.start_ms;const err=t=>document.getElementById("error").textContent=t;a.onerror=()=>err("此浏览器不能播放该录音，请保留原件并换浏览器核对。");d.segments.forEach((s,i)=>{const r=document.createElement("article"),b=document.createElement("button"),box=document.createElement("div"),time=document.createElement("small");time.textContent=(timed(s)?Math.floor(s.start_ms/60000)+"分"+Math.floor(s.start_ms/1000)%60+"秒":"时间待核")+" · "+s.speaker_label;box.append(time);b.textContent=s.text;b.onclick=()=>{if(!timed(s)){err("本句没有有效时间，不能点句回听。");return;}a.currentTime=s.start_ms/1000;a.play().catch(()=>err("请先点击播放器播放。"));};box.append(b);const lab=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.checked=!!s.heard;lab.append(cb,document.createTextNode("已听"));r.append(box,lab);if(s.edits?.length){const det=document.createElement("details"),sum=document.createElement("summary"),pre=document.createElement("pre");sum.textContent="查看修改前与记录";pre.textContent="原文："+s.original_text+"\\n"+s.edits.map(e=>e.time+"\\n"+e.before+" → "+e.after).join("\\n");det.append(sum,pre);r.append(det);}rows.append(r);});a.ontimeupdate=()=>d.segments.forEach((s,i)=>rows.children[i].classList.toggle("on",timed(s)&&a.currentTime*1000>=s.start_ms&&a.currentTime*1000<s.end_ms));'+
 '</script></body></html>';
}
async function exportRecord(record){
 const {audio,...data}=record;
 if(!(audio instanceof Blob))throw Error('录音原件未载入，不能导出。');
 const meta={...data,schema:'m1-backup-v1',exportedAt:new Date().toISOString()};
 const json=JSON.stringify(meta,null,2);
 if(json.length>40*1024*1024)throw Error('文字及修改记录过多，请先保留原件并联系维护者。');
 const audioBytes=new Uint8Array(await audio.arrayBuffer());
 const html=offlineHtml(meta,await base64(audio));
 return C.zipStore([{name:'result.json',data:json},{name:'audio.bin',data:audioBytes},{name:'听校.html',data:html},{name:'使用说明.txt',data:'内部测试，仅限虚构录音。解压后打开听校.html可回听，文件已内嵌录音。result.json保留文字、修改、人工判分和来源；audio.bin是原始录音字节，原文件名和格式记录在result.json。将整个压缩包在首页“恢复备份”导入，可恢复到本工具。离线听校页的勾选不自动保存。若手机附件预览器只显示源码，请用支持HTML的浏览器打开；真机兼容性仍需验证。'}]);
}
root.M1Export={exportRecord,offlineHtml,safeJSON};
})(globalThis);
