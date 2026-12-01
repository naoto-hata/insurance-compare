/* Rate-only bridge for v117's sandboxed single-premium comparison.
   Updates only 54 independently verified, public rate rows IN MEMORY.
   Never stores/renders/exports embedded private source documents. */
(function(root){
"use strict";
const PRODUCTS={present:["第一フロンティア生命","プレミアプレゼント5",22],receive:["第一フロンティア生命","プレミアレシーブ2",30],moon:["オリックス生命","Moonshot（ムーンショット）",2]};
const CURRENCY={"米ドル":"USD","豪ドル":"AUD","円":"JPY"};
const ROW_RE=/^\s*(\d+)～(\d+)歳\s*$/;
const VALUE_RE=/^(\d+(?:\.\d{1,2})?)%$/;
const PAY_RE=/^(\d+(?:\.\d{1,2})?)%／(\d+(?:\.\d{1,2})?)%$/;
const PERIOD_RE=/^20\d{2}-\d{2}-\d{2}$/;
function decoded(s) {
  return s.replace(/&quot;|&#34;|&#x27;|&#39;|&lt;|&gt;|&amp;/g,x=>({"&quot;":'"',"&#34;":'"',"&#x27;":"'","&#39;":"'","&lt;":"<","&gt;":">","&amp;":"&"}[x]));
}
function encoded(s) {
  return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#x27;");
}
function key(id,currency,label,term,lo,hi){return [id,currency,label,term,lo,hi].join("\u001f");}
function nowJst() {
  const p=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const x=Object.fromEntries(p.map(q=>[q.type,q.value]));
  return x.year+"-"+x.month+"-"+x.day;
}
function parseRows(text,DOMParserCtor,today) {
  const doc=new DOMParserCtor().parseFromString(text,"text/html");
  const date=doc.querySelector("#rate-table");
  const source=text.match(/const begins='(20\d{2}-\d{2}-\d{2})';[\s\S]*?const expires='(20\d{2}-\d{2}-\d{2})';/);
  if(!date||!source||!PERIOD_RE.test(source[1])||!PERIOD_RE.test(source[2]))throw Error("rate period missing");
  const start=source[1],end=source[2],day=today||nowJst();
  if(day<start||day>end)throw Error("official rates outside applicability period");
  const head=doc.querySelector("p.note strong");
  const [y,m,d]=start.split("-").map(Number),[ey,em,ed]=end.split("-").map(Number);
  const expected="対象："+y+"年"+m+"月"+d+"日～"+em+"月"+ed+"日";
  if(!head||head.textContent.trim()!==expected||y!==ey)throw Error("date text inconsistent");
  const rows=[...doc.querySelectorAll("#rate-table tbody tr")];
  if(rows.length!==54)throw Error("incomplete verified rate table");
  const counts={present:0,receive:0,moon:0};
  const seen=new Set(),out=[];
  for(const row of rows){
    const cells=[...row.querySelectorAll("td")].map(n=>n.textContent.trim());
    if(cells.length!==8)throw Error("unexpected table shape");
    const [company,name,currencyText,label,term,ageText,valueText,payoutText]=cells;
    const id=Object.keys(PRODUCTS).find(id=>PRODUCTS[id][0]===company&&PRODUCTS[id][1]===name);
    const currency=CURRENCY[currencyText],age=ageText.match(ROW_RE),value=valueText.match(VALUE_RE);
    if(!id||!currency||!age||!value)throw Error("unexpected official rate cell");
    const lo=Number(age[1]),hi=Number(age[2]),v=Number(value[1]);
    if(lo>hi||lo<0||hi>120||v>20)throw Error("invalid numeric rate");
    let payout=null;
    if(payoutText!=="—") {
      const pay=payoutText.match(PAY_RE);
      if(!pay||Number(pay[1])>20||Number(pay[2])>20)throw Error("invalid payout rates");
      payout={male:Number(pay[1]),female:Number(pay[2])};
    }
    const k=key(id,currency,label,term,lo,hi);
    if(seen.has(k))throw Error("duplicate official rate cell");
    seen.add(k);counts[id]++;
    out.push({id,currency,label,term,lo,hi,value:v,payout,period:start+"～"+end});
  }
  if(Object.keys(PRODUCTS).some(id=>counts[id]!==PRODUCTS[id][2]))throw Error("incomplete insurer conditions");
  return {rows:out,start,end};
}
function applyRows(page,approved) {
  if(typeof page!=="string"||page.length!==11251223)throw Error("v117 source changed");
  // Other v117 tabs can use the same variable name. Scope the search to
  // the sandboxed iframe titled "一時払・外貨建／円建 比較" only.
  const frameStart=page.indexOf('<iframe id="single"');
  const frameEnd=page.indexOf("</iframe>",frameStart);
  const mark="const PRODUCTS=",begin=page.indexOf(mark,frameStart);
  const end=page.indexOf("];",begin+mark.length);
  if(frameStart<0||frameEnd<0||begin<frameStart||end<begin||end>frameEnd)
    throw Error("v117 single-premium model changed");
  const source=page.slice(begin+mark.length,end+1);
  const products=JSON.parse(decoded(source));
  if(!Array.isArray(products)||products.length!==13)throw Error("v117 product catalog changed");
  const planned=new Map(),counts={present:0,receive:0,moon:0};
  for(const row of approved.rows){
    if(!Object.hasOwn(PRODUCTS,row.id))throw Error("unapproved product");
    const p=products.find(x=>x.id===row.id);
    if(!p||p.name!==PRODUCTS[row.id][1]||p.company!==PRODUCTS[row.id][0])throw Error("mismatched product");
    const past=p.rates.filter(r=>r.currency===row.currency&&r.label===row.label&&r.term===row.term&&r.lo===row.lo&&r.hi===row.hi);
    if(!past.length)throw Error("rate has no known v117 dimension");
    const original=past[0];
    const item={...original,value:row.value,payout:row.payout,period:row.period,
      extra:"公式掲載情報と54条件を照合済み。募集・申込時は必ず最新の設計書で確認。"};
    const k=key(row.id,row.currency,row.label,row.term,row.lo,row.hi);
    if(planned.has(k))throw Error("repeated rate");
    planned.set(k,item);counts[row.id]++;
  }
  if(planned.size!==54||Object.keys(PRODUCTS).some(id=>counts[id]!==PRODUCTS[id][2]))throw Error("unapproved rate count");
  for(const id of Object.keys(PRODUCTS)){
    const p=products.find(p=>p.id===id);
    const updates=[...planned.entries()].filter(([k])=>k.startsWith(id+"\u001f")).map(([k,v])=>v);
    p.rates=[...updates,...p.rates.filter(r=>r.period!==approved.start+"～"+approved.end)];
    p.rateChecked=approved.start;
    p.rateReview="公式確認済みの利率54条件を適用期間内に自動反映。";
    p.missingReason="対象条件に利率が表示されない場合は、保険会社の公式設計書を確認。";
  }
  // MetLife (3) / Manulife (2): no independently verified rates for this
  // effective period. Explicitly replace stale NOVEMBER-facing review text
  // with current-period "confirmation pending", but NEVER change numeric
  // historic rates or pretend these five products were verified.
  const unverifiedIds=["sunny","bewithusd","bewithjpy","enjoy","connect"];
  for(const id of unverifiedIds){
    const p=products.find(x=>x.id===id);
    if(!p||!Array.isArray(p.rates))throw Error("Unverified insurer model changed");
    if(p.rates.some(r=>r.period===approved.start+"～"+approved.end))
      throw Error("Unreviewed rate values present for new period");
    const readable=approved.start.replaceAll("-","/")+"～"+approved.end.replaceAll("-","/");
    p.rateChecked="未確認（"+readable+"）";
    p.rateReview="対象期間 "+readable+" の利率は公式の全条件を照合できていないため確認待ち。11月以前の数字は現行利率ではありません。";
    p.missingReason="対象期間 "+readable+"：公式利率確認待ち。古い数字は「旧版（履歴）」でのみ参照可能。ご提案時は公式の利率表・設計書をご確認ください。";
  }
  const newModel=encoded(JSON.stringify(products));
  return page.slice(0,begin+mark.length)+newModel+page.slice(end+1);
}
async function integrate(page) {
  const abort=new AbortController(),kill=setTimeout(()=>abort.abort(),12000);
  try{
    const response=await fetch("./rates-current.html",{cache:"no-store",credentials:"omit",signal:abort.signal});
    if(!response.ok||response.url.split("?")[0]!==new URL("./rates-current.html",location.href).href)throw Error("verified source fetch failed");
    const raw=await response.text();
    if(raw.length>40000)throw Error("rate page unusually large");
    const approved=parseRows(raw,DOMParser);
    const updated=applyRows(page,approved);
    return {page:updated,applied:true,period:approved.start+"～"+approved.end};
  }catch(e){
    return {page,applied:false,period:null};
  }finally{clearTimeout(kill);}
}
root.integrateV117OfficialRates=integrate;
root.__v117RateBridgeTest={parseRows,applyRows,decoded,encoded};
})(window);
