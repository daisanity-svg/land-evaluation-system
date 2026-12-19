import {educationForExport} from './educationExport.mjs';
import {canonicalSummary,reportForOutput,ownerRows} from './reportData.mjs';
import ExcelJS from 'exceljs';
import { assessReportQuality } from './reportQuality.mjs';
import { LAND_EVALUATION_EXCEL_TEMPLATE_BASE64 } from './landEvaluationExcelTemplate.js';

function normalize(text) {
  let value = String(text || '').trim();
  if (!value) return '';
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object') value = parsed.report_text || parsed.reportText || parsed.text || parsed.report || value;
  } catch {}
  return String(value)
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function compact(text) { return String(text || '').replace(/\s+/g, ' ').trim(); }
function strip(text) { return String(text || '').replace(/^\s*[-*]\s+/, '').replace(/\*\*/g, '').replace(/`/g, '').trim(); }
function firstNonEmpty(...values) { return values.find((v) => compact(v)) || ''; }

function splitSections(reportText) {
  const source = normalize(reportText);
  const re = /^\s*(\d{1,2})\s*[｜|]\s*([^\n]+?)\s*$/gm;
  const matches = Array.from(source.matchAll(re));
  const sections = {};
  if (!matches.length) { sections['00'] = source; return sections; }
  matches.forEach((m, i) => {
    const id = String(m[1]).padStart(2, '0');
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : source.length;
    sections[id] = source.slice(start, end).trim();
  });
  return sections;
}

function extractLine(text, labels) {
  const source = normalize(text);
  for (const label of labels) {
    const escaped = String(label).replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
    // Newer reports sometimes use a more descriptive field name, e.g.「屋齡／進度」.
    const m = source.match(new RegExp(`(?:^|\\n)\\s*${escaped}(?:[／/][^\\n：:]*)?\\s*[：:]\\s*([^\\n]+)`));
    if (m?.[1]) return strip(m[1]);
  }
  return '';
}

function extractFieldBlock(text, labels) {
  // Legacy returns sometimes put the next label after a sentence, on the same line.
  const source=normalize(text).replace(/([。；;])[ \t]*(交通通勤|交通動線|生活機能|公共建設|區域條件|市場定位|市場行情總結)[ \t]*[：:]/g,'$1\n$2：');
  for(const label of labels) {
    const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const start=source.match(new RegExp(`(?:^|\\n)[ \t]*${escaped}[ \t]*[：:][ \t]*`));
    if(!start)continue;
    const tail=source.slice(start.index+start[0].length);
    const end=tail.search(/\n[ \t]*(?:交通通勤|交通動線|生活機能|公共建設|區域條件|市場定位|市場行情總結)[ \t]*[：:]/);
    return tail.slice(0,end<0?tail.length:end).trim();
  }
  return '';
}

function extractPercent(text, label) {
  const escaped = String(label).replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
  const m = compact(text).match(new RegExp(`${escaped}\\s*(?:[：:]|為|約|約為)?\\s*(\\d+(?:\\.\\d+)?\\s*%)`));
  return m?.[1] ? m[1].replace(/\\s+/g, '') : '';
}
function firstParagraph(text) {
  const paragraph = normalize(text).split(/\n\s*\n/).find((item) => compact(item));
  return paragraph ? compact(paragraph) : '';
}
function sentenceContaining(text, pattern) {
  const sentences = normalize(text).split(/(?<=[。！？\n])/).map((item) => compact(item)).filter(Boolean);
  return sentences.find((item) => pattern.test(item)) || '';
}

function extractAfterHeading(text, heading) {
  const source = normalize(text);
  const m = source.match(new RegExp(`${heading}\\s*[：:]?\\s*\\n?([^\\n]+)`));
  return m?.[1] ? strip(m[1]) : '';
}

function extractProductBlock(text, heading, nextHeadings = []) {
  const source = normalize(text);
  const start = source.match(new RegExp(`(?:^|\\n)\\s*${heading}\\s*[：:]?\\s*(?:\\n|$)`, 'm'));
  if (!start || start.index === undefined) return '';
  const from = start.index + start[0].length;
  const tail = source.slice(from);
  const boundary = nextHeadings
    .map((next) => tail.search(new RegExp(`(?:^|\\n)\\s*${next}\\s*[：:]?`, 'm')))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  return tail.slice(0, boundary === undefined ? tail.length : boundary)
    .split('\n')
    .map(strip)
    .filter(Boolean)
    .join('；');
}

function cleanPriceValue(value) {
  return compact(value)
    .replace(/建議成交價格[：:]?/g, '')
    .replace(/建議價格[：:]?/g, '')
    .replace(/萬元/g, '萬')
    .replace(/／/g, '/')
    .replace(/每坪/g, '/坪')
    .trim();
}
function priceNumberOnly(value, unit = '萬/坪') {
  if (/待|未確認|未核|不足|不可|不能|不適用|無成交/.test(String(value || ''))) return '';
  const source = cleanPriceValue(value).normalize('NFKC');
  const number = '(\\d+(?:\\.\\d+)?(?:\\s*[~\\-到至]\\s*\\d+(?:\\.\\d+)?)?)';
  const denominator = /位/.test(unit) ? '位' : '坪';
  // A date or transaction count may precede the actual price. Never select
  // the first arbitrary number, or a parking amount for a residential cell.
  const explicit = source.match(new RegExp(number + '\\s*萬\\s*/\\s*' + denominator));
  const prefix = source.match(new RegExp('/\\s*' + denominator + '\\s*' + number + '\\s*萬'));
  const scalar = source.match(new RegExp('^(?:約|住宅約|住宅|均價|平均單價)?\\s*' + number + '\\s*(?:萬)?(?:\\s*[（(]初估[）)])?$'));
  const m = explicit || prefix || scalar;
  return m ? m[1].replace(/[~\-－到至]/g, '～').replace(/\s+/g, '') : '';
}
function priceWithUnit(value, unit) {
  const n = priceNumberOnly(value, unit);
  return n ? `${n} ${unit}${/初估|推估|估算/.test(String(value)) ? '（初估）' : ''}` : /不適用/.test(String(value)) ? '不適用' : '待複核';
}

function parseIsoDate(value) {
  const match = compact(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function extractPrice(section09, summaryText, kind) {
  const source = normalize(section09);
  const labels = kind === 'residential' ? ['二樓以上住宅', '住宅'] : kind === 'shop' ? ['店面'] : ['坡道平面車位', '車位'];
  for (const label of labels) {
    const block = source.match(new RegExp(`${label}[：:]?\\s*\\n(?:[^\\n]*\\n){0,2}?\\s*建議成交價格\\s*[：:]\\s*([^\\n]+)`));
    if (block?.[1]) return block[1];
    const line = source.match(new RegExp(`${label}[^\\n：:]*[：:]\\s*([^\\n]+)`));
    if (line?.[1]) return line[1];
  }
  const all = normalize(summaryText || '');
  if (kind === 'residential') return (all.match(/二樓以上住宅\s*([\d\.]+\s*[～~\-－到至]\s*[\d\.]+)\s*萬?\s*[／/]\s*坪/) || [])[1] || '';
  if (kind === 'shop') return (all.match(/店面\s*([\d\.]+\s*[～~\-－到至]\s*[\d\.]+)\s*萬?\s*[／/]\s*坪/) || [])[1] || '';
  return (all.match(/(?:坡道平面車位|車位)\s*([\d\.]+\s*[～~\-－到至]\s*[\d\.]+)\s*萬?\s*[／/]\s*位/) || [])[1] || '';
}

function normalizeLayout(text) {
  const s = compact(text).replace(/[–—]/g,'-');
  const range=s.match(/([一二兩三四五六七八九])(?:房)?[～~\-－到至]([一二兩三四五六七八九])房/);
  if(range){const numeral=v=>'零一二三四五六七八九'.indexOf(v.replace('兩','二'));return numeral(range[1])+'-'+numeral(range[2])+'房';}
  const listed=s.match(/([1-9](?:[、,，及][1-9])+)房/);
  if(listed)return listed[1].split(/[、,，及]/).join('、')+'房';
  const m = s.match(/(\d+)\s*[～~\-－到至]\s*(\d+)\s*房/);
  if (m) return `${m[1]}-${m[2]}房`;
  const zh = s.match(/([一二三四五六七八九十]+)房\s*[～~\-－到至]\s*([一二三四五六七八九十]+)房/);
  if (zh) return `${zh[1]}房到${zh[2]}房`;
  const digits = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const compound = [...s.matchAll(/([1-9])\s*\+\s*([1-9])\s*房/g)];
  if(compound.length){
    const labels=[...s.matchAll(/([1-9一二兩三四五六七八九])(?:\s*\+\s*([1-9]))?\s*房/g)].map(m=>`${digits[m[1]]||Number(m[1])}${m[2]?'+'+m[2]:''}房`);
    return [...new Set(labels)].join('、');
  }
  const rooms = Array.from(s.matchAll(/([1-9一二兩三四五六七八九])\s*房/g), m => digits[m[1]] || Number(m[1]));
  if (rooms.length) return Math.min(...rooms) === Math.max(...rooms) ? `${rooms[0]}房` : `${Math.min(...rooms)}-${Math.max(...rooms)}房`;
  return '';
}
function normalizeSize(text) {
  // Site/landscape areas are not apartment sizes, even in the same sentence.
  const productText=compact(text).replace(/[–—]/g,'-').replace(/(?:基地(?:面積)?|土地面積|地坪|中庭(?:面積)?|公設面積)(?:約|為|：|:|\s)*[\d,.]+\s*坪/g,'');
  const groups = Array.from(productText.matchAll(/(\d+(?:\.\d+)?(?:\s*[～~\-－到至／/、]\s*\d+(?:\.\d+)?)*)\s*坪/g));
  const values = groups.flatMap(m => m[1].match(/\d+(?:\.\d+)?/g).map(Number));
  if (!values.length) return '';
  const min = Math.round(Math.min(...values)), max = Math.round(Math.max(...values));
  return min === max ? `${min}坪` : `${min}-${max}坪`;
}

function splitCaseBlocks(section08) {
  const source = normalize(section08);
  const re = /^\s*競案[一二三四五六七八九十0-9]+\s*[｜|]\s*([^\n]+)\s*$/gm;
  const matches = Array.from(source.matchAll(re));
  return matches.map((m, i) => ({
    name: strip(m[1]),
    body: source.slice(m.index + m[0].length, i + 1 < matches.length ? matches[i + 1].index : source.length).trim(),
  }));
}
function parseCase(block) {
  const body = normalize(block.body);
  const planning = extractLine(body, ['案子規劃']);
  const price = extractLine(body, ['成交價格']);
  const age = extractLine(body, ['狀態','屋齡']);
  const transaction = firstNonEmpty(extractLine(body, ['成交期間']), extractLine(body, ['近半年成交', '近一年成交']));
  const period = firstNonEmpty(extractLine(body, ['成交期間']), transaction.match(/近[半年一二三四五六七八九十]+/)?.[0]);
  const count = firstNonEmpty(extractLine(body, ['成交筆數', '住宅成交筆數', '近半年有效成交筆數']), transaction.match(/(?:共|約|至少)?\s*(\d+)\s*筆/)?.[1] ? `${transaction.match(/(?:共|約|至少)?\s*(\d+)\s*筆/)?.[1]}筆` : '');
  const explicitBuilder = extractLine(body, ['建設公司', '建商']);
  const planningLead = compact(planning).split(/[，,；;]/)[0];
  const builder = firstNonEmpty(explicitBuilder, /(?:建設|建築|開發|營造)$/.test(planningLead) ? planningLead : '');
  const parking = body.match(/(?:坡道平面)?車位(?:價格|參考成交)?(?:約)?\s*(\d+(?:\.\d+)?\s*[～~\-－到至]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?)\s*萬(?:元)?(?:\s*[／/]\s*位)?/);
  const opening = age.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*開案/);
  const openingNote = opening ? `${Number(opening[1]) - 1911}.${String(opening[2]).padStart(2, '0')}開案` : '';
  const transactionNote = count && !/待|未|不足/.test(count) ? `${period || '近一年'}成交${count}` : '成交待複核';
  const source = extractLine(body, ['資訊來源', '資料來源']);
  const statistics = ['全案有效成交筆數', '近半年有效成交筆數', '銷售率', '月均成交量']
    .map(label => { const value = extractLine(body, [label]); return value ? `${label.replace('全案有效成交筆數','全案成交').replace('近半年有效成交筆數','近半年成交').replace('月均成交量','月均成交')}：${/待|未|不足/.test(value)?'待複核':value.split(/[；;]/)[0]}` : ''; }).filter(Boolean);
  const explicitParking = extractLine(body, ['車位價格']);
  const openingTime = extractLine(body, ['開案時間']);
  return {
    builder: firstNonEmpty(builder, '待複核'),
    name: block.name,
    status: firstNonEmpty(
      age
        .replace(/，?\s*\d{4}\s*年\s*\d{1,2}\s*月\s*開案/g, '')
        .replace(/^約/, '')
        .replace(/^[，,、；;：:\s]+/, '')
        .trim(),
      '待複核',
    ),
    layout: firstNonEmpty(extractLine(body, ['房型', '規劃房型']), normalizeLayout(planning), '待複核'),
    size: firstNonEmpty(normalizeSize(extractLine(body, ['坪數', '規劃坪數']) || planning), '待複核'),
    price: priceNumberOnly(price) ? `${priceNumberOnly(price)}萬/坪` : '未取得期間均價',
    parking: explicitParking || (parking?.[1] && !/待複核|未確認/.test(price) ? `${parking[1].replace(/[~\-－到至]/g, '～')}萬/位` : '待複核'),
    source: /實價登錄|內政部.*實價/.test(source) ? '實價登錄' : source ? conciseSource(source) : '待複核',
    originalSource:source,
    sourceUrl: extractLine(body, ['來源網址']),
    period, count, rawPrice:price, parkingType:extractLine(body,['車位類型']),
    opening: openingTime || openingNote,
    sold:extractLine(body,['累計已售戶數','已售戶數']), total:extractLine(body,['全案戶數','可售戶數']), rate:extractLine(body,['銷售率']),
    rawStatus:age, classification:extractLine(body,['競案等級']),
    statistics,
    note: firstNonEmpty(extractLine(body, ['統計備註']), [openingTime ? (/待|未/.test(openingTime)?'開案待複核':openingTime.split(/[；;]/)[0]) : openingNote, transactionNote, ...statistics].filter(Boolean).join('；'), extractLine(body, ['競案等級']), extractLine(body, ['參考價值']).slice(0, 28), '待複核'),
  };
}
function extractDirection(section04, direction) {
  const row = normalize(section04).match(new RegExp(`${direction}向\\s*[｜|]\\s*([^｜|\\n]+)(?:[｜|]([^\\n]+))?`));
  if (row) return [strip(row[1]), row[2] ? '銷售影響：'+strip(row[2]) : ''].filter(Boolean).join('；');
  const labelled = extractLine(section04, [`${direction}向`, `${direction}側`, `${direction}面`]);
  if (labelled) return labelled;
  const sentence = sentenceContaining(section04, new RegExp(`${direction}(?:側|向|面)`));
  return sentence ? strip(sentence) : '';
}
function extractListItems(section11, title) {
  const source = normalize(section11);
  const start = source.indexOf(title);
  if (start < 0) return [];
  const rest = source.slice(start + title.length);
  const next = rest.search(/\n\s*(銷售優勢|銷售抗性|劣勢|優勢)\s*[：:]/);
  return (next >= 0 ? rest.slice(0, next) : rest)
    .split('\n')
    .map((line) => strip(line).replace(/^\d+[.、．]\s*/, '').replace(/^[一二三四五六七八九十]+[.、．]\s*/, ''))
    .filter(Boolean);
}

function parseReportText(reportText, report = {}) {
  const s = splitSections(reportText);
  const canonical=canonicalSummary(reportText,report);
  const s01 = s['01'] || reportText;
  const s03 = s['03'] || '';
  const s04 = s['04'] || '';
  const s05 = s['05'] || '';
  const s08 = s['08'] || '';
  const s09 = s['09'] || '';
  const s10 = s['10'] || '';
  const s11 = s['11'] || '';
  return {
    client: firstNonEmpty(report.client, extractLine(s01, ['配合業主'])),
    researchDate: firstNonEmpty(report.research_date, extractLine(s01, ['調研日期'])),
    location: canonical.location,
    landNumber: firstNonEmpty(report.land_number, extractLine(s01, ['目標地號', '標的地號'])),
    zoning: canonical.zone,
    area: canonical.area,
    coverage: firstNonEmpty(extractLine(s01, ['建蔽率']), extractLine(s03, ['建蔽率']), extractPercent(`${s01}\n${s03}\n${report.summary?.zoning || ''}`, '建蔽率'), '待複核'),
    far: firstNonEmpty(extractLine(s01, ['容積率']), extractLine(s03, ['容積率']), extractPercent(`${s01}\n${s03}\n${report.summary?.zoning || ''}`, '容積率'), '待複核'),
    road: canonical.road,
    landPrice: '待複核',
    ...educationForExport(s),
    north: firstNonEmpty(extractDirection(s04, '北'), '待複核'),
    west: firstNonEmpty(extractDirection(s04, '西'), '待複核'),
    south: firstNonEmpty(extractDirection(s04, '南'), '待複核'),
    east: firstNonEmpty(extractDirection(s04, '東'), '待複核'),
    traffic: firstNonEmpty(extractFieldBlock(s05, ['交通通勤', '交通動線']), sentenceContaining(s05, /(交通|通勤|聯外|道路|車站)/), sentenceContaining(s04, /(道路|路寬|臨路|[路街道])/), '待複核'),
    living: firstNonEmpty(extractFieldBlock(s05, ['生活機能']), firstParagraph(s05), '待複核'),
    publicFacility: firstNonEmpty(extractFieldBlock(s05, ['公共建設']), '待複核'),
    market: firstNonEmpty(extractFieldBlock(s08, ['市場行情總結']), s08.split('市場行情總結：')[1]?.trim(), [...normalize(s08).split('\n').filter((item) => compact(item))].reverse().find((item) => /(?:市場|行情|成交|價格)/.test(item)), '待複核'),
    product: firstNonEmpty(extractLine(s01, ['建議產品']), [
      extractProductBlock(s10, '兩房產品', ['三房產品', '不建議產品']),
      extractProductBlock(s10, '三房產品', ['不建議產品']),
    ].filter(Boolean).join('\n'), `${extractAfterHeading(s10, '兩房產品')}\n${extractAfterHeading(s10, '三房產品')}`.trim(), normalize(s10).split('\n').filter((item) => /^\s*(?:2|3|兩|三)房\s*[：:]/.test(item)).map(strip).join('\n'), '待複核'),
    cases: splitCaseBlocks(s08).map(parseCase).filter((item) => item.name && item.name !== '待複核'),
    residentialPrice: extractPrice(s09, s01, 'residential'),
    shopPrice: extractPrice(s09, s01, 'shop'),
    parkingPrice: extractPrice(s09, s01, 'parking'),
    advantages: extractListItems(s11, '銷售優勢：'),
    weaknesses: extractListItems(s11, '銷售抗性：'),
  };
}

function conciseSource(value) {
  const publishers = [['591',/591/],['實價登錄',/內政部|實價登錄/],['樂居',/樂居/],['永慶',/永慶/],['房地王',/房地王/],['建商資料',/建商|公司沿革|興業公司/]].filter(([,re])=>re.test(value)).map(([name])=>name);
  const date = value.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  return (publishers.length?publishers.join('、'):value.split(/[，；;]/)[0])+(date?'\n'+date:'');
}
function conciseCell(value, address) {
  if(typeof value !== 'string')return value || '';
  const text=value.trim();
  if(['B4','B5','F5'].includes(address)&&/待複核|待確認/.test(text))return '待複核';
  if(/^[DGH]2[0-2]$|^[DGH]19$/.test(address)&&/待複核|待確認/.test(text))return '待複核';
  if(/^E(?:19|2[0-2])$/.test(address))return text.replace(/；本次僅比較兩房、三房。?/,'');
  if(['B3'].includes(address)&&! /待複核|待確認|尚未|未能/.test(text))return text.split(/(?<=[。])/)[0] || text;
  return text;
}
const CENTER = { horizontal:'center', vertical:'middle', wrapText:true };
const LEFT = { horizontal:'left', vertical:'middle', wrapText:true };
function setCell(sheet, address, value, align = LEFT) {
  const cell = sheet.getCell(address);
  cell.value = conciseCell(value, address);
  // Preserve the fixed template alignment, font, border and dimensions.
  if (typeof value === 'string' && cell.value !== value.trim()) {
    const original = `完整內容：${value.trim()}`;
    cell.note = cell.note ? `${cell.note}\n${original}` : original;
  }
}
export async function buildLandEvaluationExcelBuffer(report) {
  const originalReport=report;
  report=reportForOutput(report);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(LAND_EVALUATION_EXCEL_TEMPLATE_BASE64, 'base64'));
  const sheet = workbook.worksheets[0];
  const quality = assessReportQuality(originalReport,{sourceChecks:report.summary?._source_checks||[]});
  sheet.getCell('A1').value = '丸獸品牌整合行銷　土地評估分析表｜'+(quality.status==='ready_for_review'?'待最終審閱':'初評草稿')+'｜完整內容見評估全文';
  const data = parseReportText(report.report_text || '', report);
  [['B2',data.client],['B3',data.location],['F3',data.landNumber],['B4',data.zoning],['F4',data.area],['B5',data.coverage],['F5',data.far],['B6',data.road],['F6',data.landPrice],['B7',data.school],['F7',data.village],['C9',data.north],['C10',data.west],['C11',data.south],['C12',data.east],['B13',data.traffic],['B14',data.living],['B15',data.publicFacility],['B16',data.market],['B17',data.product]].forEach(([addr,val])=>setCell(sheet,addr,val));
  // The two school levels may wrap across several lines; keep both visible.
  const schoolLines=data.school.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil([...line].reduce((w,c)=>w+(c.codePointAt(0)>255?1:.55),0)/23)),0);
  const villageLines=Math.max(1,Math.ceil(data.village.length/38));
  sheet.getRow(7).height=Math.max(sheet.getRow(7).height||20,Math.max(schoolLines,villageLines)*16+6);
  const directionSection = splitSections(report.report_text || '')['04'] || '';
  const directions = Array.from(directionSection.matchAll(/^\s*((?:東北|東南|西北|西南|東|南|西|北)向)\s*[｜|]\s*([^｜|\n]+)(?:[｜|]([^\n]+))?/gm));
  if (directions.length === 4 && new Set(directions.map(x => x[1])).size === 4) {
    directions.forEach((item,i)=>{
      setCell(sheet,'B'+(9+i),item[1],CENTER);
      setCell(sheet,'C'+(9+i),strip(item[2]));
      if(item[3])sheet.getCell('C'+(9+i)).note='銷售影響：'+strip(item[3]);
    });
  }
  const researchDate = parseIsoDate(data.researchDate);
  setCell(sheet, 'F2', researchDate || data.researchDate);
  if (researchDate) sheet.getCell('F2').numFmt = 'yyyy-mm-dd';
  const statsSheet = workbook.addWorksheet('成交統計');
  statsSheet.columns = [{header:'案名',key:'name',width:24},{header:'欄位',key:'field',width:22},{header:'完整內容與限制',key:'value',width:100}];
  statsSheet.getRow(1).font={bold:true};
  statsSheet.views=[{state:'frozen',ySplit:1}];
  if (!data.cases.length) {
    statsSheet.addRow(['尚無可輸出的競案資料','未完成統計','未取得逐案固定欄位；不是零成交，不可據此判斷行情。']);
  }
  const projected=ownerRows(originalReport);
  const prior=parseReportText(originalReport.report_text||'',originalReport).cases;
  const extra=Math.max(0,data.cases.length-4);
  const address=(col,row)=>col+(row+extra);
  if(extra){
    const lower=sheet.model.merges.filter(range=>Number(range.match(/\d+/)[0])>=23);
    const heights=Array.from({length:24},(_,i)=>sheet.getRow(23+i).height);
    lower.forEach(r=>sheet.unMergeCells(r));
    sheet.unMergeCells('A18:A22');
    sheet.spliceRows(23,0,...Array.from({length:extra},()=>[]));
    lower.forEach(r=>sheet.mergeCells(r.replace(/\d+/g,n=>String(Number(n)+extra))));
    sheet.mergeCells('A18:A'+(22+extra));
    heights.forEach((h,i)=>{sheet.getRow(23+extra+i).height=h;});
    for(let i=0;i<extra;i++){
      sheet.getRow(23+i).height=sheet.getRow(22).height;
      for(const col of 'BCDEFGHIJ')sheet.getCell(col+(23+i)).style={...sheet.getCell(col+'22').style};
    }
  }
  data.cases.forEach((item, index) => {
    const view=projected.find(x=>x.name===item.name);
    const known=view?.complete;
    const home=known?view.owner.unit_mean:null, park=known?view.car.mean:null;
    const diagnostic=known&&view.owner.basis==='591'?'591列示價格，官方拆價另核。':'';
    for(const [field,val] of [['競案分類',item.classification],['屋齡與進度',item.rawStatus],['成交期間',item.period],
      ['成交筆數',item.count],['住宅筆數',known?view.owner.housing_count+'筆':'待複核'],
      ['住宅價格及樣本限制',item.rawPrice],['車位類型',item.parkingType],
      ['車位成交位數',known?view.car.spaces+'位可計價':'待複核'],['車位價格及樣本限制',item.parking],
      ['採價來源',view?.basis],['統計備註',[view?.filterSummary,diagnostic+item.note].filter(Boolean).join('。')]]) {
      const detail=statsSheet.addRow([item.name,field,val||'待複核']);detail.alignment={vertical:'top',wrapText:true};detail.height=Math.max(30,Math.ceil(String(val||'').length/65)*16+10);
    }

    if(!known){
      const raw=prior.find(t=>t.name===item.name);
      if(raw){
        const note=statsSheet.addRow([item.name,'原始記錄（不作期間統計）',[raw.count,raw.rawPrice,raw.parking].filter(Boolean).join('；')]);
        note.alignment={wrapText:true,vertical:'top'};note.height=60;
      }
    }
    const row = 19 + index;
    const urls = item.sourceUrl.match(/https?:\/\/[^\s、，；]+/g) || [];
    if (item.originalSource||urls.length) sheet.getCell(`I${row}`).note = [item.originalSource,...urls].filter(Boolean).join('\n');
    const skipped=/指定/.test(item.name)&&(/受阻|不採價/.test(item.period+' '+item.note)||/待核/.test(item.name));
    const stats=skipped?'指定案待查｜不採價':view?.note||'期間筆數待複核';
    const opening=item.opening&&!/待|未|不明/.test(item.opening)?'\n'+item.opening.split(/[；;]/)[0]:'';
    const status=view?.status||item.status+opening;
    for(const [col,val] of [['B',item.builder],['C',item.name],['D',status],['E',item.layout],['F',item.size],['G',item.price],['H',item.parking],['I',item.source],['J',stats]])setCell(sheet,col+row,val);
    for(const [col,value,fmt] of [['G',home,'0"萬/坪"'],['H',park,'0"萬"']]){
      if(value==null)continue;
      const cell=sheet.getCell(col+row);
      cell.style={...cell.style,numFmt:fmt};
      cell.value=value;
      cell.note=(diagnostic||'')+(col==='G'?'住宅樣本 '+view.owner.housing_count+' 筆':'同型車位 '+view.car.spaces+' 位')+'，'+item.period;
    }
    sheet.getCell('J'+row).note=[item.period,item.count,view?.filterSummary,item.note].filter(Boolean).join('；');
  });
  setCell(sheet, address('D',23), priceWithUnit(data.residentialPrice, '萬/坪'), CENTER);
  setCell(sheet, address('H',23), priceWithUnit(data.shopPrice, '萬/坪'), CENTER);
  setCell(sheet, address('H',24), priceWithUnit(data.parkingPrice, '萬/位'), CENTER);
  // The fixed brief has three slots. Extra points remain visible by title in
  // the last slot, with every original paragraph retained on the full sheet.
  for(const [items,start] of [[data.advantages,26],[data.weaknesses,30]]) {
    items.slice(0,3).forEach((item,index)=>{
      const remaining=index===2?items.slice(2):[item];
      const display=remaining.length>1?remaining.map((v,j)=>`${index+j+1}. ${v.split(/[：:]/)[0]}`).join('；')+'（詳評估全文）':`${index+1}. ${item}`;
      setCell(sheet,address("B",start+index),display);
    });
  }
  const fullSheet=workbook.addWorksheet('評估全文');
  fullSheet.columns=[{key:'text',width:110}];
  fullSheet.views=[{state:'frozen',ySplit:2}];
  const titleRow=fullSheet.addRow(['土地評估｜'+(quality.status==='ready_for_review'?'待最終審閱':'初評草稿｜尚未通過完整核實')]);
  titleRow.font={bold:true,size:14};titleRow.height=28;
  fullSheet.addRow([report.land_number||data.landNumber]);
  for(const paragraph of normalize(report.report_text||'').split('\n').filter(v=>v.trim())) {
    const row=fullSheet.addRow([paragraph]);row.alignment={vertical:'top',wrapText:true};
    row.height=Math.max(24,Math.ceil([...paragraph].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0)/100)*16+10);
    if(/^\d{2}[｜|]/.test(paragraph))row.font={bold:true,size:12};
  }
  fullSheet.pageSetup={orientation:'portrait',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:2'};
  fullSheet.pageSetup.printArea=`A1:A${fullSheet.rowCount}`;
  sheet.getCell(address('A',34)).value = null;
  sheet.pageSetup.printArea = 'A1:J'+(46+extra);
  if(extra){sheet.pageSetup.fitToPage=true;delete sheet.pageSetup.scale;}
  statsSheet.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:1'};
  return workbook.xlsx.writeBuffer();
}
