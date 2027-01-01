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
    p.rateReview="対象期間 "+readable+" の利率は公式の全条件を照合できていないため確認待ち。過去の数字は現行利率ではありません。";
    p.missingReason="対象期間 "+readable+"：公式利率確認待ち。古い数字は「旧版（履歴）」でのみ参照可能。ご提案時は公式の利率表・設計書をご確認ください。";
  }
  const newModel=encoded(JSON.stringify(products));
  return page.slice(0,begin+mark.length)+newModel+page.slice(end+1);
}

const SUPPLEMENT={
  sunny:{name:"サニーガーデン プライム",company:"メットライフ生命",url:"https://www.metlife.co.jp/lf1/ahp800/08.html",archiveUrl:"https://www.metlife.co.jp/lf1/ahp805/08.html",
    directory:"https://www.metlife.co.jp/customer/pension/",conditions:"https://www.metlife.co.jp/content/dam/metlifecom/jp/corp/pdf/document/products/SPWL26.pdf#page=9",
    dims:[...["定期支払／任意受取","積立金増加"].flatMap(course=>["なし","あり"].flatMap(bonus=>[["USD",5,80],["USD",10,80],["USD",20,80],["AUD",10,80],["JPY",5,90],["JPY",10,90]].map(([c,t,hi])=>[c,"積立利率／"+course+"・更改あり・上乗せ"+bonus,t+"年",0,hi]))),
      ...["USD","JPY"].map(c=>[c,"基準利率／定期支払・任意受取・更改なし","終身",60,90])]},
  bewithusd:{name:"ビー ウィズ ユー プラスⅡ（米ドル建）",company:"メットライフ生命",url:"https://www.metlife.co.jp/lf1/ahp770/08.html",
    directory:"https://www.metlife.co.jp/customer/pension/",conditions:"https://www.metlife.co.jp/content/dam/metlifecom/jp/corp/pdf/document/products/BWYP2.pdf#page=10",
    dims:[["USD","基準利率／健康告知あり（米ドル建16）","20年",0,85],["USD","基準利率／健康告知なし（米ドル建21）","20年",40,85],["USD","基準利率／保障重視・健康告知なし（初期死亡保険金抑制型）","終身",60,69],["USD","基準利率／保障重視・健康告知なし（初期死亡保険金抑制型）","終身",70,80],["USD","基準利率／保障重視・健康告知なし（初期死亡保険金抑制型）","終身",81,90]]},
  bewithjpy:{name:"ビー ウィズ ユー プラスⅡ（円建）",company:"メットライフ生命",url:"https://www.metlife.co.jp/lf1/ahp771/08.html",
    directory:"https://www.metlife.co.jp/customer/pension/",conditions:"https://www.metlife.co.jp/content/dam/metlifecom/jp/corp/pdf/document/products/BWYP2_JPY.pdf#page=7",
    dims:[["JPY","基準利率／健康告知あり（Ⅰ型24）","30年",0,75],["JPY","基準利率／健康告知あり（Ⅰ型24）","15年",76,85],["JPY","基準利率／健康告知なし（Ⅱ型24）","30年",40,75],["JPY","基準利率／健康告知なし（Ⅱ型24）","15年",76,85]]},
  gib:{name:"積立利率更改型一時払終身保険（23）",company:"ジブラルタ生命",url:"https://www.gib-life.co.jp/st/intro/products/kyotsu/rate/tatsuka_syushin_23/fxrate/",
    dims:["基本タイプ","積立金定期引出タイプ"].flatMap(label=>[["USD",20,0,79],["USD",15,80,90],["AUD",10,0,90]].map(([c,t,lo,hi])=>[c,"積立利率／"+label,`${t}年`,lo,hi]))},
  fwd:{name:"FWD円建一時払変額年金（ラチェット）",company:"FWD生命",url:"https://customer2.fwdlife.co.jp/ConservationWS/H2010/show.do",archiveUrl:"https://customer.fwdlife.co.jp/seimei/rate/AccumulatedInterestRateDistributionRate.html",
    dims:[[10,80],[15,75],[20,70]].map(([t,hi])=>["JPY","定率部分の積立利率",`${t}年`,0,hi])},
  sony:{name:"指定通貨建積立利率更改型一時払終身保険（無告知型）",company:"ソニー生命",url:"https://www.sonylife.co.jp/rate/accumulation_interest_rate",archiveUrl:"https://www.sonylife.co.jp/rate/accumulation_interest_rate/",
    dims:[["USD",10,15,74],["USD",10,75,90],["USD",20,10,74],["USD",20,75,80],["USD",30,5,70],["JPY",10,10,74],["JPY",10,75,90],["JPY",20,5,74],["JPY",20,75,80],["JPY",30,0,70]].map(([c,t,lo,hi])=>[c,`保証期間${t}年`,`${t}年`,lo,hi])},
  enjoy:{name:"未来を楽しむ終身保険",url:"https://www.manulife.co.jp/ja/individual/rates/tanoshimusyushin/int.html",
    dims:[["USD","定額部分／10年","10年",15,80],["AUD","定額部分／10年","10年",15,80],["USD","定額部分／15年","15年",15,87],["AUD","定額部分／15年","15年",15,87]]},
  connect:{name:"未来につなげる終身保険v2",url:"https://www.manulife.co.jp/ja/individual/rates/miraisyushinv2-1/ln-baseint.html",
    dims:[[30,34],[35,39],[40,44],[45,49],[50,90]].flatMap(([lo,hi])=>["JPY","USD","AUD"].map(c=>[c,"告知あり／基本コース","契約年齢・通貨別",lo,hi]))}
};
function halfMonth(day){
  if(!PERIOD_RE.test(day))throw Error("invalid day");
  const [y,m,d]=day.split("-").map(Number);
  const last=new Date(Date.UTC(y,m,0)).getUTCDate();
  if(m<1||m>12||d<1||d>last)throw Error("invalid day");
  const prefix=day.slice(0,8);
  return [prefix+(d<=15?"01":"16"),prefix+(d<=15?"15":String(last))];
}
function parseSupplement(doc,today){
  const day=today||nowJst(),[start,end]=halfMonth(day);
  if(!doc||doc.schema_version!==1||!doc.products||typeof doc.products!=="object"||Array.isArray(doc.products))throw Error("invalid supplement schema");
  const batches=[];
  for(const [id,spec] of Object.entries(SUPPLEMENT)){
    try{
      const p=doc.products[id];
      if(!p||p.source_url!==spec.url||p.effective_from!==start||p.effective_through!==end||
          typeof p.checked_on!=="string"||!PERIOD_RE.test(p.checked_on)||p.checked_on<start||p.checked_on>day||
          p.method!=="official_browser_review"||!Array.isArray(p.rates)||p.rates.length!==spec.dims.length)throw Error("incomplete or expired supplement");
      if(id==="enjoy"||id==="connect"||id==="fwd"){
        const dateText=s=>{const [y,m,d]=s.split("-").map(Number);return `${y}年${m}月${d}日`;};
        const expected=dateText(start)+(id==="fwd"?"～":"から")+dateText(end);
        if(p.source_period_label!==expected)throw Error("Official source date label differs from effective period");
      }
      if(id==="sony"){
        const [y,m,d]=start.split("-").map(Number);
        if(p.source_period_label!==`${y}年${m}月${d}日～${m}月${d===1?"15日":"末日"}`)throw Error("Sony source selection differs from effective period");
      }
      if(id==="sunny"){
        const dateText=s=>{const [y,m,d]=s.split("-").map(Number);return `${y}年${m}月${d}日`;};
        if(p.source_period_label!==dateText(start)+"～"+dateText(end)||
           p.source_channel!=="コンサルタント社員・一般代理店"||p.source_directory!==spec.directory||
           p.source_conditions_url!==spec.conditions||JSON.stringify(p.source_sections)!==JSON.stringify(["定期支払コース/任意受取コース","積立金増加コース"]))
          throw Error("MetLife channel, period or conditions differ");
      }
      if(id==="bewithusd"){
        const dateText=s=>{const [y,m,d]=s.split("-").map(Number);return `${y}年${m}月${d}日`;};
        const expected=dateText(start)+"～"+dateText(end);
        if(p.source_period_label!==expected||p.source_channel!=="コンサルタント社員・一般代理店"||p.source_directory!==spec.directory||
           p.source_conditions_url!==spec.conditions||JSON.stringify(p.source_sections)!==JSON.stringify(["健康告知ありプラン","健康告知なしプラン","保障重視プラン（健康告知なし）"])||
           JSON.stringify(p.section_period_labels)!==JSON.stringify([expected,expected,expected]))throw Error("MetLife USD channel, plan date or conditions differ");
      }
      if(id==="bewithjpy"){
        const dateText=s=>{const [y,m,d]=s.split("-").map(Number);return `${y}年${m}月${d}日`;};
        const expected=dateText(start)+"～"+dateText(end);
        if(p.source_period_label!==expected||p.source_channel!=="コンサルタント社員・一般代理店"||p.source_directory!==spec.directory||
           p.source_conditions_url!==spec.conditions||JSON.stringify(p.source_sections)!==JSON.stringify(["健康告知ありプラン","健康告知なしプラン"])||
           JSON.stringify(p.section_period_labels)!==JSON.stringify([expected,expected])||
           JSON.stringify(p.section_minimum_guarantees)!==JSON.stringify(["0.25%","0.01%"]))throw Error("MetLife JPY channel, plan date or conditions differ");
      }
      if(id==="gib"){
        const dateText=s=>{const [y,m,d]=s.split("-").map(Number);return `${y}年${m}月${d}日`;};
        if(p.source_period_label!==dateText(start)+"から"+dateText(end)||p.source_channel!=="一般代理店"||
           p.source_section!=="最新の積立利率（新規のご契約用）")throw Error("Gibraltar channel, period or rate scope mismatch");
      }
      const known=new Set(spec.dims.map(d=>key(id,...d))),seen=new Set(),rows=[];
      for(const r of p.rates){
        if(!r||typeof r.value!=="number"||!Number.isFinite(r.value)||r.value<0||r.value>20||
           typeof r.source_value_text!=="string"||!VALUE_RE.test(r.source_value_text)||
           Number(r.source_value_text.slice(0,-1))!==r.value)throw Error("invalid supplement value");
        const k=key(id,r.currency,r.label,r.term,r.lo,r.hi);
        if(!known.has(k)||seen.has(k))throw Error("invalid supplement dimension");
        seen.add(k);
        const item={currency:r.currency,label:r.label,term:r.term,lo:r.lo,hi:r.hi,value:r.value,
          period:start+"～"+end,payout:null};
        if(id==="fwd"){
          const fixed=r.fixed_percent,variable=r.variable_percent;
          if(typeof fixed!=="number"||typeof variable!=="number"||!Number.isFinite(fixed)||!Number.isFinite(variable)||
             fixed<0||fixed>100||variable<0||variable>100||Math.abs(fixed+variable-100)>0.00001||
             typeof r.fixed_source_text!=="string"||!VALUE_RE.test(r.fixed_source_text)||Number(r.fixed_source_text.slice(0,-1))!==fixed||
             typeof r.variable_source_text!=="string"||!VALUE_RE.test(r.variable_source_text)||Number(r.variable_source_text.slice(0,-1))!==variable)
             throw Error("invalid FWD allocation");
          item.reviewExtra="配分：定率部分"+fixed.toFixed(1)+"％／運用実績連動部分"+variable.toFixed(1)+"％。積立利率は定率部分にのみ適用し、一時払保険料全体の利回りではありません。";
        }
        if(id==="sunny"){
          const base=r.label.startsWith("基準利率"),bonus=r.label.endsWith("上乗せあり");
          const threshold={USD:"40万米ドル",AUD:"50万豪ドル",JPY:"5,000万円"}[r.currency];
          item.reviewExtra="一般代理店用。"+(base?"基準利率は積増率・定期支払率ではありません。積増率は年齢・性別等により異なるため設計書で確認。":
            (bonus?"上乗せ条件：基本保険金額"+threshold+"以上、または所定の入金特約と払込額条件を満たす場合。初回保証期間のみ。減額時に適用外となる場合あり。":"上乗せなし。")+"積立利率は保険料全体の実質利回りとは異なります。")+"最新設計書を確認。";
        }
        if(id==="bewithusd"){
          item.reviewExtra="一般代理店用の基準利率。死亡保険金や解約返戻金の実質利回りではありません。"+
            (r.label.includes("米ドル建16")?"健康告知あり、最低保証基準利率年2.00％。":r.label.includes("米ドル建21")?"健康告知なし、金融機関窓口では取扱なし。最低保証基準利率年1.50％。":"保障重視プランは特約・第1保険期間により契約年齢範囲が異なります。")+"最新設計書を確認。";
        }
        if(id==="bewithjpy"){
          const health=r.label.includes("Ⅰ型24"),min=health?0.25:0.01;
          if(r.value<min)throw Error("MetLife JPY rate below minimum guarantee");
          item.reviewExtra="一般代理店用。"+(health?"健康告知あり、最低保証基準利率年0.25％。":"健康告知なし、最低保証基準利率年0.01％。")+
            "契約時の保証期間は75歳以下30年、76歳以上15年。基準利率は死亡保険金・解約返戻金の実質利回りではありません。最新設計書を確認。";
        }
        if(id==="gib"){
          const y=r.effective_yield_percent,withdraw=r.label==="積立利率／積立金定期引出タイプ";
          if(typeof y!=="number"||!Number.isFinite(y)||y<0||y>20||
             typeof r.effective_yield_source_text!=="string"||!VALUE_RE.test(r.effective_yield_source_text)||
             Number(r.effective_yield_source_text.slice(0,-1))!==y||
             (withdraw?y>=r.value:y!==r.value)||
             (r.upper_limit_marker!==""&&r.upper_limit_marker!=="*")||
             (r.currency!=="USD"&&r.upper_limit_marker!==""))throw Error("invalid Gibraltar yield or cap marker");
          item.reviewExtra="一般代理店・新規契約用。実質的な利回り（参考値）："+y.toFixed(2)+"％。"+
            (withdraw?"定期引出タイプの実質的な利回りは積立利率より低くなります。":"基本タイプは積立利率と同じです。")+
            (r.upper_limit_marker==="*"?"上限利率適用。":"")+"更改時91歳以上の1年利率は新規契約表の対象外です。最新設計書を確認。";
        }
        rows.push(item);
      }
      if(seen.size!==known.size)throw Error("incomplete supplement dimensions");
      batches.push({id,start,end,checked:p.checked_on,rows});
    }catch(e){/* A missing or rejected product cannot prevent the other from displaying. */}
  }
  return batches;
}
function applySupplement(page,batches){
  if(!batches.length)return {page,count:0,appliedIds:[]};
  const frameStart=page.indexOf('<iframe id="single"'),frameEnd=page.indexOf("</iframe>",frameStart);
  const mark="const PRODUCTS=",begin=page.indexOf(mark,frameStart),end=page.indexOf("];",begin+mark.length);
  if(frameStart<0||frameEnd<0||begin<frameStart||end<begin||end>frameEnd)throw Error("single-premium model changed");
  const products=JSON.parse(decoded(page.slice(begin+mark.length,end+1)));
  if(!Array.isArray(products)||products.length!==13)throw Error("catalog changed");
  let count=0;
  const appliedIds=[];
  for(const b of batches){
    const spec=SUPPLEMENT[b.id],p=products.find(x=>x.id===b.id);
    if(!spec||!p||p.name!==spec.name||p.company!==(spec.company||"マニュライフ生命")||p.rateurl!==(spec.archiveUrl||spec.url)||
       !Array.isArray(p.rates))continue;
    const records=[];
    for(const r of b.rows){
      const matches=p.rates.filter(x=>x.currency===r.currency&&x.label===r.label&&x.term===r.term&&x.lo===r.lo&&x.hi===r.hi);
      // Gibraltar and Sunny have newly validated dimensions; preserve archived rows without reusing their age or course labels.
      if((!matches.length&&!["gib","sunny","bewithusd","bewithjpy"].includes(b.id))||(matches.length&&matches[0].payout!=null))break;
      const {reviewExtra,...rate}=r;
      records.push({...matches[0],...rate,extra:reviewExtra|| (b.id==="sony"?"公式表示確認済み。初期円換算死亡保険金最低保証特約付加時は所定の率が控除されます。最新設計書を確認。":"公式サイト表示を確認した利率。募集・申込時は最新設計書をご確認ください。")});
    }
    if(records.length!==spec.dims.length)continue;
    const period=b.start+"～"+b.end;
    p.rates=[...records,...p.rates.filter(r=>r.period!==period)];
    p.rateChecked=b.checked;
    if(spec.archiveUrl)p.rateurl=spec.url;
    p.rateReview="公式サイト表示を確認済み（"+period+"）。直接取得ではなく確認データの反映です。";
    p.missingReason="対象条件がない場合は、公式の最新設計書をご確認ください。";
    count++;appliedIds.push(b.id);
  }
  return {page:count?page.slice(0,begin+mark.length)+encoded(JSON.stringify(products))+page.slice(end+1):page,count,appliedIds};
}
// Refresh status even when a source is unavailable or a new half-month has
// started. Rate numbers and historical records are never modified here.
function applyPendingStatus(page,verifiedIds,today){
  const day=today||nowJst(),[start,end]=halfMonth(day);
  const readable=start.replaceAll("-","/")+"～"+end.replaceAll("-","/");
  const frameStart=page.indexOf('<iframe id="single"'),frameEnd=page.indexOf("</iframe>",frameStart);
  const mark="const PRODUCTS=",begin=page.indexOf(mark,frameStart),endModel=page.indexOf("];",begin+mark.length);
  if(frameStart<0||frameEnd<0||begin<frameStart||endModel<begin||endModel>frameEnd)throw Error("single-premium model changed");
  const products=JSON.parse(decoded(page.slice(begin+mark.length,endModel+1)));
  if(!Array.isArray(products)||products.length!==13)throw Error("catalog changed");
  const verified=new Set(verifiedIds);
  for(const p of products){
    if(verified.has(p.id))continue;
    const target=p.id==="medicare"?[day.slice(0,8)+"01",halfMonth(day.slice(0,8)+"16")[1]].join("～").replaceAll("-","/"):readable;
    p.rateChecked="未確認（"+target+"）";
    let detail="対象期間の公式利率・適用条件の確認待ち。";
    if(["sunny","bewithusd","bewithjpy"].includes(p.id)){
      detail="メットライフの代理店向け公式利率表の確認待ち。銀行窓口の条件と区別します。";
      if(p.id==="sunny"){p.rateurl=SUPPLEMENT.sunny.url;detail+="米ドル5年・豪ドル10年の追加プランも確認対象。";}
    }else if(p.id==="upside"){
      p.rateurl="https://www.axa.co.jp/product/saving/spw/";
      detail="公式商品説明では毎月1日・16日設定。保証率・通貨・積立利率期間ごとの定額部分の積立利率は設計書・公式利率表で確認待ち。変額部分の運用成績や為替レートは積立利率ではありません。リンク先は商品説明です。";
    }else if(p.id==="medicare"){
      detail="公式パンフレットでは毎月1日に予定利率を設定し、契約日の利率が保険期間中適用されます。当月の数値は設計書で確認待ち。リンク先は商品説明です。";
    }else if(p.id==="gib"){
      detail="毎月1日・16日の設定。通貨・適用期間・型・年齢・定期引出の有無を区別し、公式利率表を確認待ち。";
    }
    p.rateReview="比較対象期間 "+target+"："+detail;
    p.missingReason="比較対象期間 "+target+"：公式利率確認待ち。"+detail+" 過去の数値は旧版（履歴）でのみ参照し、提案時は最新の設計書を確認。";
  }
  return page.slice(0,begin+mark.length)+encoded(JSON.stringify(products))+page.slice(endModel+1);
}
async function fetchReviewed(path,ids){
  const abort=new AbortController(),kill=setTimeout(()=>abort.abort(),6000);
  try{
    const url=new URL(path,location.href).href;
    const response=await fetch(url,{cache:"no-store",credentials:"omit",signal:abort.signal});
    if(!response.ok||response.url!==url)throw Error("supplement unavailable");
    const raw=await response.text();
    if(raw.length>16000)throw Error("supplement too large");
    return parseSupplement(JSON.parse(raw)).filter(b=>ids.includes(b.id));
  }catch(e){return [];}finally{clearTimeout(kill);}
}

async function integrateCore(page) {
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
async function integrate(page){
  const base=await integrateCore(page);
  const batches=(await Promise.all([fetchReviewed("./rates/manulife-reviewed.json",["enjoy","connect"]),fetchReviewed("./rates/sony-reviewed.json",["sony"]),fetchReviewed("./rates/fwd-reviewed.json",["fwd"]),fetchReviewed("./rates/gib-reviewed.json",["gib"]),fetchReviewed("./rates/metlife-reviewed.json",["sunny","bewithusd","bewithjpy"])] )).flat();
  let supplement={page:base.page,count:0,appliedIds:[]};
  try{supplement=applySupplement(base.page,batches);}catch(e){/* Preserve verified core on malformed supplemental data. */}
  const verifiedIds=[...(base.applied?Object.keys(PRODUCTS):[]),...supplement.appliedIds];
  let statusPage=supplement.page;
  try{statusPage=applyPendingStatus(statusPage,verifiedIds);}catch(e){/* Preserve the validated source model. */}
  return {...base,page:statusPage,supplementCount:supplement.count};
}
root.integrateV117OfficialRates=integrate;
root.__v117RateBridgeTest={parseRows,applyRows,decoded,encoded,parseSupplement,applySupplement,applyPendingStatus};
})(window);
