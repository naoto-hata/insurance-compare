// Audit the same rate validators and in-memory model integration used by the app.
// Archived app input is never written, logged or returned.
"use strict";
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const ctx={window:{}};
new vm.Script(read("automation/v117-rate-bridge.js")).runInNewContext(ctx,{timeout:2000});
const api=ctx.window.__v117RateBridgeTest;
const files=[["manulife",["enjoy","connect"]],["sony",["sony"]],["fwd",["fwd"]],["gib",["gib"]],["metlife",["sunny","bewithusd"]]];
// Adapt the locally generated, fixed-format text-only table to parseRows.
class RatePageDOM{
  parseFromString(raw){
    const table=raw.match(/<div class="wrap" id="rate-table"[^>]*>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/);
    const title=raw.match(/<p class="note"><strong>([^<>]+)<\/strong>/);
    const rows=table?[...table[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m=>({
      querySelectorAll(sel){
        if(sel!=="td")throw Error("unexpected cell selector");
        return [...m[1].matchAll(/<td(?: class="num")?>([^<>]*)<\/td>/g)].map(x=>({textContent:x[1]}));
      }
    })):[];
    return {
      querySelector(sel){
        if(sel==="#rate-table")return table?{}:null;
        if(sel==="p.note strong")return title?{textContent:title[1]}:null;
        throw Error("unexpected selector");
      },
      querySelectorAll(sel){if(sel!=="#rate-table tbody tr")throw Error("unexpected row selector");return rows;}
    };
  }
}
function audit(archive,today){
 const active={},missing=[];
 let page=archive,coreCount=0;
 try{
   const core=api.parseRows(read("rates-current.html"),RatePageDOM,today);
   page=api.applyRows(page,core);
   for(const r of core.rows)active[r.id]=(active[r.id]||0)+1;
   coreCount=core.rows.length;
 }catch(e){missing.push("present","receive","moon");}
 let batches=[];
 for(const [name,ids] of files){
   try{batches.push(...api.parseSupplement(JSON.parse(read("rates/"+name+"-reviewed.json")),today).filter(b=>ids.includes(b.id)));}
   catch(e){/* Missing or invalid source must not count as current. */}
 }
 let applied=[];
 try{applied=api.applySupplement(page,batches).appliedIds;}catch(e){/* No approved model on failure. */}
 for(const b of batches)if(applied.includes(b.id))active[b.id]=b.rows.length;
 for(const [,ids] of files)for(const id of ids)if(!applied.includes(id))missing.push(id);
 return {active_products:Object.keys(active).sort(),active_rate_records:Object.values(active).reduce((a,b)=>a+b,0),
   direct_rate_records:coreCount,reviewed_rate_records:Object.values(active).reduce((a,b)=>a+b,0)-coreCount,
   current_rates_by_product:active,missing_previously_supported_products:missing,
   pending_development_products:["bewithjpy","upside","medicare"]};
}
try{
 const today=process.argv[2];
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(today||""))throw Error("invalid date");
 const archive=fs.readFileSync(0,"utf8");
 console.log(JSON.stringify(audit(archive,today)));
}catch(e){console.error("Rate bridge audit failed; no source content logged.");process.exitCode=1;}
