import {parkingStats} from './comparableStats.mjs';
// A labelled field is authoritative even when it explicitly says unknown.
// Never replace it with a number found in another chapter or a competitor.
import {fieldBlock} from './reportFields.mjs';
import {calculateComparable} from './researchEvidence.mjs';
export function reportSections(text='') {
 const out={},matches=[...String(text).matchAll(/^\s*(\d{2})[｜|][^\n]+$/gm)];
 matches.forEach((m,i)=>out[m[1]]=text.slice(m.index+m[0].length,matches[i+1]?.index||text.length).trim());return out;
}
export function labelledValue(text,labels) {
 for(const label of Array.isArray(labels)?labels:[labels]) {
  const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const m=String(text||'').match(new RegExp('^[ \\t]*'+escaped+'[ \\t]*[：:][ \\t]*([^\\n]*)','m'));
  if(m)return m[1].trim()||fieldBlock(text,label)||'待複核';
 }return '';
}
export function canonicalSummary(text='',form={}) {
 const s=reportSections(text),source=form.summary||{},first=s['01']||text;
 const pick=(labels,key,fallback='待複核')=>labelledValue(first,labels)||source[key]||fallback;
 return {location:pick(['基地位置','標的位置'],'location'),land:pick(['目標地號','標的地號'],'land_number',form.landNumber||form.land_number||'待複核'),zone:pick(['土地使用分區','土地分區'],'zoning'),area:pick(['基地面積','合計面積'],'area'),road:pick(['臨路條件','臨路'],'road'),price:labelledValue(first,'建議價格')||labelledValue((s['09']||'').split(/店面[：:]/)[0],'建議成交價格')||source.price||'待複核',product:labelledValue(first,'建議產品')||labelledValue(s['10'],'建議產品')||source.product||'待複核',conclusion:labelledValue(s['12'],['最終結論','結論'])||pick(['初步結論'],'conclusion')};
}
export function researchBlocked(text='') {
 const s=reportSections(text);if(!s['01'])return false;
 return [[['基地位置','標的位置'],'01'],[['基地面積','合計面積'],'01'],[['土地使用分區','土地分區'],'03'],[['建蔽率'],'03'],[['容積率'],'03'],[['臨路條件','臨路'],'04']].some(([keys,id])=>{const v=labelledValue(s[id],keys)||labelledValue(s['01'],keys);return !v||/待複核|待確認|待核|尚未|未完成|無法|未核實/.test(v);});
}
export function reportForOutput(report={}) {
 let text=String(report.report_text||'');
 // Preserve the original reasoning. Change only an unsupported decision phrase,
 // including the quick-summary prose, rather than deleting an entire paragraph.
 if(researchBlocked(text))text=text.replace(/^(初步結論|最終結論|本案快速結論)[：:]([^\n]*)/gm,(line,label,body)=>label+'：'+body.replace(/(?:目前選擇|建議)?暫緩[^，。；;,\n]*/g,'調研受阻，尚無法判斷開發可行性'));
 text=normalizeComparableOutput(text,report);
 const v=canonicalSummary(text,report);
 return {...report,report_text:text,summary:{...(report.summary||{}),location:v.location,land_number:v.land,zoning:v.zone,area:v.area,road:v.road,price:v.price,product:v.product,conclusion:v.conclusion}};
}
export function transactionCount(value='') {
 // Reject prose such as “591與樂居全歷史151筆…近半年待複核”.
 const m=String(value).trim().match(/^(?:(?:近半年|近一年|有效住宅|住宅成交|共)\s*)?(\d+)\s*筆/);
 return m?Number(m[1]):null;
}
export function statisticPresentation({count='',price='',period='',note=''}) {
 const n=transactionCount(count);
 const partial=/樣本|未確認|尚未|未齊|非全期|待複核|不足/.test(count+note);
 const annual=/^(?:樂居|平台)?(?:近)?一年(?:均價|住宅均價|平均)/.test(price.trim());
 return {count:n,countLabel:n===null?'期間筆數待複核':`${n}筆${partial?'樣本':''}`,partial,priceLabel:annual?'一年指標':/樣本/.test(price)?'樣本價':'',period};
}
export function priceCards(text='') {
 const marker=/^(二樓以上住宅|店面|坡道平面車位)[：:][ \t]*$/gm;
 const summary=fieldBlock(text,'價格判斷摘要');
 const body=text.split(/^價格判斷摘要[：:]/m)[0];
 const matches=[...body.matchAll(marker)];
 return {cards:matches.map((m,i)=>({title:m[1],lines:body.slice(m.index,matches[i+1]?.index||body.length).trim().split('\n')})),summary};
}

const caseHeading=/^\s*競案[一二三四五六七八九十0-9]+\s*[｜|]\s*([^\n]+)$/gm;
const nameKey = value => String(value||'').normalize('NFKC').replace(/\s+/g,'').trim();
// Accept the as-of window or the explicitly selected, completed reporting period.
function periodMatches(scope, asOf, declared) {
 if(!asOf || !scope?.date_to || scope.date_to>asOf)return false;
 if(scope.date_to===asOf)return true;
 const year=Number(asOf.slice(0,4))-1;
 return (scope.date_from===year+'-01-01'&&scope.date_to===year+'-12-31') ||
   (!!scope.date_from && declared.includes(scope.date_from)&&declared.includes(scope.date_to));
}
function unitCount(value){
 const m=String(value||'').normalize('NFKC').trim().match(/^(\d+)\s*戶?$/);
 return m&&Number.isSafeInteger(Number(m[1]))?Number(m[1]):null;
}
export function ownerRows(report){
 const rows=[];
 normalizeComparableOutput(String(report.report_text||''),report,rows);
 return rows;
}
export function normalizeComparableOutput(text, report, rows=[]) {
 const evidence=report.research_evidence||report.summary?._research_evidence;
 const groups=Array.isArray(evidence?.comparables)?evidence.comparables:[];
 const headings=[...String(text).matchAll(/^\s*(\d{2})[｜|][^\n]+$/gm)];
 const i=headings.findIndex(m=>m[1]==='08');
 if(i<0)return text;
 const start=headings[i].index+headings[i][0].length,end=headings[i+1]?.index??text.length;
 const reportDate=report.research_date||labelledValue(reportSections(text)['01'],'調研日期');
 const chapter=text.slice(start,end);
 const cases=[...chapter.matchAll(caseHeading)];
 if(!cases.length)return text;
 let out=chapter.slice(0,cases[0].index);
 for(const [index,m] of cases.entries()){
  const block=chapter.slice(m.index+m[0].length,cases[index+1]?.index??chapter.length);
  const matches=groups.filter(g=>nameKey(g?.case_name)===nameKey(m[1]));
  const g=matches.length===1?matches[0]:null;
  const scope=g?.market_scope;
  const audit=scope&&Array.isArray(g.transactions)&&g.transactions.length<=2000&&periodMatches(scope,reportDate,labelledValue(block,'成交期間'))?calculateComparable(g):null;
  const owner=audit?.owner, complete=owner?.complete;
  const car=parkingStats(owner,labelledValue(block,'車位類型')||'坡道平面');
  const fields={
    成交筆數:complete?owner.transaction_count+'筆':'期間筆數待複核',
    住宅採計筆數:complete?owner.housing_count+'筆':'待複核',
    成交價格:complete&&owner.unit_mean!=null?Math.round(owner.unit_mean)+'萬／坪'+(owner.housing_count<3?'（有限樣本）':''):'未取得期間均價',
    車位價格:complete&&car.mean!=null?Math.round(car.mean)+'萬／位':'未取得同型車位統計',
    車位成交位數:complete&&car.spaces?car.spaces+'位':'待複核',
    採價來源:complete?(owner.basis==='591'?'591列示價格':'實價明細扣車重算'):'待複核'
  };
  if(complete){
    const base=owner.count_basis==='all_valid'?'本期全案':owner.basis==='591'?'591指定頁':'期間明細';
    fields.成交範圍=base+owner.before_filter_count+'筆，剔除一樓（含連層）及特殊交易'+owner.excluded_count+'筆，採計'+owner.transaction_count+'筆';
  }
  const sold=unitCount(labelledValue(block,['累計已售戶數','已售戶數']));
  const total=unitCount(labelledValue(block,['全案戶數','可售戶數']));
  fields.銷售率=sold!==null&&total>0&&sold<=total?Math.round(100*sold/total)+'%':'待複核';
  if(complete)fields.成交期間=scope.date_from+' 至 '+scope.date_to;
  const presale=scope?.market_type==='presale';
  const opening=labelledValue(block,'開案時間');
  const age=labelledValue(block,['屋齡','狀態']).match(/(\d+(?:\.\d+)?)\s*年(?!\d)(?!完工)/);
  const rate=fields.銷售率;
  if(scope?.market_type==='resale')delete fields.銷售率;
  const year=complete && scope.date_from.endsWith('-01-01') && scope.date_from.slice(0,4)===scope.date_to.slice(0,4);
  const periodLabel=!complete?'':year?(Number(scope.date_from.slice(0,4))-1911)+'年':scope.date_from+'～'+scope.date_to;
  const ageText=age&&Number(age[1])<200?'成屋\n屋齡'+age[1]+'年':'';
  const notes=[presale&&opening&&!/待|未|不明/.test(opening)&&opening,
    presale&&rate&&rate!=='待複核'&&rate+'，'+sold+'|'+total,
    complete?periodLabel+'成交'+owner.transaction_count+'筆':'期間筆數待複核'];
  rows.push({name:m[1].trim(),complete:!!complete,owner,car,carType:labelledValue(block,'車位類型')||'坡道平面',
    status:presale?'預售':ageText,note:notes.filter(Boolean).join('\n'),
    filterSummary:fields.成交範圍,basis:fields.採價來源,period:fields.成交期間,opening});
  let body=block.replace(/^[ \t]*(住宅採計筆數|車位成交位數|採價來源|成交範圍|成交價格|車位價格|成交筆數|住宅成交筆數|近半年有效成交筆數|銷售率|成交期間)[：:].*$/gm,(line,label)=>label==='成交期間'&&!complete?line:'');
  if(complete && owner.basis==='591')body=body.replace(/^(業主指定591統計[：:]|官方可分算住宅樣本).*/gm,'');
  let split=body.search(/^(?:市場行情總結|市場行情|區域行情|本章結論)[：:]/m);
  if(split<0)split=body.length;
  out+=m[0]+'\n'+body.slice(0,split).trim()+'\n'+Object.entries(fields).map(([k,v])=>k+'：'+v).join('\n')+'\n'+body.slice(split);
 }
 return text.slice(0,start)+out+text.slice(end);
}
