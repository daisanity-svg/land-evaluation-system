// Browser-only. Keep the customer's workbook, images and unrelated sheets local.
import JSZip from 'jszip';
import {ownerRows} from './reportData.mjs';

const clean = s => String(s??'').normalize('NFKC').replace(/\s/g,'').replace(/台/g,'臺');
const caseName = s => clean(s).replace(/[-－—–·]/g,'');
function parcelKey(s) {
  const m=clean(s).replace(/[-－–—]/g,'-').replace(/[，,、]?共\d+筆(?:宗地)?$/,'')
    .replace(/地號/g,'').match(/^(.+段)(\d+(?:-\d+)?(?:[,、]\d+(?:-\d+)?)*)$/);
  return m ? m[1]+m[2].split(/[,、]/).sort().join(',') : '';
}
const all=(node,tag)=>Array.from(node.getElementsByTagNameNS('*',tag));
const make=(node,tag)=>node.ownerDocument.createElementNS(node.namespaceURI,tag);
const serialize=doc=>new XMLSerializer().serializeToString(doc);
const fail=why=>{throw Error(why+'，原檔未變更。')};

async function readXml(zip,path) {
  const part=zip.file(path);
  if(!part)fail('缺少 Excel 資料 '+path);
  const src=await part.async('string');
  if(src.includes('<!DOCTYPE'))fail('不支援此外部文件格式');
  const doc=new DOMParser().parseFromString(src,'application/xml');
  if(all(doc,'parsererror').length)fail('工作表無法解析');
  return doc;
}
function text(cell,value) {
  const inline=make(cell,'is'),t=make(cell,'t');
  t.textContent=value;inline.append(t);cell.replaceChildren(inline);cell.setAttribute('t','inlineStr');
}
function setNumber(cell,values,fmt,styles) {
  const n=all(styles,'numFmts')[0],x=all(styles,'cellXfs')[0];
  if(!n||!x)fail('缺少數字格式');
  let format=all(n,'numFmt').find(el=>el.getAttribute('formatCode')===fmt);
  if(!format){
    format=make(n,'numFmt');
    const ids=all(n,'numFmt').map(el=>Number(el.getAttribute('numFmtId')));
    format.setAttribute('numFmtId',String(Math.max(163,...ids)+1));
    format.setAttribute('formatCode',fmt);n.append(format);n.setAttribute('count',String(n.children.length));
  }
  const style=x.children[Number(cell.getAttribute('s')||0)];
  if(!style)fail('找不到價格格式');
  const copy=style.cloneNode(true);
  copy.setAttribute('numFmtId',format.getAttribute('numFmtId'));copy.setAttribute('applyNumberFormat','1');
  const index=Array.from(x.children).findIndex(el=>el.isEqualNode(copy));
  cell.setAttribute('s',String(index<0?x.children.length:index));
  if(index<0){x.append(copy);x.setAttribute('count',String(x.children.length));}
  const v=make(cell,'v'),f=make(cell,'f');
  const total=values.reduce((s,i)=>s+i.amount,0),units=values.reduce((s,i)=>s+i.units,0);
  if(!units || !values.every(i=>Number.isFinite(i.amount)&&i.amount>0))fail('沒有可用的單價樣本');
  const avg=total/units, cached=Math.round(avg*100)/100;
  const precision=Math.round(avg)===Math.round(cached)?2:10;
  v.textContent=String(precision===2?cached:Number(avg.toFixed(10)));
  const args=values.map(i=>i.amount).join(',');
  f.textContent='ROUND(SUM('+args+')/'+units+','+precision+')';
  if(values.length>255||f.textContent.length>8000)f.textContent='ROUND('+total+'/'+units+','+precision+')';
  cell.setAttribute('t','n');cell.replaceChildren(f,v);
}
export async function updateOwnerWorkbook(input,report){
  if(input.byteLength>25*1024*1024)fail('請使用 25 MB 以內的同案 Excel 簡表');
  const projected=ownerRows(report);
  if(!projected.length||projected.some(row=>!row.complete))fail('競案清單不完整，請先補齊分頁或核對統計期間');
  const zip=await JSZip.loadAsync(input);
  if(Object.keys(zip.files).some(p=>/vbaProject|_xmlsignatures/i.test(p)))fail('不支援巨集或數位簽章');
  const entries=Object.keys(zip.files).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  if(entries.length!==1)fail('請選取只有一張工作表的業主交卷版，避免沿用其他頁舊資料');
  const path=entries[0],sheet=await readXml(zip,path),styles=await readXml(zip,'xl/styles.xml');
  const shared=zip.file('xl/sharedStrings.xml')?all(await readXml(zip,'xl/sharedStrings.xml'),'si').map(el=>all(el,'t').map(t=>t.textContent).join('')):[];
  const cells=new Map(all(sheet,'c').map(c=>[c.getAttribute('r'),c]));
  function val(ref){
    const c=cells.get(ref);
    if(!c)return '';
    const v=all(c,'v')[0]?.textContent;
    if(c.getAttribute('t')==='s')return shared[Number(v)]||'';
    return v??all(c,'t').map(t=>t.textContent).join('');
  }
  const land=parcelKey(report.land_number);
  if(!land||!clean(report.client)||clean(val('B2'))!==clean(report.client)||parcelKey(val('F3'))!==land)
    fail('配合業主或完整地號與原檔不符');
  const headers=['建設公司','案名','狀態','房型','坪數','價格','車位價格','資訊來源','備註'];
  const rows=all(sheet,'row').map(el=>Number(el.getAttribute('r')));
  const header=rows.filter(i=>headers.every((h,j)=>clean(val('BCDEFGHIJ'[j]+i))===h));
  if(header.length!==1)fail('未能唯一定位個案參考九欄');
  const stop=rows.find(i=>i>header[0]&&clean(val('A'+i))==='價格預判');
  if(!stop)fail('找不到價格預判分界');
  const used=new Set(),changes=[];
  for(const item of projected){
    const matches=rows.filter(i=>i>header[0]&&i<stop&&caseName(val('C'+i))===caseName(item.name));
    if(matches.length!==1||used.has(matches[0]))fail(item.name+' 未能唯一對應原表');
    const i=matches[0];used.add(i);
    const required=col=>cells.get(col+i)||fail(item.name+' 缺少 '+col+' 欄');
    if(item.status)text(required('D'),item.status);
    if(item.owner.homes.length)setNumber(required('G'),item.owner.homes.map(t=>({amount:t.price,units:1})),'0"萬/坪"',styles);
    else text(required('G'),'無可採住宅樣本');
    const lots=item.owner.parking.filter(t=>t.type===item.carType);
    if(lots.length)setNumber(required('H'),lots.map(t=>({amount:t.amount,units:t.spaces})),'0"萬"',styles);
    else text(required('H'),'無可採車位樣本');
    text(required('J'),item.note);
    changes.push(item.name);
  }
  if(!changes.length)fail('未找到可更新個案');
  zip.file(path,serialize(sheet));zip.file('xl/styles.xml',serialize(styles));
  return zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
