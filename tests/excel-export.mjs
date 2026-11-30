import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildLandEvaluationExcelBuffer } from '../lib/landEvaluationExcel.js';

// Reproduce the cross-case contamination found in the live Taichung browser test.
const separatedCases = new ExcelJS.Workbook();
await separatedCases.xlsx.load(await buildLandEvaluationExcelBuffer({report_text: `08｜競案分級與市場行情
競案一｜遠雄綠美
案子規劃：兩房22至26坪、三房30至35坪；155戶住家、13戶店面。
競案二｜華固頂滙
案子規劃：兩房33坪、三房44／51／53坪；總戶數260戶。
市場行情總結：遠雄綠美兩房22至26坪、華固頂滙兩房33坪。
競案三｜未知規劃
案子規劃：尚未取得。
市場行情總結：鄰案兩房22至26坪。
09｜價格預判
住宅：待複核`}));
const isolatedSheet = separatedCases.worksheets[0];
assert.equal(isolatedSheet.getCell('E19').value, '2-3房');
assert.equal(isolatedSheet.getCell('F19').value, '22-35坪');
assert.equal(isolatedSheet.getCell('E20').value, '2-3房');
assert.equal(isolatedSheet.getCell('F20').value, '33-53坪');
assert.equal(isolatedSheet.getCell('F21').value, '待複核');

function competitor(index, name, builder, parking, count, age = '預售，2025年11月開案') {
  return `競案${index}｜${name}
競案等級：直接競案
案子規劃：${builder}，預售案，規劃2～3房、29～42坪
屋齡：${age}
成交期間：近一年
成交筆數：${count}筆
成交價格：住宅約60萬／坪；坡道平面車位約${parking}萬元
資訊來源：實價登錄
參考價值：有效比較案例。`;
}

const fiveCaseText = `01｜案件摘要
配合業主：佳峻建設
調研日期：2026-05-29
目標地號：新北市泰山區貴仁段318、337、338地號
基地位置：新北市泰山區貴仁段、新泰塭仔圳重劃區
土地使用分區：第三種住宅區
基地面積：934坪
建蔽率：50%
容積率：210%
臨路條件：三面臨路
建議產品：兩房26～30坪、三房36～42坪

08｜競案分級與市場行情
${competitor('一', '百達莊園', '偉築建設', 210, 167)}

${competitor('二', '義泰信', '義泰建設', 245, 89)}

${competitor('三', '閱讀台灣', '丞石建築', 250, 16, '2022年7月開案，即將交屋')}

${competitor('四', '明志書苑', '茂德建設', 280, 9, '2022年11月開案，新成屋')}

${competitor('五', '武泰臻愛', '武泰建設', 220, 2)}
市場行情總結：住宅成交約55～67萬／坪。

09｜價格預判
二樓以上住宅：
建議成交價格：58萬／坪
店面：
建議成交價格：68萬／坪
坡道平面車位：
建議成交價格：210萬／位

11｜銷售優勢與抗性
銷售優勢：
一、重劃區成長題材
二、交通生活圈可塑性
三、基地三面臨路
銷售抗性：
一、新案供給集中
二、生活機能仍在成熟
三、計畫道路進度待確認`;

const reportText=fiveCaseText.replace(/\n競案五｜[\s\S]*?(?=市場行情總結：)/,'\n');

async function load(report) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await buildLandEvaluationExcelBuffer(report));
  return workbook.getWorksheet('工作表1');
}

const sheet = await load({
  client: '佳峻建設',
  research_date: '2026-05-29',
  land_number: '新北市泰山區貴仁段318、337、338地號',
  report_text: reportText,
});

assert.ok(sheet.getCell('F2').value instanceof Date, 'research date must be stored as an Excel date');
assert.equal(sheet.getCell('F2').numFmt, 'yyyy-mm-dd');
assert.deepEqual(['B19', 'B20', 'B21', 'B22'].map((cell) => sheet.getCell(cell).value), ['偉築建設', '義泰建設', '丞石建築', '茂德建設']);
assert.deepEqual(['C19', 'C20', 'C21', 'C22'].map((cell) => sheet.getCell(cell).value), ['百達莊園', '義泰信', '閱讀台灣', '明志書苑']);
assert.deepEqual(['D19', 'D20', 'D21', 'D22'].map((cell) => sheet.getCell(cell).value), ['預售\n114.11開案', '預售\n114.11開案', '即將交屋\n111.07開案', '新成屋\n111.11開案']);
assert.deepEqual(['H19', 'H20', 'H21', 'H22'].map((cell) => sheet.getCell(cell).value), Array(4).fill('未取得同型車位統計'));
assert.deepEqual(['I19', 'I20', 'I21', 'I22'].map((cell) => sheet.getCell(cell).value), ['實價登錄', '實價登錄', '實價登錄', '實價登錄']);
assert.match(sheet.getCell('J19').value, /^期間筆數待複核/);
assert.equal(sheet.getCell('B26').value, '1. 重劃區成長題材');
assert.equal(sheet.getCell('B30').value, '1. 新案供給集中');
assert.equal(sheet.getCell('D23').value, '58 萬/坪');
assert.equal(sheet.getCell('H23').value, '68 萬/坪');
assert.equal(sheet.getCell('H24').value, '210 萬/位');

const threeCaseText = reportText.replace(/\n競案四｜[\s\S]*?(?=市場行情總結：)/, '\n');
const threeCaseSheet = await load({ research_date: '2026-05-29', report_text: threeCaseText });
assert.equal(threeCaseSheet.getCell('C21').value, '閱讀台灣');
assert.equal(threeCaseSheet.getCell('C22').value, null, 'three valid competitors must not be padded to four');

// The MCP workflow may return the same facts in a narrative, rather than the old
// fixed-field template. Those facts must still populate the existing workbook.
const narrativeReport = `01｜案件摘要
配合業主：弘峻建設
調研日期：2026-10-04
目標地號：桃園市大溪區田心子段下田心子小段 1994-0000、1994-0001
基地位置：桃園市大溪區田心子段
土地使用分區：住宅區
基地面積：約1,240坪

03｜法規條件
本案初判建蔽率60%、容積率200%。

04｜基地四向與道路
南側臨東和路，作為主要出入動線；其餘三側為既有住宅與農地。

05｜生活圈與公共設施
本案屬大溪市區成熟生活圈，周邊有市場、學校與公園，採買及日常生活便利。

08｜競案分級與市場行情
競案一｜宜誠天匯
案子規劃：宜誠建設，預售案，規劃2～3房、25～38坪
屋齡／進度：2026年完工
近一年成交：共38筆
成交價格：住宅約31～35萬／坪；坡道平面車位約160萬元
市場行情：大溪市區新案成交主流約31～35萬／坪。

10｜產品建議
2房：25～28坪，鎖定首購與在地就業客。
3房：35～38坪，鎖定換屋家庭。
`;
const narrativeSheet = await load({ research_date: '2026-10-04', report_text: narrativeReport });
assert.equal(narrativeSheet.getCell('B5').value, '60%');
assert.equal(narrativeSheet.getCell('F5').value, '200%');
assert.match(narrativeSheet.getCell('C11').value, /南側臨東和路/);
assert.match(narrativeSheet.getCell('B13').value, /東和路/);
assert.match(narrativeSheet.getCell('B14').value, /成熟生活圈/);
assert.equal(narrativeSheet.getCell('B15').value, '待複核');
assert.match(narrativeSheet.getCell('B16').value, /31～35/);
assert.match(narrativeSheet.getCell('B17').value, /2房/);
assert.equal(narrativeSheet.getCell('D19').value, '2026年完工');
assert.match(narrativeSheet.getCell('J19').value, /^期間筆數待複核/);

const fixedTemplateReport = narrativeReport.replace(
  `10｜產品建議\n2房：25～28坪，鎖定首購與在地就業客。\n3房：35～38坪，鎖定換屋家庭。`,
  `10｜產品規劃建議\n兩房產品：\n建議坪數：24～26坪\n對應客群：首購與小家庭\n總價控制：總價可負擔\n規劃理由：提高市場接受度\n\n三房產品：\n建議坪數：30～34坪\n對應客群：在地換屋家庭\n總價控制：避免總價過高\n規劃理由：承接家庭換屋需求\n\n不建議產品：四房大坪數產品。`,
);
const fixedTemplateSheet = await load({ research_date: '2026-10-04', report_text: fixedTemplateReport });
assert.match(fixedTemplateSheet.getCell('B17').value, /建議坪數：24～26坪/);
assert.match(fixedTemplateSheet.getCell('B17').value, /建議坪數：30～34坪/);

console.log('Excel export mapping tests passed.');

const unknownPriceReport=reportText.replace('建議成交價格：58萬／坪','建議成交價格：待複核；2026年資料不足3筆').replace('建議成交價格：68萬／坪','建議成交價格：待複核').replace('建議成交價格：210萬／位','建議成交價格：不適用');
const unknownSheet=await load({report_text:unknownPriceReport});
assert.equal(unknownSheet.getCell('D23').value,'待複核');
assert.equal(unknownSheet.getCell('H23').value,'待複核');
assert.equal(unknownSheet.getCell('H24').value,'不適用');
assert.equal(unknownSheet.pageSetup.orientation,'portrait');
assert.equal(unknownSheet.getColumn(1).width,14.3984375);
assert.ok(unknownSheet.model.merges.includes('A34:J46'));
const noSource=await load({report_text:reportText.replaceAll('資訊來源：實價登錄\n','')});
assert.equal(noSource.getCell('I19').value,'待複核','numbers must never imply a verified original source');
const detailed=await load({report_text:reportText.replace('案子規劃：偉築建設','房型：2-3房\n坪數：29-42坪\n全案有效成交筆數：167筆\n近半年有效成交筆數：30筆（2026年4月至9月）\n銷售率：待複核；可售戶數未確認\n月均成交量：5筆\n案子規劃：偉築建設')});
assert.equal(detailed.getCell('I19').value,'實價登錄');
assert.match(detailed.getCell('J19').value,/期間筆數待複核/);
assert.match(detailed.getCell('J19').value,/銷售率：待複核/);
console.log('Reference layout, missing-price preservation and explicit source checks passed.');

const linkedBuffer=await buildLandEvaluationExcelBuffer({report_text:reportText},{parcelLookup:{official_map_url:'https://maps.nlsc.gov.tw/goland/F/195201110000/EMAP_B/DMAPS'}});
const linkedWorkbook=new ExcelJS.Workbook();await linkedWorkbook.xlsx.load(linkedBuffer);
assert.equal(linkedWorkbook.worksheets[0].getCell('A34').value,null);
assert.equal(linkedWorkbook.worksheets[0].getImages().length,0);
assert.equal(linkedWorkbook.worksheets[0].pageSetup.printArea,'A1:J46');

const periodReport=reportText.replace('成交價格：住宅約60萬／坪；坡道平面車位約210萬元','成交價格：均價60萬／坪').replace('資訊來源：實價登錄','車位價格：均價210萬／位\n來源網址：https://market.591.com.tw/example\n統計備註：2026年4月至10月（截至10月6日），住宅成交12筆，均價60萬／坪；坡道平面車位12位，均價210萬元／位。\n資訊來源：591實價登錄');
const periodSheet=await load({report_text:periodReport});
assert.match(periodSheet.getCell('J19').note,/2026年4月至10月/);
assert.match(periodSheet.getCell('J19').note,/住宅成交12筆，均價60/);
assert.match(String(periodSheet.getCell('I19').note),/https:\/\/market.591.com.tw/);
assert.equal(periodSheet.getCell('G19').value,'未取得期間均價');
assert.equal(periodSheet.getCell('A34').value,null);
console.log('Explicit period statistics and traceable source notes passed.');

// The user's fixed brief must never change its dimensions for longer reports.
const {LAND_EVALUATION_EXCEL_TEMPLATE_BASE64}=await import('../lib/landEvaluationExcelTemplate.js');
const templateBook=new ExcelJS.Workbook();await templateBook.xlsx.load(Buffer.from(LAND_EVALUATION_EXCEL_TEMPLATE_BASE64,'base64'));
const template=templateBook.worksheets[0];
for (const exported of [sheet,narrativeSheet,fixedTemplateSheet,periodSheet,unknownSheet]) {
 assert.deepEqual(exported.model.merges.sort(),template.model.merges.sort(),'merged regions must match the fixed template');
 for(let col=1;col<=12;col++)assert.equal(exported.getColumn(col).width,template.getColumn(col).width,`column ${col} must stay fixed`);
 for(let row=1;row<=46;row++) {
  if(row===7)assert.ok(exported.getRow(row).height>=template.getRow(row).height);
  else assert.equal(exported.getRow(row).height,template.getRow(row).height,`row ${row} must stay fixed`);
  for(let col=1;col<=10;col++) {
   const actual=exported.getCell(row,col),original=template.getCell(row,col);
   for(const key of ['font','border','fill','alignment'])assert.deepEqual(actual[key],original[key],`cell ${actual.address} ${key} must stay fixed`);
  }
 }
 for(const key of ['orientation','paperSize','scale','fitToWidth','fitToHeight'])assert.equal(exported.pageSetup[key],template.pageSetup[key],`print ${key} must stay fixed`);
 assert.deepEqual(exported.pageMargins,template.pageMargins);
 assert.equal(exported.pageSetup.printArea,'A1:J46');
 assert.equal(exported.getCell('A34').value,null);
}
console.log('All fixed row heights, column widths, merges, cell styles, A4 scale and margins match the template.');


const detailedText=reportText.replace('08｜競案分級與市場行情',`05｜生活圈與公共設施
交通動線：甲站提供軌道通勤。乙路銜接主要幹道。
尖峰時段需留意丙路車流。
生活機能：丁市場提供日常採買。戊商圈有餐飲及金融服務。
公共建設：己公園已開放。庚活動中心規劃中。
辛運動中心提供運動設施。

08｜競案分級與市場行情`);
const detailedEnvironment=await load({report_text:detailedText});
assert.match(detailedEnvironment.getCell('B13').value,/乙路/);
assert.match(detailedEnvironment.getCell('B13').value,/丙路/);
assert.doesNotMatch(detailedEnvironment.getCell('B13').value,/丁市場/);
assert.match(detailedEnvironment.getCell('B14').value,/戊商圈/);
assert.doesNotMatch(detailedEnvironment.getCell('B14').value,/己公園/);
assert.match(detailedEnvironment.getCell('B15').value,/庚活動中心規劃中/);
assert.match(detailedEnvironment.getCell('B15').value,/辛運動中心/);
assert.ok(detailedEnvironment.getCell('B28').value);
assert.ok(detailedEnvironment.getCell('B32').value);
console.log('Multi-sentence environment paragraphs preserved without mixing fields or changing the fixed template.');

const fourPointReport={land_number:'合成測試段1地號',report_text:`11｜銷售優勢與抗性\n銷售優勢：\n1. 既有採買：合成優勢完整敘述。\n銷售抗性：\n1. 交通聲音：合成第一項完整敘述。\n2. 區域競爭：合成第二項完整敘述。\n3. 等待通車：合成第三項完整敘述。\n4. 總價比較：合成第四項完整敘述不得遺漏。\n12｜結論\n最終結論：合成案件仍待核實，暫緩開發。`};
const fourPointBook=new ExcelJS.Workbook();await fourPointBook.xlsx.load(await buildLandEvaluationExcelBuffer(fourPointReport));
assert.match(fourPointBook.worksheets[0].getCell('A1').value,/初評草稿/);
assert.match(fourPointBook.worksheets[0].getCell('B32').value,/4\. 總價比較/);
const full=fourPointBook.getWorksheet('評估全文');
const fullText=full.getColumn(1).values.join('\n');
assert.ok(fullText.includes('4. 總價比較：合成第四項完整敘述不得遺漏。'));
assert.ok(fullText.includes('最終結論：合成案件仍待核實，暫緩開發。'));
assert.equal(fourPointBook.worksheets[0].getRow(32).height,template.getRow(32).height);
console.log('Live-test regression: fourth SWOT point, complete conclusion and explicit draft status survive the fixed brief export.');
const mixedAreaBook=new ExcelJS.Workbook();await mixedAreaBook.xlsx.load(await buildLandEvaluationExcelBuffer({report_text:`08｜競案分級與市場行情\n競案一｜合成面積測試\n案子規劃：基地約2124.15坪，規劃兩房18／25坪、三房33／35坪、四房39坪。\n車位價格：220.14萬／位（近半年73位）；近一年219.64萬／位。\n競案二｜合成未列房型坪數\n案子規劃：基地面積2124.16坪，規劃住宅大樓。`}));
assert.equal(mixedAreaBook.worksheets[0].getCell('F19').value,'18-39坪');
assert.equal(mixedAreaBook.worksheets[0].getCell('F20').value,'待複核');
assert.equal(mixedAreaBook.worksheets[0].getCell('H19').value,'未取得同型車位統計');
console.log('Parcel acceptance regression: site area cannot become apartment size; parking brief keeps the adopted period mean.');

// Owner-visible regression: the third table column used to disappear on export.
const directionsText=reportText.replace('臨路條件：三面臨路','臨路條件：東側甲路10米。南側乙路20米。').replace('08｜競案分級與市場行情',`04｜臨路條件與基地四向現況
臨路條件：東側甲路10米。南側乙路20米。
方位｜現況｜對銷售影響
東向｜臨甲路10米｜面路低樓層需處理交通噪音。
南向｜臨乙路20米｜門廳與車道可分側配置。
西向｜鄰既有住宅｜低樓層須照顧採光隱私。
北向｜鄰住宅用地｜後續開發可能改變視野。
08｜競案分級與市場行情`);
const directionsSheet=await load({report_text:directionsText});
assert.match(directionsSheet.getCell('B6').value,/甲路10米。南側乙路20米/);
assert.match(directionsSheet.getCell('C9').value,/交通噪音/);
assert.match(directionsSheet.getCell('C10').value,/門廳與車道/);
assert.match(directionsSheet.getCell('C11').value,/採光隱私/);
assert.match(directionsSheet.getCell('C12').value,/改變視野/);
const overflowBook=new ExcelJS.Workbook();await overflowBook.xlsx.load(await buildLandEvaluationExcelBuffer({report_text:fiveCaseText}));
assert.ok(overflowBook.getWorksheet('成交統計').getSheetValues().flat().includes('武泰臻愛'),'fifth comparable must survive in complete statistics');
assert.equal(overflowBook.worksheets[0].getCell('C23').value,'武泰臻愛');
assert.equal(overflowBook.worksheets[0].getCell('D24').value,'58 萬/坪','overflow competitors must not overwrite fixed price cells');
console.log('Four-side sales impacts, complete road conditions and overflow comparable statistics passed.');

// Reproduced from the actual Huanhan return: public facilities followed the region field inline.
const legacyFacilities=detailedText.replace('公共建設：己公園已開放。庚活動中心規劃中。','區域條件：街廓逐步形成。公共建設：己公園已開放。庚活動中心規劃中。');
const legacyFacilitiesSheet=await load({report_text:legacyFacilities});
assert.match(legacyFacilitiesSheet.getCell('B15').value,/己公園已開放/);
assert.match(legacyFacilitiesSheet.getCell('B15').value,/辛運動中心/);
assert.doesNotMatch(legacyFacilitiesSheet.getCell('B14').value,/己公園|街廓逐步形成/);
console.log('Inline legacy public facilities survive export without contaminating living amenities.');


const education=await load({report_text:`01｜案件摘要
行政里：摘要舊里
國中學區：摘要國中
06｜學區與里別
- **行政里**：橫峰里（鄰別待複核）；國小學區：大園國小（115學年度）；國中學區：待複核
08｜競案分級與市場行情
國中學區：鄰案國中
`});
assert.equal(education.getCell('F7').value,'橫峰里（鄰別待複核）');
assert.equal(education.getCell('B7').value,'大園國小（115學年度）\n待複核');
const fallbackSchool=await load({report_text:`01｜案件摘要
里別：摘要里
國民中學學區：摘要國中
06｜學區與里別
基礎教育學區：大園國小（入學資格待確認）
`});
assert.equal(fallbackSchool.getCell('F7').value,'摘要里');
assert.equal(fallbackSchool.getCell('B7').value,'大園國小（入學資格待確認）\n摘要國中');
const nearby=await load({report_text:'05｜生活圈與市場定位\n公共建設：基地鄰近大園國小。'});
assert.equal(nearby.getCell('B7').value,'待複核');

const project='百達莊園';
const annual={case_name:project,market_scope:{project_id:project,market_type:'presale',use:'住宅',date_from:'2026-01-01',date_to:'2026-05-29',population_complete:true,total_count:3},
 transactions:[1700,1820,1940].map((total,i)=>({id:'case-'+i,project_id:project,market_type:'presale',use:'住宅',date:'2026-05-02',status:'valid',special:false,floor:3,total_price_wan:total,building_area_m2:40/.3025,parking_area_m2:10/.3025,parking_price_wan:[180,185,240][i],parking_spaces:1,parking_type:'坡道平面',url:'https://lvr.land.moi.gov.tw/a'}))};
const verifiedInput={research_date:'2026-05-29',report_text:reportText,research_evidence:{comparables:[annual]}};
const verifiedSheet=await load(verifiedInput);
assert.equal(verifiedSheet.getCell('G19').value,'53.9444萬/坪');
assert.equal(verifiedSheet.getCell('H19').value,'210萬／位');
assert.match(verifiedSheet.getCell('J19').value,/^115年成交3筆/);
assert.equal(verifiedSheet.getCell('G20').value,'未取得期間均價');
const {reportForOutput}=await import('../lib/reportData.mjs');
assert.match(reportForOutput(verifiedInput).report_text,/成交價格：53.9444萬／坪/);
assert.doesNotMatch(reportForOutput(verifiedInput).report_text,/成交價格：住宅約60萬/);

const previousYear={...verifiedInput,research_date:'2027-02-01',research_evidence:{comparables:[{...annual,market_scope:{...annual.market_scope,date_to:'2026-12-31'}}]}};
const rounded={...previousYear,report_text:reportText.replace('案子規劃：偉築建設','累計已售戶數：55戶\n全案戶數：66戶\n銷售率：97%\n坪數：18.4–25.6坪\n案子規劃：偉築建設')};
const priorSheet=await load(rounded);
assert.equal(priorSheet.getCell('F19').value,'18-26坪');
assert.match(priorSheet.getCell('J19').value,/115年成交3筆\n銷售率：83%\n已售／全案：55戶／66戶/);
assert.match(reportForOutput(rounded).report_text,/銷售率：83%/);
assert.doesNotMatch(reportForOutput(rounded).report_text,/銷售率：97%/);
const recordsOnly={...rounded,report_text:rounded.report_text.replace('累計已售戶數：55戶','全案成交筆數：55筆')};
assert.match((await load(recordsOnly)).getCell('J19').value,/銷售率：待複核/);
const stale={...verifiedInput,research_date:'2026-09-01'};
assert.equal((await load(stale)).getCell('G19').value,'未取得期間均價');

// Exercise the same request adapter used by the homepage download button.
const {POST:excelPost}=await import('../app/api/reports/[reportId]/excel/route.js');
const routeBook=new ExcelJS.Workbook();
const response=await excelPost(new Request('http://localhost/api/reports/regression/excel',{method:'POST',body:JSON.stringify(rounded)}),{params:Promise.resolve({reportId:'regression'})});
assert.equal(response.status,200);
await routeBook.xlsx.load(await response.arrayBuffer());
for(const key of ['F19','G19','H19','J19'])assert.equal(routeBook.worksheets[0].getCell(key).value,priorSheet.getCell(key).value);
