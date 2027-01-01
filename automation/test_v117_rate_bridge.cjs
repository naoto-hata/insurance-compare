// Validate the real v117 document and its 54-cell in-memory rate integration.
// Read only: never writes legacy embedded PDFs, customer material or preview HTML.
"use strict";
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const ROOT=path.resolve(__dirname,"..");
const ratesFile=process.argv[2]||path.join(ROOT,"rates-current.html");
const publicRates=fs.readFileSync(ratesFile,"utf8");
const parsedPublic=publicRates.match(/<tbody>([\s\S]*?)<\/tbody>/);
assert.ok(parsedPublic,"Verified rate-only table missing");
const start=publicRates.match(/const begins='(20\d{2}-\d{2}-\d{2})';/)[1];
const end=publicRates.match(/const expires='(20\d{2}-\d{2}-\d{2})';/)[1];
assert.match(start,/^20\d{2}-\d{2}-\d{2}$/);
assert.match(end,/^20\d{2}-\d{2}-\d{2}$/);
const all=[...parsedPublic[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)];
const expected={present:22,receive:30,moon:2};
const mapping={"プレミアプレゼント5":"present","プレミアレシーブ2":"receive","Moonshot（ムーンショット）":"moon"};
const currency={"米ドル":"USD","豪ドル":"AUD","円":"JPY"};
const rows=all.map(x=>{
  const cols=[...x[1].matchAll(/<td(?:\s[^>]*)?>([\s\S]*?)<\/td>/g)].map(m=>m[1]);
  assert.equal(cols.length,8);
  const age=cols[5].match(/^(\d+)～(\d+)歳$/);
  assert.ok(age);
  const payout=cols[7]==="—"?null:cols[7].match(/^(\d+(?:\.\d+)?)%／(\d+(?:\.\d+)?)%$/);
  assert.ok(cols[7]==="—"||payout);
  return {id:mapping[cols[1]],currency:currency[cols[2]],label:cols[3],term:cols[4],
    lo:Number(age[1]),hi:Number(age[2]),value:Number(cols[6].replace("%","")),
    payout:payout?{male:Number(payout[1]),female:Number(payout[2])}:null,
    period:start+"～"+end};
});
assert.equal(rows.length,54);
const ctx={window:{}};
const source=fs.readFileSync(path.join(ROOT,"automation/v117-rate-bridge.js"),"utf8");
new vm.Script(source,{filename:"v117-rate-bridge.js"}).runInNewContext(ctx,{timeout:2000});
const api=ctx.window.__v117RateBridgeTest;
assert.ok(api && api.applyRows);
let parts=[];
for(let i=0;i<32;i++){
  const chunk=fs.readFileSync(path.join(ROOT,"v117","part"+String(i).padStart(3,"0")+".js"),"utf8");
  const match=chunk.match(/^window\.__insuranceV117\.push\(([\s\S]*)\);\s*$/);
  assert.ok(match);
  parts.push(JSON.parse(match[1]));
}
const original=parts.join("");
assert.equal(original.length,11251223);
function getProducts(page){
 const prefix="const PRODUCTS=",p=page.indexOf(prefix),e=page.indexOf("];",p);
 assert.ok(p>0&&e>p);
 return JSON.parse(api.decoded(page.slice(p+prefix.length,e+1)));
}
const before=getProducts(original);
const modified=api.applyRows(original,{rows,start,end});
const after=getProducts(modified);
assert.equal(after.length,13);
for(const p of after){
 const b=before.find(x=>x.id===p.id);
 assert.ok(b);
 if(!Object.hasOwn(expected,p.id)){
  if(["sunny","bewithusd","bewithjpy","enjoy","connect"].includes(p.id)){
    assert.ok(JSON.stringify(p.rates)===JSON.stringify(b.rates),"Historical rates changed: "+p.id);
    assert.match(p.missingReason,/公式利率確認待ち/);
    assert.match(p.missingReason,/旧版（履歴）/);
    assert.match(p.rateChecked,/未確認/);
    assert.ok(!p.rates.some(r=>r.period===start+"～"+end),"Unverified current-period rates present");
  }else{
    assert.ok(JSON.stringify(p)===JSON.stringify(b),"Other product changed: "+p.id);
  }
 }else{
  const current=p.rates.filter(r=>r.period===start+"～"+end);
  assert.equal(current.length,expected[p.id],"Missing current source rows "+p.id);
  for(const entry of current){
   assert.ok(rows.some(x=>x.id===p.id&&x.currency===entry.currency&&x.label===entry.label&&
     x.term===entry.term&&x.lo===entry.lo&&x.hi===entry.hi&&x.value===entry.value),
     "Unverified rate in current model");
  }
 }
}
// All original document sections outside the single PRODUCTS model remain byte-identical.
const token="const PRODUCTS=",a=original.indexOf(token),b=original.indexOf("];",a)+1;
const aa=modified.indexOf(token),bb=modified.indexOf("];",aa)+1;
assert.ok(modified.slice(0,aa)===original.slice(0,a),"Source before rate model changed");
assert.ok(modified.slice(bb)===original.slice(b),"Source after rate model changed");
assert.throws(()=>api.applyRows(original,{rows:rows.slice(1),start,end}),/incomplete|unapproved rate count/i);
const bogus=rows.map(x=>({...x}));
bogus[0]={...bogus[0],label:"unverified fake plan"};
assert.throws(()=>api.applyRows(original,{rows:bogus,start,end}),/known v117 dimension/i);
const index=fs.readFileSync(path.join(ROOT,"index.html"),"utf8");
assert.match(index,/src="\.\/automation\/v117-rate-bridge\.js\?v=20261228-source-period"/);
assert.match(index,/await window\.integrateV117OfficialRates\(page\)/);
assert.ok(index.indexOf("Checksum mismatch")<index.indexOf("integrateV117OfficialRates(page)"),
  "Source hash must be checked before rate integration");
console.log("PASS: 54 verified current rates inserted only in single-premium PRODUCTS model; remaining 5 old rates retained as history, other 5 products and rest of legacy document untouched.");

const supplementDoc=JSON.parse(fs.readFileSync(path.join(ROOT,"rates/manulife-reviewed.json"),"utf8"));
// Validate each product against its own actual published period, then normalize dates
// in a test-only copy to exercise combined/independent application.
for(const [id,p] of Object.entries(supplementDoc.products)){
  const single=api.parseSupplement({schema_version:1,products:{[id]:p}},p.checked_on);
  assert.equal(single.length,1,"Invalid reviewed product "+id);
}
const reviewedDay="2026-12-16";
for(const p of Object.values(supplementDoc.products)){
  p.effective_from="2026-12-16";p.effective_through="2026-12-31";p.checked_on=reviewedDay;
  p.source_period_label="2026年12月16日から2026年12月31日";
}
const batches=api.parseSupplement(supplementDoc,reviewedDay);
assert.equal(batches.length,2);
assert.equal(batches.reduce((n,b)=>n+b.rows.length,0),19);
const extra=api.applySupplement(modified,batches);
assert.equal(extra.count,2);
const extended=getProducts(extra.page);
for(const b of batches){
  const p=extended.find(p=>p.id===b.id);
  const rates=p.rates.filter(r=>r.period===b.start+"～"+b.end);
  assert.equal(rates.length,b.rows.length);
  for(const r of rates)assert.ok(b.rows.some(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value));
}
for(const p of extended.filter(p=>!["enjoy","connect"].includes(p.id))){
  assert.equal(JSON.stringify(p),JSON.stringify(after.find(x=>x.id===p.id)));
}
assert.equal(api.applySupplement(original,batches).count,2,"Supplement can update independently of core");
const outdated=JSON.parse(JSON.stringify(supplementDoc));
outdated.products.enjoy.effective_through="2026-01-15";
assert.equal(api.parseSupplement(outdated,reviewedDay).length,1);
for(const id of ["enjoy","connect"]){
  const stale=JSON.parse(JSON.stringify(supplementDoc));
  stale.products[id].source_period_label="2026年12月1日から2026年12月15日";
  assert.deepEqual(Array.from(api.parseSupplement(stale,reviewedDay),b=>b.id),[id==="enjoy"?"connect":"enjoy"]);
  delete stale.products[id].source_period_label;
  assert.equal(api.parseSupplement(stale,reviewedDay).length,1);
}
const duplicate=JSON.parse(JSON.stringify(supplementDoc));
duplicate.products.connect.rates[0]=duplicate.products.connect.rates[1];
assert.equal(api.parseSupplement(duplicate,reviewedDay).length,1);
const altered=JSON.parse(JSON.stringify(supplementDoc));
altered.products.enjoy.rates[0].value+=0.01;
assert.equal(api.parseSupplement(altered,reviewedDay).length,1);
const tomorrow=new Date(Date.parse(supplementDoc.products.enjoy.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement(supplementDoc,tomorrow).length,0);
console.log("PASS: 19 browser-reviewed Manulife conditions; independent period, duplicate and numeric gates.");

const sonyDoc=JSON.parse(fs.readFileSync(path.join(ROOT,"rates/sony-reviewed.json"),"utf8"));
const sonyDay=sonyDoc.products.sony.checked_on;
const sonyBatch=api.parseSupplement(sonyDoc,sonyDay);
assert.equal(sonyBatch.length,1);
assert.equal(sonyBatch[0].rows.length,10);
const sonyExtra=api.applySupplement(extra.page,sonyBatch);
assert.equal(sonyExtra.count,1);
const combined=getProducts(sonyExtra.page);
const sonyProduct=combined.find(p=>p.id==="sony");
assert.equal(sonyProduct.rateurl,"https://www.sonylife.co.jp/rate/accumulation_interest_rate");
const sonyRates=sonyProduct.rates.filter(r=>r.period===sonyBatch[0].start+"～"+sonyBatch[0].end);
assert.equal(sonyRates.length,10);
for(const r of sonyRates){
  assert.ok(sonyBatch[0].rows.some(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value));
  assert.match(r.extra,/特約付加時/);
}
for(const p of combined.filter(p=>p.id!=="sony"))assert.equal(JSON.stringify(p),JSON.stringify(extended.find(x=>x.id===p.id)));
const badSony=JSON.parse(JSON.stringify(sonyDoc));
badSony.products.sony.source_url="https://example.com";
assert.equal(api.parseSupplement(badSony,sonyDay).length,0);
badSony.products.sony.source_url=sonyDoc.products.sony.source_url;
badSony.products.sony.rates.pop();
assert.equal(api.parseSupplement(badSony,sonyDay).length,0);
const sonyExpired=new Date(Date.parse(sonyDoc.products.sony.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement(sonyDoc,sonyExpired).length,0);
console.log("PASS: 10 independently browser-reviewed Sony conditions with rider caveat and expiry.");

const fwdDoc=JSON.parse(fs.readFileSync(path.join(ROOT,"rates/fwd-reviewed.json"),"utf8"));
const fwdDay=fwdDoc.products.fwd.checked_on;
const fwdBatch=api.parseSupplement(fwdDoc,fwdDay);
assert.equal(fwdBatch.length,1);
assert.equal(fwdBatch[0].rows.length,3);
const fwdExtra=api.applySupplement(sonyExtra.page,fwdBatch);
assert.equal(fwdExtra.count,1);
const finalProducts=getProducts(fwdExtra.page);
const fwdProduct=finalProducts.find(p=>p.id==="fwd");
assert.equal(fwdProduct.rateurl,"https://customer2.fwdlife.co.jp/ConservationWS/H2010/show.do");
const fwdRates=fwdProduct.rates.filter(r=>r.period===fwdBatch[0].start+"～"+fwdBatch[0].end);
assert.equal(fwdRates.length,3);
for(const r of fwdRates){
  const src=fwdBatch[0].rows.find(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value);
  assert.ok(src);
  assert.equal(r.extra,src.reviewExtra);
  assert.match(r.extra,/一時払保険料全体の利回りではありません/);
}
for(const p of finalProducts.filter(p=>p.id!=="fwd"))assert.equal(JSON.stringify(p),JSON.stringify(combined.find(x=>x.id===p.id)));
const badFwd=JSON.parse(JSON.stringify(fwdDoc));
const invalidVariable=badFwd.products.fwd.rates[0].variable_percent===100?99:100;
badFwd.products.fwd.rates[0].variable_percent=invalidVariable;
badFwd.products.fwd.rates[0].variable_source_text=invalidVariable+"%";
assert.equal(api.parseSupplement(badFwd,fwdDay).length,0);
const staleFwd=JSON.parse(JSON.stringify(fwdDoc));
staleFwd.products.fwd.source_period_label="2000年1月1日～2000年1月15日";
assert.equal(api.parseSupplement(staleFwd,fwdDay).length,0);
delete staleFwd.products.fwd.source_period_label;
assert.equal(api.parseSupplement(staleFwd,fwdDay).length,0);
const fwdExpired=new Date(Date.parse(fwdDoc.products.fwd.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement(fwdDoc,fwdExpired).length,0);
console.log("PASS: 3 FWD current rate and allocation rows with correct rate basis and expiry.");

const gibDoc=JSON.parse(fs.readFileSync(path.join(ROOT,"rates/gib-reviewed.json"),"utf8"));
const gibDay=gibDoc.products.gib.checked_on;
const gibBatch=api.parseSupplement(gibDoc,gibDay);
assert.equal(gibBatch.length,1);
assert.equal(gibBatch[0].rows.length,6);
const gibExtra=api.applySupplement(fwdExtra.page,gibBatch);
assert.equal(gibExtra.count,1);
const gibProducts=getProducts(gibExtra.page);
const gibProduct=gibProducts.find(p=>p.id==="gib");
assert.equal(gibProduct.rateurl,gibDoc.products.gib.source_url);
const gibRates=gibProduct.rates.filter(r=>r.period===gibBatch[0].start+"～"+gibBatch[0].end);
assert.equal(gibRates.length,6);
for(const r of gibRates){
  const source=gibBatch[0].rows.find(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value);
  assert.ok(source);
  assert.equal(r.extra,source.reviewExtra);
  assert.match(r.extra,/一般代理店・新規契約用/);
  assert.match(r.extra,/実質的な利回り（参考値）/);
}
for(const p of gibProducts.filter(p=>p.id!=="gib"))assert.equal(JSON.stringify(p),JSON.stringify(finalProducts.find(x=>x.id===p.id)));
for(const mutate of [
 p=>p.source_channel="銀行窓口",
 p=>p.source_section="最新の基準利率",
 p=>p.source_period_label="2000年1月1日から2000年1月15日",
 p=>p.rates.pop(),
 p=>p.rates[0]=p.rates[1],
 p=>p.rates[0].effective_yield_percent+=0.01,
 p=>{p.rates[2].effective_yield_percent=p.rates[2].value;p.rates[2].effective_yield_source_text=p.rates[2].source_value_text;},
 p=>p.rates[4].upper_limit_marker="*",
 p=>p.rates[0].hi=90
]){
  const bad=JSON.parse(JSON.stringify(gibDoc));mutate(bad.products.gib);
  assert.equal(api.parseSupplement(bad,gibDay).length,0);
}
const gibExpired=new Date(Date.parse(gibDoc.products.gib.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement(gibDoc,gibExpired).length,0);
console.log("PASS: 6 Gibraltar general-agency new-contract conditions, separate effective yield, cap and expiry.");

const sunnyDoc=JSON.parse(fs.readFileSync(path.join(ROOT,"rates/metlife-reviewed.json"),"utf8"));
const sunnyDay=sunnyDoc.products.sunny.checked_on;
const sunnyBatch=api.parseSupplement({schema_version:1,products:{sunny:sunnyDoc.products.sunny}},sunnyDay);
assert.equal(sunnyBatch.length,1);
assert.equal(sunnyBatch[0].rows.length,26);
const sunnyExtra=api.applySupplement(gibExtra.page,sunnyBatch);
assert.equal(sunnyExtra.count,1);
const sunnyProducts=getProducts(sunnyExtra.page),sunnyProduct=sunnyProducts.find(p=>p.id==="sunny");
assert.equal(sunnyProduct.rateurl,sunnyDoc.products.sunny.source_url);
const sunnyRates=sunnyProduct.rates.filter(r=>r.period===sunnyBatch[0].start+"～"+sunnyBatch[0].end);
assert.equal(sunnyRates.length,26);
assert.equal(sunnyRates.filter(r=>r.currency==="USD"&&r.term==="5年").length,4);
assert.equal(sunnyRates.filter(r=>r.currency==="AUD"&&r.term==="10年").length,4);
assert.equal(sunnyRates.filter(r=>r.label.startsWith("基準利率")&&r.lo===60&&r.hi===90&&r.payout===null).length,2);
for(const r of sunnyRates)assert.ok(sunnyBatch[0].rows.some(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value&&x.reviewExtra===r.extra));
for(const p of sunnyProducts.filter(p=>p.id!=="sunny"))assert.deepEqual(p,gibProducts.find(x=>x.id===p.id));
for(const mutate of [
 p=>p.source_url="https://www.metlife.co.jp/lf1/ahp805/08.html",
 p=>p.source_channel="銀行窓口",p=>p.source_sections.pop(),p=>p.source_conditions_url="https://example.com",
 p=>p.source_period_label="2000年1月1日～2000年1月15日",p=>p.rates.pop(),p=>p.rates[0]=p.rates[1],
 p=>p.rates[0].hi=90,p=>p.rates[24].lo=0,p=>p.rates[0].value+=0.01
]){const bad={schema_version:1,products:{sunny:JSON.parse(JSON.stringify(sunnyDoc.products.sunny))}};mutate(bad.products.sunny);assert.equal(api.parseSupplement(bad,sunnyDay).length,0);}
const sunnyExpired=new Date(Date.parse(sunnyDoc.products.sunny.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement({schema_version:1,products:{sunny:sunnyDoc.products.sunny}},sunnyExpired).length,0);
console.log("PASS: 26 Sunny general-agency rate conditions, course/age/bonus/term distinction and expiry.");

const usdDoc={schema_version:1,products:{bewithusd:sunnyDoc.products.bewithusd}};
const usdDay=usdDoc.products.bewithusd.checked_on,usdBatch=api.parseSupplement(usdDoc,usdDay);
assert.equal(usdBatch.length,1);
assert.equal(usdBatch[0].rows.length,5);
const usdExtra=api.applySupplement(sunnyExtra.page,usdBatch);
assert.equal(usdExtra.count,1);
const usdProducts=getProducts(usdExtra.page),usdProduct=usdProducts.find(p=>p.id==="bewithusd");
const usdRates=usdProduct.rates.filter(r=>r.period===usdBatch[0].start+"～"+usdBatch[0].end);
assert.equal(usdRates.length,5);
assert.equal(usdRates.filter(r=>r.term==="終身").length,3);
assert.equal(usdRates.filter(r=>r.term==="20年"&&r.lo===40&&r.hi===85).length,1);
for(const r of usdRates)assert.ok(usdBatch[0].rows.some(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value&&x.reviewExtra===r.extra));
for(const p of usdProducts.filter(p=>p.id!=="bewithusd"))assert.deepEqual(p,sunnyProducts.find(x=>x.id===p.id));
for(const mutate of [p=>p.source_channel="銀行窓口",p=>p.section_period_labels[1]="2000年1月1日～2000年1月15日",p=>p.rates.pop(),p=>p.rates[1].lo=0,p=>p.rates[4].hi=89,p=>p.rates[0]=p.rates[1]]){
 const bad=JSON.parse(JSON.stringify(usdDoc));mutate(bad.products.bewithusd);assert.equal(api.parseSupplement(bad,usdDay).length,0);
}
const usdExpired=new Date(Date.parse(usdDoc.products.bewithusd.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement(usdDoc,usdExpired).length,0);
console.log("PASS: 5 Be With You Plus II USD general-agency base-rate conditions, all 3 plans and dates independently checked.");

const jpyDoc={schema_version:1,products:{bewithjpy:sunnyDoc.products.bewithjpy}};
const jpyDay=jpyDoc.products.bewithjpy.checked_on,jpyBatch=api.parseSupplement(jpyDoc,jpyDay);
assert.equal(jpyBatch.length,1);
assert.equal(jpyBatch[0].rows.length,4);
const jpyExtra=api.applySupplement(usdExtra.page,jpyBatch);
assert.equal(jpyExtra.count,1);
const jpyProducts=getProducts(jpyExtra.page),jpyProduct=jpyProducts.find(p=>p.id==="bewithjpy");
const jpyRates=jpyProduct.rates.filter(r=>r.period===jpyBatch[0].start+"～"+jpyBatch[0].end);
assert.equal(jpyRates.length,4);
assert.equal(jpyRates.filter(r=>r.term==="30年"&&r.hi===75).length,2);
assert.equal(jpyRates.filter(r=>r.term==="15年"&&r.lo===76&&r.hi===85).length,2);
for(const r of jpyRates)assert.ok(jpyBatch[0].rows.some(x=>x.currency===r.currency&&x.term===r.term&&x.label===r.label&&x.lo===r.lo&&x.hi===r.hi&&x.value===r.value&&x.reviewExtra===r.extra));
for(const p of jpyProducts.filter(p=>p.id!=="bewithjpy"))assert.deepEqual(p,usdProducts.find(x=>x.id===p.id));
for(const mutate of [p=>p.source_channel="銀行窓口",p=>p.section_period_labels[1]="2000年1月1日～2000年1月15日",p=>p.section_minimum_guarantees.reverse(),p=>p.rates.pop(),p=>p.rates[2].lo=0,p=>p.rates[1].term="30年",p=>p.rates[0]=p.rates[1],p=>{p.rates[0].value=0.1;p.rates[0].source_value_text="0.10%";}]){
 const bad=JSON.parse(JSON.stringify(jpyDoc));mutate(bad.products.bewithjpy);assert.equal(api.parseSupplement(bad,jpyDay).length,0);
}
const jpyExpired=new Date(Date.parse(jpyDoc.products.bewithjpy.effective_through+"T00:00:00Z")+86400000).toISOString().slice(0,10);
assert.equal(api.parseSupplement(jpyDoc,jpyExpired).length,0);
console.log("PASS: 4 Be With You Plus II JPY general-agency base-rate conditions, two plan dates, age, term and minimum guarantee independently checked.");

const statusPage=api.applyPendingStatus(gibExtra.page,["present","receive","moon","enjoy","connect","sony","fwd","gib"],"2026-12-16");
const statuses=getProducts(statusPage);
for(const p of statuses){
  const b=gibProducts.find(x=>x.id===p.id);
  assert.deepEqual(p.rates,b.rates,"Status refresh changed numeric records "+p.id);
  if(["sunny","bewithusd","bewithjpy","upside","medicare"].includes(p.id)){
    assert.match(p.missingReason,p.id==="medicare"?/2026\/12\/01～2026\/12\/31/:/2026\/12\/16～2026\/12\/31/);
    assert.match(p.missingReason,/公式利率確認待ち/);
    assert.match(p.rateChecked,/未確認/);
  }else assert.deepEqual(p,b);
}
assert.match(statuses.find(p=>p.id==="sunny").rateReview,/米ドル5年・豪ドル10年/);
assert.equal(statuses.find(p=>p.id==="upside").rateurl,"https://www.axa.co.jp/product/saving/spw/");
assert.match(statuses.find(p=>p.id==="upside").rateReview,/毎月1日・16日設定/);
assert.match(statuses.find(p=>p.id==="upside").rateReview,/保証率・通貨・積立利率期間/);
assert.match(statuses.find(p=>p.id==="medicare").rateReview,/毎月1日/);
const next=getProducts(api.applyPendingStatus(original,[],"2027-01-01"));
for(const p of next){
  assert.match(p.rateChecked,p.id==="medicare"?/未確認（2027\/01\/01～2027\/01\/31）/:/未確認（2027\/01\/01～2027\/01\/15）/);
  assert.deepEqual(p.rates,before.find(x=>x.id===p.id).rates);
}
console.log("PASS: all 13 products get current review statuses even when source fetch fails; numeric history untouched.");

const overviewCtx={window:{}};
new vm.Script(fs.readFileSync(path.join(ROOT,"automation/rates-overview.js"),"utf8")).runInNewContext(overviewCtx);
const overview=overviewCtx.window.__rateOverviewTest;
assert.equal(overview.catalog.length,13);
assert.match(overview.catalog.find(p=>p[0]==="upside")[3],/毎月1日・16日設定/);
assert.match(overview.catalog.find(p=>p[0]==="upside")[3],/保証率・通貨・積立利率期間/);
let visibleDay="2026-12-31",clears=0;
const checkOpenPeriod=overview.makePeriodGuard("2026-12-16","2026-12-31",()=>visibleDay,()=>clears++);
assert.equal(checkOpenPeriod(),true);
assert.equal(clears,0);
visibleDay="2027-01-01";
assert.equal(checkOpenPeriod(),false);
assert.equal(clears,1);
assert.equal(checkOpenPeriod(),false);
visibleDay="2026-12-31";
assert.equal(checkOpenPeriod(),false);
assert.equal(clears,1);
console.log("PASS: opened overview invalidates its displayed period once, including New Year and resumed tabs.");
assert.equal(JSON.stringify(overview.period("2028-02-16","medicare")),JSON.stringify(["2028-02-01","2028-02-29"]));
assert.equal(JSON.stringify(overview.period("2026-12-16","gib")),JSON.stringify(["2026-12-16","2026-12-31"]));
// Product-by-product renewal across New Year must never invalidate a valid
// sibling or carry the old sibling's rate into January. Dates are simulated
// in this in-memory test only, not published as reviewed rates.
const mixed=JSON.parse(JSON.stringify(sunnyDoc));
function setTestPeriod(p,from,to){
 const label=s=>{const [y,m,d]=s.split("-").map(Number);return y+"年"+m+"月"+d+"日";};
 p.effective_from=from;p.effective_through=to;p.checked_on=from;
 const periodLabel=label(from)+"～"+label(to);
 p.source_period_label=periodLabel;
 if(p.section_period_labels)p.section_period_labels=p.section_period_labels.map(()=>periodLabel);
}
for(const p of Object.values(mixed.products))setTestPeriod(p,"2026-12-16","2026-12-31");
setTestPeriod(mixed.products.bewithjpy,"2027-01-01","2027-01-15");
const decMetlife=api.parseSupplement(mixed,"2026-12-31");
assert.equal(decMetlife.length,2);
assert.equal(decMetlife.reduce((n,b)=>n+b.rows.length,0),31);
const janMetlife=api.parseSupplement(mixed,"2027-01-01");
assert.equal(janMetlife.length,1);
assert.equal(janMetlife[0].id,"bewithjpy");
assert.equal(janMetlife[0].rows.length,4);
assert.equal(api.applySupplement(original,janMetlife).count,1);
assert.equal(api.parseSupplement(mixed,"2027-01-16").length,0);
setTestPeriod(mixed.products.bewithusd,"2027-01-01","2027-01-15");
const janTwo=api.parseSupplement(mixed,"2027-01-01");
assert.equal(janTwo.length,2);
assert.equal(janTwo.reduce((n,b)=>n+b.rows.length,0),9);
assert.equal(overview.collect(null,janTwo,"2027-01-01").length,9);
assert.equal(overview.collect(null,janTwo,"2027-01-16").length,0);
console.log("PASS: staggered MetLife renewal across New Year preserves only independently current products.");

const snapshotCore={rows,start:"2026-12-16",end:"2026-12-31"};
const snapshotBatches=[...batches,...sonyBatch,...fwdBatch,...gibBatch,...sunnyBatch,...usdBatch,...jpyBatch].map(b=>({...b,start:"2026-12-16",end:"2026-12-31"}));
const overviewRows=overview.collect(snapshotCore,snapshotBatches,"2026-12-16");
assert.equal(overviewRows.length,127);
assert.equal(new Set(overviewRows.map(r=>r.id)).size,11);
assert.equal(overview.collect(snapshotCore,snapshotBatches,"2027-01-01").length,0);
assert.equal(overview.collect(null,snapshotBatches,"2026-12-16").length,73);
const overviewHtml=fs.readFileSync(path.join(ROOT,"rates-overview.html"),"utf8");
assert.match(overviewHtml,/rates-current\.html/);
assert.match(overviewHtml,/automation\/v117-rate-bridge\.js\?v=20261228-source-period/);
assert.match(overviewHtml,/automation\/rates-overview\.js\?v=20261227-expiry/);
console.log("PASS: all-product overview displays 127 verified rows, expires current data, and supports independent reviewed-source fallback.");
