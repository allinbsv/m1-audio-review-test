(function(root){
'use strict';
const TOPICS=['业绩','调岗','协议','代通知金','保证','补偿'];
// T1-specific candidates. Every result is a hearing prompt, not a correctness grade.
const NEGATIVE_ANCHORS=[
 {key:'K03',label:'不是因为业绩',candidate:t=>/因为.{0,12}业绩|业绩的?问题/.test(t)&&!/[?？]|吗|么/.test(t),negative:t=>/(?:不是|并非|并不是|非)因为.{0,12}业绩/.test(t)},
 {key:'K05',label:'没有同意调岗',candidate:t=>/同意.{0,4}调岗/.test(t),negative:t=>/(?:没有|并未|未曾|不曾|没|未|不).{0,4}同意.{0,4}调岗/.test(t)},
 {key:'K06',label:'没有签过调岗文件',candidate:t=>/签(?:过|署)?.{0,12}调岗/.test(t),negative:t=>/(?:没有|并未|未曾|不曾|没|未|不).{0,4}签(?:过|署)?.{0,12}调岗/.test(t)},
 {key:'K10',label:'代通知金不给',candidate:t=>/代通知金.{0,10}(?:给|支付|发放)/.test(t)&&!/[?？]|吗|么/.test(t),negative:t=>/代通知金.{0,8}(?:不给|不会给|不支付|不发放|未支付|未给)/.test(t)},
 {key:'K14',label:'不签协议',candidate:t=>/签(?:署)?.{0,8}协议/.test(t),negative:t=>/(?:不|没|没有|未|拒绝).{0,3}签(?:署)?.{0,8}协议/.test(t)}
];
function hasAmountDate(t){
 return /\d[\d,.]*\s*(?:元|块)|[一二两三四五六七八九十百千万]+(?:元|块)|(?:\d{2,4}|[二〇零一三四五六七八九]{4})年|(?:\d{1,2}|[一二三四五六七八九十]+)月(?:\d{1,2}|[一二三四五六七八九十]+)(?:日|号)|(?:\d{1,2}|[一二三四五六七八九十]+)(?:日|号)|(?:下|本|这)个?月|(?:这|本|下)?周[一二三四五六日天]|星期[一二三四五六日天]|两个半月/.test(t);
}
function hasAmount(t){
 return /(?:\d[\d,.]*|[一二两三四五六七八九十百千万]+)\s*(?:元|块)|[¥￥]\s*\d|(?:工资|补偿|代通知金).{0,8}\d|两个半月/.test(t);
}
function assess(sentence,{t1=false}={}){
 const t=String(sentence),topics=TOPICS.filter(k=>t.includes(k)),amountDate=hasAmountDate(t);
 const anchors=[],missing=[];let negative=false;
 {
  const clauses=t.split(/[，,。；;！!\n—]+/).filter(Boolean);
  for(const a of NEGATIVE_ANCHORS){
   for(const clause of clauses){
    if(!a.candidate(clause))continue;
    const hasNegation=a.negative(clause);negative=negative||hasNegation;
    if(t1)anchors.push({key:a.key,expected:a.label,clause});
    if(t1&&!hasNegation)missing.push({key:a.key,expected:a.label,clause});
   }
  }
 }
 const hints=[];
 if(topics.length)hints.push('需回听：'+topics.join('、'));
 if(amountDate)hints.push('需回听：金额或日期');
 for(const m of missing)hints.push('优先回听：'+m.key+'剧本含否定，当前表述可能漏否定（待人工核对）');
 const amount=hasAmount(t),promise=/保证/.test(t)&&!/[?？]|保证吗|保证么/.test(t);
 // Jay's approved tiering: negative anchors / promise / amount; dates alone stay plain.
 const orange=missing.length>0||negative||promise||amount;
 return {level:missing.length?'highest':hints.length?'review':'none',orange,negative,promise,amount,topics,amountDate,anchors,missing,hints};
}
const api={TOPICS,NEGATIVE_ANCHORS,hasAmountDate,hasAmount,assess};root.M1Review=api;
if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
