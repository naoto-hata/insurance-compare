(function(root){
"use strict";
const catalog=[
["sunny","メットライフ生命","サニーガーデン プライム","代理店用公式利率表を確認待ち。米ドル5年・豪ドル10年の追加条件も対象。","https://www.metlife.co.jp/lf1/ahp800/08.html"],
["bewithusd","メットライフ生命","ビー ウィズ ユー プラスⅡ（米ドル建）","代理店用公式利率表を確認待ち。","https://www.metlife.co.jp/lf1/ahp770/08.html"],
["bewithjpy","メットライフ生命","ビー ウィズ ユー プラスⅡ（円建）","代理店用公式利率表を確認待ち。","https://www.metlife.co.jp/lf1/ahp771/08.html"],
["present","第一フロンティア生命","プレミアプレゼント5","対象期間の公式データ確認待ち。"],
["receive","第一フロンティア生命","プレミアレシーブ2","対象期間の公式データ確認待ち。"],
["upside","アクサ生命","アップサイドプラス","毎月1日・16日設定。保証率・通貨・積立利率期間ごとの定額部分の利率は確認待ち。変額部分・為替レートは別指標。","https://www.axa.co.jp/product/saving/spw/"],
["enjoy","マニュライフ生命","未来を楽しむ終身保険","対象期間の公式データ確認待ち。"],
["connect","マニュライフ生命","未来につなげる終身保険v2","対象期間の公式データ確認待ち。"],
["medicare","メディケア生命","メディフィット一時払終身＋がん","毎月1日に予定利率を設定。契約時の利率が保険期間中適用。今月の数値は設計書で確認待ち。","https://www.medicarelife.com/products/shop/medifit_ig/"],
["fwd","FWD生命","FWD円建年金（ラチェット）","対象期間の公式データ確認待ち。"],
["moon","オリックス生命","Moonshot（ムーンショット）","対象期間の公式データ確認待ち。"],
["gib","ジブラルタ生命","積立利率更改型一時払終身保険（23）","毎月1日・16日設定。通貨・適用期間・型・年齢・定期引出の有無を区別して確認待ち。","https://www.gib-life.co.jp/st/intro/products/kyotsu/rate/tatsuka_syushin_23/fxrate/"],
["sony","ソニー生命","指定通貨建積立利率更改型一時払終身保険（無告知型）","対象期間の公式データ確認待ち。"]
];
const reference={medicare:["公式パンフレット（予定利率の設定日）","https://medicarelife.com/products/corporation/medifit_ig/pdf/shop_medifitig_pamph.pdf#page=3"],gib:["公式資料（利率適用条件）","https://www.gib-life.co.jp/st/about/is_pdf/tatsuuka_syushin_23_detail_lc.pdf#page=1"],sunny:["一般代理店用パンフレット（契約年齢・条件）","https://www.metlife.co.jp/content/dam/metlifecom/jp/corp/pdf/document/products/SPWL26.pdf#page=9"],bewithusd:["一般代理店用パンフレット（契約年齢・条件）","https://www.metlife.co.jp/content/dam/metlifecom/jp/corp/pdf/document/products/BWYP2.pdf#page=10"],bewithjpy:["一般代理店用パンフレット（契約年齢・条件）","https://www.metlife.co.jp/content/dam/metlifecom/jp/corp/pdf/document/products/BWYP2_JPY.pdf#page=7"]};
const byId=new Map(catalog.map(x=>[x[0],x]));
const cc={JPY:"円",USD:"米ドル",AUD:"豪ドル"};
const direct=["present","receive","moon"];
const percent=n=>n.toFixed(2)+"%";
function period(today,id){
 const [y,m,d]=today.split("-").map(Number);
 const last=new Date(Date.UTC(y,m,0)).getUTCDate();
 return [today.slice(0,8)+(id==="medicare"||d<=15?"01":"16"),today.slice(0,8)+(id==="medicare"||d>15?String(last):"15")];
}
function collect(core,batches,today){
 const [start,end]=period(today),rows=[];
 if(core&&core.start===start&&core.end===end){
  for(const r of core.rows)if(direct.includes(r.id))rows.push({...r,method:"直接自動取得"});
 }
 for(const b of batches){
  if(b.start!==start||b.end!==end||!byId.has(b.id)||direct.includes(b.id))continue;
  for(const r of b.rows)rows.push({...r,id:b.id,method:"公式ページ確認",note:r.reviewExtra||(b.id==="sony"?"特約付加時は所定の率を控除。":"")});
 }
 return rows;
}
// A loaded period cannot become current again after it expires.
function makePeriodGuard(start,end,readDay,onExpired){
 let expired=false;
 return function check(){
  if(expired)return false;
  const day=readDay();
  if(day<start||day>end){expired=true;onExpired();return false;}
  return true;
 };
}
root.__rateOverviewTest={catalog,period,collect,makePeriodGuard};
if(typeof document==="undefined")return;
const el=id=>document.getElementById(id);
function node(tag,content,cls){const n=document.createElement(tag);n.textContent=content;if(cls)n.className=cls;return n;}
function todayJst(){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const x=Object.fromEntries(p.map(a=>[a.type,a.value]));return x.year+"-"+x.month+"-"+x.day;}
async function fetchText(path,limit){
 const url=new URL(path,location.href).href,abort=new AbortController(),timer=setTimeout(()=>abort.abort(),7000);
 try{const r=await fetch(url,{cache:"no-store",credentials:"omit",signal:abort.signal});
 if(!r.ok||r.url!==url)throw Error("unavailable");
 const s=await r.text();if(s.length>limit)throw Error("size");return s;}finally{clearTimeout(timer);}
}
async function run(){
 const day=todayJst(),[start,end]=period(day),api=root.__v117RateBridgeTest;
 el("period").textContent="対象期間（日本時間）："+start.replaceAll("-","/")+" ～ "+end.replaceAll("-","/");
 let methodSummary=null;
 const check=makePeriodGuard(start,end,todayJst,()=>{
  // Clear stale rates before navigation, even offline or on a resumed tab.
  el("rows").replaceChildren();el("products").replaceChildren();
  el("count").textContent="";el("empty").hidden=false;
  el("summary").textContent="適用期間が変わりました。確認中";
  if(methodSummary)methodSummary.remove();
  root.location.reload();
 });
 const boundary=Date.parse(end+"T00:00:00+09:00")+86400000;
 setTimeout(check,Math.max(0,boundary-Date.now()));
 setInterval(check,60000);
 document.addEventListener("visibilitychange",check);
 root.addEventListener("pageshow",check);
 root.addEventListener("focus",check);
 let core=null,batches=[];
 if(api){
  const jobs=[fetchText("./rates-current.html",40000).then(s=>{core=api.parseRows(s,DOMParser,day);}).catch(()=>{}),
   ...[["manulife",["enjoy","connect"]],["sony",["sony"]],["fwd",["fwd"]],["gib",["gib"]],["metlife",["sunny","bewithusd","bewithjpy"]]].map(([name,ids])=>fetchText("./rates/"+name+"-reviewed.json",16000).then(s=>{batches.push(...api.parseSupplement(JSON.parse(s),day).filter(b=>ids.includes(b.id)));}).catch(()=>{}))];
  await Promise.all(jobs);
 }
 if(!check())return;
 const rows=collect(core,batches,day),seen=new Set(rows.map(r=>r.id));
 const auto=new Set(rows.filter(r=>r.method==="直接自動取得").map(r=>r.id)).size;
 el("summary").textContent=seen.size+" / 13 商品確認済み・"+rows.length+"条件";
 const p=node("p","直接自動取得 "+auto+"商品 ／ 公式ページ確認 "+(seen.size-auto)+"商品 ／ 確認待ち "+(13-seen.size)+"商品");el("summary").after(p);methodSummary=p;
 for(const [id,company,name,reason,url] of catalog){
  const item=node("article","","item"),rs=rows.filter(r=>r.id===id);
  item.append(node("div",company,"company"),node("div",name,"product"),node("div",rs.length?rs[0].method+"・"+rs.length+"条件":"確認待ち",rs.length?"good":"wait"));
  if(rs.length&&["sunny","bewithusd","bewithjpy"].includes(id)){const a=node("a","公式利率表（一般代理店用）");a.href=url;item.append(a);const [label,href]=reference[id];const ref=node("a",label);ref.href=href;item.append(ref);}
  if(!rs.length){const [from,to]=period(day,id);item.append(node("div","確認対象："+from.replaceAll("-","/")+"～"+to.replaceAll("-","/"),"status"),node("div",reason,"status"));if(url){const a=node("a","公式情報");a.href=url;item.append(a);}if(reference[id]){const [label,href]=reference[id];const a=node("a",label);a.href=href;item.append(a);}}
  el("products").append(item);
  const option=node("option",name);option.value=id;el("product").append(option);
 }
 function render(){
  if(!check())return;
  const c=el("currency").value,p=el("product").value;
  const list=rows.filter(r=>(!c||r.currency===c)&&(!p||r.id===p)).sort((a,b)=>catalog.findIndex(x=>x[0]===a.id)-catalog.findIndex(x=>x[0]===b.id));
  const body=el("rows");body.replaceChildren();el("empty").hidden=list.length>0;el("count").textContent=list.length+"条件";
  for(const r of list){
   const tr=node("tr",""),name=byId.get(r.id)[2];
   for(const [i,t] of [name,cc[r.currency],r.label,r.term,r.lo+"～"+r.hi+"歳",percent(r.value),r.payout?percent(r.payout.male)+"／"+percent(r.payout.female):"—",r.method].entries()){
    const td=node("td",t,i===5?"rate":"");if(i===5&&r.note)td.append(node("small",r.note));tr.append(td);
   }
   body.append(tr);
  }
 }
 el("currency").addEventListener("change",render);el("product").addEventListener("change",render);render();
}
run().catch(()=>{el("summary").textContent="確認できませんでした。再読み込みしてください。";});
})(window);
