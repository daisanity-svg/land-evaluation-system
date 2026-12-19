import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {calculateComparable} from '../lib/researchEvidence.mjs';
import {reportForOutput,ownerRows} from '../lib/reportData.mjs';
import {auditContent} from '../lib/reportContentAudit.mjs';
import {buildLandEvaluationExcelBuffer} from '../lib/landEvaluationExcel.js';
import {parkingStats} from '../lib/comparableStats.mjs';
import {OWNER_DATA_POLICY} from '../lib/researchProcessPolicy.mjs';

const scope={project_id:'test',use:'住宅',market_type:'resale',date_from:'2026-01-01',date_to:'2026-12-19',population_complete:true,total_count:4};
const rows=[150,160,200,0].map((car,i)=>({id:'t'+i,date:'2026-05-12',project_id:'test',market_type:'resale',use:i===3?'店面':'住宅',status:'valid',special:false,floor:i===3?1:8,
  building_area_m2:40/.3025,parking_area_m2:10/.3025,parking_spaces:1,parking_price_wan:car||null,parking_type:'坡道平面',total_price_wan:1500+car,url:'https://lvr.land.moi.gov.tw/test'}));
const g={case_name:'測試案',market_scope:scope,transactions:rows};
const audit=calculateComparable(g);
assert.equal(audit.owner.transaction_count,4);
assert.equal(audit.owner.housing_count,3);
assert.deepEqual(audit.owner.parking_by_type['坡道平面'],{mean:170,spaces:3});
assert.deepEqual(parkingStats(audit.owner),{mean:170,spaces:3});
const variant=(i,fields)=>calculateComparable({...g,transactions:rows.map((r,j)=>i===j?{...r,...fields}:r)});
assert.equal(variant(0,{parking_price_wan:null}).owner.housing_count,2);
assert.equal(variant(0,{parking_price_wan:null}).owner.transaction_count,4);
assert.equal(variant(0,{status:'cancelled'}).owner.transaction_count,3);
assert.equal(variant(0,{id:'t1'}).owner.transaction_count,3);
assert.equal(variant(0,{date:'2027-01-01'}).owner.transaction_count,3);
assert.equal(variant(0,{date:'2026-12',date_precision:'month'}).owner.transaction_count,null);
assert.equal(parkingStats(variant(0,{parking_type:'機械'}).owner).spaces,2);
assert.equal(parkingStats(variant(0,{parking_spaces:2,parking_price_wan:310}).owner).mean,167.5);
const group={...g,transactions:rows.map(x=>({...x,parking_price_wan:null,parking_area_m2:null})),
 market_scope:{...scope,source_basis:'591'},filtered_591:{count:3,pagination_complete:true,url:'https://market.591.com.tw/123/price?year=115&trans_type=1',rows:rows.slice(0,3).map((x,i)=>({
 id:x.id,date:x.date,use:x.use,unit_price_591:55+i,parking_price_591:i?x.parking_price_wan:null,
 raw_value:(55+i)+' 萬/坪\n'+(i?x.parking_price_wan+' 萬':'待定')+'\n車位10坪'}))}};
const report={research_evidence:{comparables:[group]},research_date:scope.date_to,report_text:'08｜競案分級與市場行情\n競案一｜測試案\n建設公司：範例\n屋齡：成屋2年\n案子規劃：全案一至四房，15～48坪\n成交期間：2026-01-01 至 2026-12-19\n車位類型：坡道平面\n成交筆數：3筆\n成交價格：56萬／坪\n車位價格：180萬／位\n市場行情總結：測試案\n09｜價格預判'};
const out=reportForOutput(report);
assert.equal(reportForOutput(out).report_text,out.report_text);
assert.match(out.report_text,/車位成交位數：2位/);
assert.match(out.report_text,/成交價格：56萬/);
assert.equal(calculateComparable(group).valid_count,0);
const pre={...group,market_scope:{...group.market_scope,market_type:'presale'},transactions:group.transactions.map(r=>({...r,market_type:'presale'})),filtered_591:{...group.filtered_591,url:'https://market.591.com.tw/123/price?trans_type=2'}};
assert.equal(calculateComparable(pre).owner.transaction_count,4);
assert.equal(calculateComparable(pre).owner.housing_count,3);
assert.equal(calculateComparable({...pre,market_scope:{...pre.market_scope,count_basis:'selected'}}).owner.transaction_count,3);
assert.equal(calculateComparable({...group,filtered_591:{...group.filtered_591,pagination_complete:false}}).calculation_complete,false);
assert.equal(ownerRows(report)[0].owner.transaction_count,3);
assert.equal(calculateComparable({...group,market_scope:{...group.market_scope,count_basis:'all_valid'}}).owner.transaction_count,4);
for(const edit of [{count:4},{pagination_complete:false},{url:'https://market.591.com.tw/123/price?year=114'},{rows:[...group.filtered_591.rows.slice(1),group.filtered_591.rows[2]]}]){
 assert.equal(calculateComparable({...group,filtered_591:{...group.filtered_591,...edit}}).owner.transaction_count,null);
}
const chapter=out.report_text.split('08｜競案分級與市場行情\n')[1].split('09｜')[0];
assert.deepEqual(auditContent({'08':chapter},report.research_evidence).conflicts,[]);
assert.ok(auditContent({'08':chapter.replace('成交筆數：3','成交筆數：0')},report.research_evidence).conflicts.length);
const book=new ExcelJS.Workbook();await book.xlsx.load(await buildLandEvaluationExcelBuffer(report));
const c=k=>book.worksheets[0].getCell(k);
assert.deepEqual(['D19','E19','G19','H19','J19'].map(k=>c(k).value),['成屋\n屋齡2年','1-4房',56,180,'115年成交3筆']);
assert.equal(c('G19').numFmt,'0"萬/坪"');
assert.equal(c('H19').numFmt,'0"萬"');
assert.ok(OWNER_DATA_POLICY.includes('filtered_591'));
console.log('Independent transaction, housing, parking and selected-platform checks passed.');
