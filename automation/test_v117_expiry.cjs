// Test the actual public page JavaScript across each published period boundary.
// No network, credentials, old v117 binary fragments, or artifact output.
const fs=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const path=require("node:path");
const html=fs.readFileSync(path.join(__dirname,"..","rates-current.html"),"utf8");
const index=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
assert.equal(scripts.length,1);
assert.equal((html.match(/<tr><td>/g)||[]).length,54);
assert.match(html,/id="rate-table" hidden style="display:none"/);
const begin=html.match(/const begins='(20\d{2}-\d{2}-\d{2})';/);
const end=html.match(/const expires='(20\d{2}-\d{2}-\d{2})';/);
assert.ok(begin && end);
const atJstMidnight=day=>Date.parse(day+"T00:00:00+09:00");
const dt=ms=>new Date(ms).toISOString();
function simulate(instant){
  const table={hidden:true,style:{display:"none"}};
  const notice={style:{display:"none"}};
  const callbacks={},timers=[];
  const document={
    addEventListener(name,callback){callbacks[name]=callback;},
    title:"利率一覧",
    getElementById(id){
      if(id==="rate-table")return table;
      if(id==="rate-expired")return notice;
      throw Error("Unexpected document lookup");
    }
  };
  let millis=Date.parse(instant);
  class FixedDate extends Date {
    constructor(...args){super(...(args.length?args:[millis]));}
    static now(){return millis;}
  }
  // Cold Intl initialization on shared Actions runners can exceed 1 second.
  // Keep a finite guard while preserving every boundary assertion.
  vm.runInNewContext(scripts[0][1],{Date:FixedDate,Intl,document,window:{addEventListener(name,callback){callbacks[name]=callback;}},setTimeout(callback,delay){timers.push({callback,when:millis+delay});},setInterval(callback){callbacks.interval=callback;}},{timeout:10000});
  return {table,notice,advance(to){millis=Date.parse(to);for(const t of timers)if(t.when<=millis)t.callback();},resume(to){millis=Date.parse(to);callbacks.visibilitychange();}};
}
let p=simulate(dt(atJstMidnight(begin[1])-60_000));
assert.equal(p.table.hidden,true);
p=simulate(dt(atJstMidnight(begin[1])));
assert.equal(p.table.hidden,false);
assert.equal(p.table.style.display,"block");
const oneDayAfterEnd=atJstMidnight(end[1])+86_400_000;
p=simulate(dt(oneDayAfterEnd-60_000));
assert.equal(p.table.hidden,false);
p=simulate(dt(oneDayAfterEnd));
assert.equal(p.table.hidden,true);
assert.equal(p.table.style.display,"none");
assert.equal(p.notice.style.display,"block");
// Already-open tabs must hide their published rates at the expiry boundary.
p=simulate(dt(oneDayAfterEnd-1000));
assert.equal(p.table.hidden,false);
p.advance(dt(oneDayAfterEnd));
assert.equal(p.table.hidden,true);
assert.equal(p.notice.style.display,"block");
p=simulate(dt(oneDayAfterEnd-1000));
p.resume(dt(oneDayAfterEnd+3600000));
assert.equal(p.table.hidden,true);
assert.equal(p.notice.style.display,"block");
assert.match(index,/一時払・利率一覧（全13商品）/);
assert.match(index,/rates-overview\.html/);
console.log("PASS: JST start/end boundaries, default-hidden expiry, evergreen v117 link.");
