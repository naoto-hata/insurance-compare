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
assert.match(index,/src="\.\/automation\/v117-rate-bridge\.js"/);
assert.match(index,/await window\.integrateV117OfficialRates\(page\)/);
assert.ok(index.indexOf("Checksum mismatch")<index.indexOf("integrateV117OfficialRates(page)"),
  "Source hash must be checked before rate integration");
console.log("PASS: 54 verified current rates inserted only in single-premium PRODUCTS model; remaining 5 old rates retained as history, other 5 products and rest of legacy document untouched.");
