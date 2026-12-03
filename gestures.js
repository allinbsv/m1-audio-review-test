(function(root){
'use strict';
function createClickGuard(now=()=>performance.now()){
 let until=-Infinity;
 return {blockFor(ms=500){until=Math.max(until,now()+ms);},blocked(){return now()<until;}};
}
function bindSentence(button,{open,play,guard,now=()=>performance.now(),schedule=setTimeout,cancel=clearTimeout}){
 let timer=null,start=null,held=false,moved=false,pointer=null;
 const clear=()=>{if(timer!==null)cancel(timer);timer=null;};
 const hold=()=>{
  clear();if(moved||!start)return;
  held=true;guard.blockFor(500);open();
 };
 button.addEventListener('pointerdown',e=>{
  if(e.button!==0||!e.isPrimary)return;
  clear();held=false;moved=false;pointer=e.pointerId;start={x:e.clientX,y:e.clientY};
  // Capture release even when the sheet is opened above this sentence.
  try{button.setPointerCapture?.(pointer);}catch{}
  timer=schedule(hold,650);
 });
 button.addEventListener('pointermove',e=>{
  if(e.pointerId!==pointer||!start)return;
  if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>10){moved=true;clear();}
 });
 const release=e=>{
  if(e.pointerId!==pointer)return;
  clear();if(held)guard.blockFor(500);start=null;
  if(e.type==='pointercancel')moved=true;
 };
 button.addEventListener('pointerup',release);
 button.addEventListener('pointercancel',release);
 button.addEventListener('contextmenu',e=>{e.preventDefault();if(start&&!held&&!moved)hold();});
 button.addEventListener('click',e=>{
  if(held||moved||guard.blocked()){e.preventDefault();e.stopPropagation();return;}
  play();
 });
 button.addEventListener('keydown',e=>{if(e.key==='F2'){e.preventDefault();guard.blockFor(500);open();}});
 return {dispose(){clear();start=null;}};
}
const api={createClickGuard,bindSentence};root.M1Gestures=api;
if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
