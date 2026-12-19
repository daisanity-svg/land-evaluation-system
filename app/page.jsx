'use client';
import { createPortal } from 'react-dom';
import './home-document.css';
import './intake-ux.css';
import ReportSkeleton from './components/ReportSkeleton.jsx';
import MapHandoff from './components/MapHandoff.jsx';
import { intakePrompt, intakeUrls } from '../lib/researchIntake.mjs';
import ResearchIntake, {SiteFrontage} from './components/ResearchIntake.jsx';
import {OWNER_DATA_POLICY} from '../lib/researchProcessPolicy.mjs';
import {RESEARCH_RECOVERY_POLICY} from '../lib/researchRecoveryPolicy.mjs';
import {canonicalSummary,reportForOutput,priceCards,researchBlocked} from '../lib/reportData.mjs';
import {checkpointPayload,saveCheckpoint,loadCheckpoint} from '../lib/researchCheckpoint.mjs';
import {checkedArtifact} from '../lib/downloadArtifact.mjs';
import {fieldBlock} from '../lib/reportFields.mjs';

import { useEffect, useMemo, useState, useRef } from 'react';
import ReportAdjustments from './components/ReportAdjustments.jsx';
import OwnerScreenshot from './components/OwnerScreenshot.jsx';
import ParcelLocation from './components/ParcelLocation.jsx';
import { validateTemplate } from '../lib/reportTemplate.mjs';
import { assessReportQuality } from '../lib/reportQuality.mjs';

const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
const GPT_URL = 'https://chatgpt.com/';
const LAND_MCP_APP_NAME = '丸獸品牌整合行銷土地評估 MCP';
const STORAGE_KEY = 'hiyes-land-evaluation-draft-v9-reading-mode';
const HANDOFF_SESSION_KEY = 'hiyes-approved-research-handoff-v1';
const createReportId = () => `hy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const intakeFor = form => form.researchIntake?.land === form.landNumber.trim() ? form.researchIntake : {};
const emptyForm = { client: '', researchDate: today, landNumber: '', reportText: '', summary: null };
const SECTIONS = ['01｜案件摘要','02｜基地基本條件','03｜法規與量體初判','04｜臨路條件與基地四向現況','05｜生活圈與市場定位','06｜學區與里別','07｜目標客群判斷','08｜競案分級與市場行情','09｜價格預判','10｜產品規劃建議','11｜銷售優勢與抗性','12｜結論'];
const DISPLAY_ORDER = ['02','03','04','05','06','07','08','09','10','11','12','14'];

function normalize(text){return String(text || '').replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/\n{3,}/g,'\n\n').trim()}
function compact(text){return String(text || '').replace(/\s+/g,' ').trim()}
function cleanMarkdown(text){return String(text || '').replace(/^\s*#{1,6}\s*/,'').replace(/^\s*>\s*/,'').replace(/^\s*[-*]\s+/,'').replace(/\*\*/g,'').replace(/`/g,'').trim()}
function stripLabelWords(text){return cleanMarkdown(text).replace(/^\s*(主標|次標)\s*[：:]\s*/,'').replace(/^\s*說明\s*[：:]\s*/,'').replace(/\s*(主標|次標)\s*[：:]\s*/g,' ').replace(/\s*說明\s*[：:]\s*/g,' ').replace(/代銷結論/g,'結論').trim()}
function isUnknown(value){const v=compact(value);return !v || v.includes('待複核') || v.includes('依公開資料初判') || v === '未指定'}
function firstUseful(...values){return values.find(v=>!isUnknown(v)) || values.find(Boolean) || '依公開資料初判／待複核'}
function fileName(form){return `${form.client || '土地評估'}_${form.landNumber || '地號'}_${form.researchDate || today}`.replace(/[\\/:*?"<>|]/g,'-')}
function extractLine(text, keys){const source = normalize(text);for(const key of keys){const match = source.match(new RegExp(`${key}\\s*[：:]\\s*([^\\n]+)`));if(match?.[1]) return stripLabelWords(match[1])}return ''}
function extractSentence(text,keys){return fieldBlock(text,keys)}
function matchText(text, patterns){const source=compact(text);for(const p of patterns){const m=source.match(p);if(m?.[0]) return stripLabelWords(m[0])}return ''}
function parseSections(text){const source = normalize(text);if(!source) return [];const headingRegex = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(\d{1,2})\s*[｜|]\s*([^\n*]+?)(?:\*\*)?\s*$/gm;const matches = Array.from(source.matchAll(headingRegex));if(!matches.length) return [{ id:'00', title:'完整土地評估報告', body:source }];return matches.map((m,i)=>({id:String(m[1]).padStart(2,'0'),title:stripLabelWords(m[2]),body:source.slice(m.index + m[0].length, i+1<matches.length?matches[i+1].index:source.length).trim()}))}
function isHiddenOwnerSection(section){const title=compact(section?.title || '');return title.includes('風險') || title.includes('資料來源') || title.includes('複核') || section?.id === '13'}
function orderSections(parts){const visible = parts.filter(p=>p.id !== '01' && !isHiddenOwnerSection(p));const ordered = DISPLAY_ORDER.map(id=>visible.find(p=>p.id===id)).filter(Boolean).map(p=>(p.id==='14'||p.title.includes('結論'))?{...p,title:'結論'}:p);return ordered.length ? ordered : visible.map(p=>(p.id==='14'||p.title.includes('結論'))?{...p,title:'結論'}:p)}
function getSummary(text, form){return canonicalSummary(text,form)}
function fullLandTitle(landNumber){const value=compact(landNumber);if(!value)return '標的地號未填寫';return /[0-9０-９]$/.test(value)?`${value}地號`:value}
function buildPrompt(form, reportId){return `本次只需選取「${LAND_MCP_APP_NAME}」。請完成正式土地評估、核實並回傳；不需另選助手或自訂 GPT，不用 OpenAI API 金鑰。\nclient：${form.client || ''}\nresearch_date：${form.researchDate || today}\nland_number：${form.landNumber || ''}\nreport_id：${reportId}\n${form.returnToken?`本案回傳憑證 return_token：${form.returnToken}\nsubmitReport必須帶入此return_token。僅供本案8小時內一次送件；不得放進report_text、summary、Excel或公開文字。若工具不接受return_token，停止送件並更新土地評估MCP。\n`:""}先確認實際有 getResearchInstructions、lookupLandParcels、verifyResearch、submitReport；以 {} 呼叫後，必須取得 version 1.18.1 或更新版且 knowledge_included=true。工具缺失或讀取失敗即停止，明確說明；不得推測成功。\n${form.parcelLookup?.input===form.landNumber.trim() ? `官方地號識別碼（僅代碼核對，宗地存在及幾何尚未核實）：${form.parcelLookup.parcels.map(p=>p.section+p.land_number+"地號="+p.parcel_code).join("、")}\n本案官方地籍圖：${form.parcelLookup.official_map_url}\n本案官方航照圖：${form.parcelLookup.official_imagery_url}\n須實際讀取本案宗地才能採用位置與區域圖；若圖臺空白或受阻，保留待複核。` : ""}\n\n核心原則：\n依1.15.0補查區域供給買氣、價格與替代區競爭、發展前景及環境；優劣勢用業主讀得懂的自然語言解釋購屋與銷售影響，依據幾項就寫幾項，不硬湊三項；結論明列建議推進、有條件推進或暫緩及成立條件，沒有成本不宣稱一定獲利。\n依1.14.1七類機能交通建設盤點後判斷，保留七類核實紀錄；依1.13.0：附近預售優先，再查5／10／15年成屋。逐案查近半年與一年趨勢，主表採指定期間；年底用當年度、年初用近一年；缺頁不是零成交。住宅列扣車期間均價；同型車位按總價合計除以位數，成交筆數與兩項均價樣本分開列。08逐案保留固定欄位，不得改為彙總文字表；09不得用壓力測試假設充當採價。08寫實價，09依可比案與本案環境市況、成熟度、坪數總價提出初估數字及理由，不無據套價。優劣勢查嫌惡設施、棟距採光、臨路高架噪音及區域發展，以事實→購屋影響→價格銷售判斷撰寫；不把資料缺口當劣勢。\n依工具最新版規則完成調研與送件。文字按照使用者最終版的代銷顧問寫法：寫清楚基地條件、產品、客群與銷售判斷，避免程式或查證語氣。交通、生活、公共建設查591與樂居並核對官方來源，寫完整自然段落及具名設施現況；不抄廣告，不套用鄰案距離、車程、學區。公共建設逐類查交通、政府服務、教育照顧、公園運動、活動中心社福，盡力補足至少三處相關設施。每個個案必查591未篩房型的實價明細、樂居與官方或實價AI補查，不得只讀買屋頁；區域銷況須引用個案參考的案名、產品、期間筆數與均價。核心資料仍待複核只能保存初評草稿，不能宣稱正式評估完成。知識庫及案例只作方法，不能當成本案事實。依最新版工具逐欄保留原始來源與期間，地籍、法規、學區及成交均須匹配本案；實際讀宗地圖，圖片未取得就留白，禁止移植舊案。摘要、正文、簡表與PDF一致。\nreport_text 為完整01｜案件摘要至12｜結論純文字，依工具格式套版。不要輸出風險分級、額外來源章、JSON、Markdown或工具紀錄；競案資訊來源欄保留發布者與日期。產品只寫兩房、三房；價格分住宅、店面、坡道平面車位。\n核實紀錄與成交明細依工具1.7.0規則先交verifyResearch驗算，再隨submitReport的research_evidence送回；不加入Hermes。未取得核實紀錄只能存初評草稿。完成自檢後呼叫 submitReport 六欄及research_evidence：report_id、client、land_number、research_date、summary、report_text。第01章身分及 summary.land_number 必須與本案一致。summary JSON為八個非空字串：summary.location、summary.land_number、summary.zoning、summary.area、summary.road、summary.price、summary.product、summary.conclusion。\n只有 success、saved、verified 均為 true 才說已送回系統；report_quality.status=preliminary須說初評草稿，未正式完成。DB一致不代表來源核實。驗收錯誤最多補正兩次，總送件次數不得超過三次；仍失敗則說明原因並提供真實六欄手動送件JSON，不得假稱成功。`}
function buildShortPrompt(form, reportId){return buildPrompt(form,reportId)}
function readApprovedResearch(){if(typeof window==='undefined')return null;try{const value=JSON.parse(sessionStorage.getItem(HANDOFF_SESSION_KEY)||'null');if(!value||typeof value.handoff!=='string'||!value.handoff.trim()||!/^[-a-zA-Z0-9_]+$/.test(String(value.packageId||''))||!/^[a-f0-9]{64}$/.test(String(value.handoffSha256||'')))return null;return value}catch{return null}}
function normalizeCaseIdentity(value){return String(value||'').toLocaleLowerCase('zh-TW').replace(/[\s，,、；;：:\-－_（）()\[\]{}]/g,'')}
function approvedResearchState(form){const approvedResearch=readApprovedResearch();if(!approvedResearch)return {state:'none'};const researchCase=approvedResearch.case;if(!researchCase||typeof researchCase!=='object')return {state:'blocked',reason:'交接包缺少案件身分，請回到內部調研驗收台重新驗收。'};const matches=normalizeCaseIdentity(form.client)===normalizeCaseIdentity(researchCase.client)&&String(form.researchDate||'')===String(researchCase.researchDate||'')&&normalizeCaseIdentity(form.landNumber)===normalizeCaseIdentity(researchCase.inputLandNumbers);return matches?{state:'ready',approvedResearch}:{state:'blocked',reason:'業主、調研日期或目標地號與已驗收研究交接包不一致。請更正案件資料或回到內部調研驗收台重新驗收。'}}
const baseResearchPrompt=buildPrompt;
buildPrompt=function(form,reportId){return baseResearchPrompt(form,reportId)+'\n\n'+RESEARCH_RECOVERY_POLICY+'\n'+(()=>{try{return intakePrompt(intakeFor(form))}catch{return '\n指定競案網址格式有誤，請先修正。\n'}})()+(form.reportText?'本案既有初評（接續補查，保留已取得成果；不是已核實來源，不得照抄為正式事實）：\n'+form.reportText+'\n':'')+(form.researchEvidence?'本案已保存的人工查閱紀錄（僅為待核實輸入，不代表伺服器核實；需實際對照原始附件）：'+JSON.stringify(form.researchEvidence):'');};
const buildBasePrompt = buildPrompt;
const buildBaseShortPrompt = buildShortPrompt;
buildPrompt = function(form,reportId){const approvedResearch=readApprovedResearch();if(!approvedResearch)return buildBasePrompt(form,reportId);const evidence=`\n\n已驗收研究交接包（內部輸入，禁止原樣輸出至 report_text）：\npackage_id：${approvedResearch.packageId}\nhandoff_sha256：${approvedResearch.handoffSha256}\n${approvedResearch.handoff}\n\n交接包使用規則：\n1. 只可依交接包中具證據、可採用的欄位撰寫；needs_manual_review、衝突、待複核或空值不得改寫成既定事實。\n2. 若交接包與本提示詞的案件資料矛盾，停止自動判定並標示待人工複核；不得自行選邊。\n3. 不得把 package_id、hash、來源網址、JSON、驗收流程或內部風險清單放進業主版 report_text。`;return buildBasePrompt(form,reportId).replace('\n\n核心原則：',`${evidence}\n\n核心原則：`)};
buildShortPrompt = function(form,reportId){return readApprovedResearch()?`請等待使用者貼上含已驗收研究交接包的完整提示詞。在完整提示詞貼上前，不得產出正式報告、不得呼叫 submitReport、不得以短提示詞推論任何土地資料。`:buildBaseShortPrompt(form,reportId)};
const buildPromptWithResearch = buildPrompt;
const buildShortPromptWithResearch = buildShortPrompt;
buildPrompt = function(form,reportId){const handoffState=approvedResearchState(form);if(handoffState.state==='blocked')return `案件安全閘已阻擋本次操作：${handoffState.reason}\n\n不得產出正式報告、不得呼叫 submitReport、不得根據既有交接包或短提示詞推論任何土地資料。`;return buildPromptWithResearch(form,reportId)+'\n\n'+OWNER_DATA_POLICY+(intakeFor(form).comparablesOnly?'\n【本次委託範圍】只更新個案參考，優先核對指定案期、屋齡、期間、總筆數、房價與車位均價。保留既有章節及原估價，不重新核定本案價格。資料不足時照原格式回傳初評供局部更新。':'')};
buildShortPrompt = function(form,reportId){const handoffState=approvedResearchState(form);if(handoffState.state==='blocked')return `案件安全閘已阻擋本次操作：${handoffState.reason}\n不得產出正式報告、不得呼叫 submitReport。`;return buildShortPromptWithResearch(form,reportId)};
function gptLink(fullPrompt){return `${GPT_URL}?prompt=${encodeURIComponent(fullPrompt)}`}
function parseReturnedPayload(raw,form,reportId){const source=String(raw||'').trim();if(!source)return null;let parsed=null;const candidate=source.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim()||source;const start=candidate.indexOf('{');const end=candidate.lastIndexOf('}');if(start>=0&&end>start){try{parsed=JSON.parse(candidate.slice(start,end+1))}catch{}}const body=parsed&&typeof parsed==='object'?(parsed.data||parsed.arguments||parsed.input||parsed.payload||parsed):{};const reportText=String(body.report_text||body.reportText||body.report||body.text||(!parsed&&source)||'').trim();if(!reportText)return null;const inferred=getSummary(reportText,form);const summary=body.summary&&typeof body.summary==='object'?body.summary:(!parsed&&source===String(form.reportText||'').trim()&&form.summary?form.summary:{location:inferred.location,land_number:inferred.land,zoning:inferred.zone,area:inferred.area,road:inferred.road,price:inferred.price,product:inferred.product,conclusion:inferred.conclusion});return {report_id:String(body.report_id||body.reportId||reportId).trim(),client:String(body.client||body.client_name||body.clientName||form.client).trim(),land_number:String(body.land_number||body.landNumber||form.landNumber).trim(),research_date:String(body.research_date||body.researchDate||form.researchDate||today).trim(),summary,report_text:reportText,...((body.research_evidence||(!parsed?form.researchEvidence:null)||summary._research_evidence)?{research_evidence:body.research_evidence||(!parsed?form.researchEvidence:null)||summary._research_evidence}:{})}}
function splitKV(line){const clean=stripLabelWords(line);const idx=clean.indexOf('：');if(idx<1)return null;return [clean.slice(0,idx).trim(), clean.slice(idx+1).trim()]}
function priorityOfKey(key){if(/建議價格|成交價格|二樓以上住宅|店面|車位|案名|結論|建議產品|土地分區|基地面積/.test(key)) return 'high'; if(/案子規劃|屋齡|成交筆數|臨路|目標客群|總價|代銷處理方式|優勢|抗性/.test(key)) return 'mid'; return 'low'}
function Metric({label,value}){return <div className={`metric-card priority-${priorityOfKey(label)}`}><small>{label}</small><strong>{value}</strong></div>}
function Heading({index,title,subtitle}){return <div className="section-heading briefing-heading"><span>{index}</span><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>}
function LineBlock({children}){return <p className="brief-body-text">{children}</p>}
function SubTitle({children}){return <h3 className="brief-subtitle">{children}</h3>}
function TableBlock({rows}){return <div className="brief-table-wrap"><table className="brief-table"><tbody>{rows.map((row,i)=><tr key={i}>{row.split(/[｜|]/).filter(Boolean).map((cell,j)=><td key={j} className={i===0?'table-head-cell':''}>{stripLabelWords(cell)}</td>)}</tr>)}</tbody></table></div>}
function KeyValueBlock({label,value}){return <div className={`brief-kv priority-${priorityOfKey(label)}`}><div className="brief-kv-label">{label}</div><div className="brief-kv-value">{value}</div></div>}
function splitCardsByKeywords(text, keywords){const lines=normalize(text).split('\n').map(stripLabelWords).filter(Boolean);const cards=[];let current=[];lines.forEach(line=>{const shouldStart=keywords.some(k=>k==='競案'?/^競案[一二三四五六七八九十0-9]+\s*[｜|]/.test(line):k==='案名'?/^案名[：:]/.test(line):line.startsWith(k));if(shouldStart && current.length){cards.push(current);current=[line]}else{current.push(line)}});if(current.length)cards.push(current);return cards.filter(card=>card.length)}
function DataCard({lines,index,type}){const titleLine=type==='case'&&/^競案/.test(lines[0]||'')?lines[0].replace(/^競案[^｜|]*[｜|]/,''):lines.find(l=>/案名|二樓以上住宅|店面|車位|坡道平面|優勢|抗性/.test(l)) || lines[0] || `資料 ${index+1}`;const kv=splitKV(titleLine);const title=kv ? kv[1] || kv[0] : titleLine;return <div className={`brief-data-card ${type||''}`}><div className="brief-card-eyebrow">{type==='case' ? `競案 ${index+1}` : type==='price' ? '價格重點' : type==='swot' ? '銷售判斷' : '重點資料'}</div><h4>{title}</h4><div className="brief-card-content">{lines.map((line,i)=>{const pair=splitKV(line);if(pair)return <KeyValueBlock key={i} label={pair[0]} value={pair[1]} />;return <LineBlock key={i}>{line}</LineBlock>})}</div></div>}
function RichText({text,sectionId}){const lines=normalize(text).split('\n').map(stripLabelWords).filter(Boolean);if(sectionId==='08'){const cards=splitCardsByKeywords(text,['競案資料卡','競案','案名','市場行情總結']);return <div className="brief-card-grid case-grid">{cards.map((card,i)=>card[0].startsWith('市場行情總結')?<div className="market-summary-card" key={i}><KeyValueBlock label="市場行情總結" value={card.join(' ').replace(/^市場行情總結[：:]?/,'')}/></div>:<DataCard key={i} lines={card} index={i} type="case" />)}</div>}
 if(sectionId==='09'){const model=priceCards(text);return <><div className="brief-card-grid price-grid">{model.cards.map((card,i)=><DataCard key={i} lines={card.lines} index={i} type="price" />)}</div>{model.summary&&<KeyValueBlock label="價格判斷摘要" value={model.summary}/>}</>}
 if(sectionId==='11'){return <div className="brief-card-grid swot-brief-grid">{splitCardsByKeywords(text,['銷售優勢','銷售抗性','優勢一','優勢二','優勢三','抗性一','抗性二','抗性三']).map((card,i)=><DataCard key={i} lines={card} index={i} type="swot" />)}</div>}
 const nodes=[];let table=[];function flushTable(){if(table.length){nodes.push(<TableBlock key={`t-${nodes.length}`} rows={table}/>);table=[]}}
 lines.forEach((line,idx)=>{if(/[｜|]/.test(line) && line.split(/[｜|]/).length>=3){table.push(line);return}flushTable();const pair=splitKV(line);if(pair && pair[0].length<=16){nodes.push(<KeyValueBlock key={idx} label={pair[0]} value={pair[1]} />)}else if(/^([一二三四五六七八九十]+、|\d+[、.])/.test(line)){nodes.push(<SubTitle key={idx}>{line}</SubTitle>)}else{nodes.push(<LineBlock key={idx}>{line}</LineBlock>)}});flushTable();return <div className="brief-rich-text">{nodes.length?nodes:<LineBlock>依公開資料初判／待複核</LineBlock>}</div>}
function Report({text,form}){const quality=assessReportQuality({report_text:text,summary:form.summary,research_evidence:form.researchEvidence||form.summary?._research_evidence,research_date:form.researchDate,land_number:form.landNumber},{sourceChecks:form.summary?._source_checks||[]});const output=reportForOutput({report_text:text,summary:form.summary,land_number:form.landNumber,research_date:form.researchDate,research_evidence:form.researchEvidence||form.summary?._research_evidence});text=output.report_text;form={...form,summary:output.summary};const parts=orderSections(parseSections(text));const s=getSummary(text,form);return <article className="card-report readable-report briefing-report"><div className="report-brand-row"><div className="report-brand-lockup"><div className="report-brand-mark company-logo-card"><img src="/company-logo.jpg" alt="丸獸品牌 Logo" className="company-logo" /></div><div><div className="report-brand-title">丸獸品牌整合行銷</div><div className="report-brand-subtitle">土地評估系統</div></div></div><div className="report-brand-side"><span>土地開發初評</span><span>OWNER REPORT</span></div></div><div className="report-case-header"><Heading index="" title={`${compact(form.client) || extractLine(text,['配合業主']) || '建設公司'}－${fullLandTitle(form.landNumber || s.land)} 土地評估`} subtitle="案件簡報"/></div><section className="report-section cover-section briefing-summary">{quality.status!=='ready_for_review'&&<p className="muted">{quality.label}。{quality.missing_core_fields.join('、')}尚待確認。</p>}<Heading index="01" title="案件摘要"/><div className="summary-grid briefing-summary-grid"><Metric label="標的位置" value={s.location}/><Metric label="標的地號" value={s.land}/><Metric label="土地分區" value={s.zone}/><Metric label="基地面積" value={s.area}/><Metric label="臨路條件" value={s.road}/><Metric label="建議價格" value={s.price}/><Metric label="建議產品" value={s.product}/><Metric label="結論" value={s.conclusion}/></div></section><section className="report-section briefing-main">{parts.map(p=><section className={`info-card accent briefing-section section-${p.id}`} key={`${p.id}-${p.title}`}><Heading index={p.id} title={p.title}/><RichText text={p.body} sectionId={p.id}/></section>)}</section></article>}

export default function Page(){
 const [homeHeader,setHomeHeader]=useState(null);
 useEffect(()=>{setHomeHeader(document.querySelector('.shared-header .account-bar'));},[]);
 const [exportFiles,setExportFiles]=useState({});const exportUrls=useRef({});
 useEffect(()=>()=>{Object.values(exportUrls.current).forEach(URL.revokeObjectURL)},[]);
 function offerDownload(blob,kind,name){const previous=exportUrls.current[kind];if(previous)setTimeout(()=>URL.revokeObjectURL(previous),60000);const url=URL.createObjectURL(blob);exportUrls.current[kind]=url;setExportFiles(old=>({...old,[kind]:{url,name}}));const link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();}
 const [storageState,setStorageState]=useState('正在確認報告儲存服務…');const [form,setForm]=useState(emptyForm);const [reportId,setReportId]=useState(createReportId);const [waiting,setWaiting]=useState(false);const [copied,setCopied]=useState(false);const [viewMode,setViewMode]=useState('card');const [syncMessage,setSyncMessage]=useState('尚未開始等待 GPT 回傳。');const [lastLink,setLastLink]=useState('');const [loaded,setLoaded]=useState(false);const [restoringCase,setRestoringCase]=useState(true);const hasReport=form.reportText.trim().length>0;const canOpen=form.client.trim() && form.landNumber.trim();const prompt=useMemo(()=>buildPrompt(form,reportId),[form,reportId]);const [busy,setBusy]=useState('');const [manualOpen,setManualOpen]=useState(false);const setField=(key,value)=>{setWaiting(false);if(key==='reportText'&&/^(?:\s*\{|\s*```)/.test(value)){const payload=parseReturnedPayload(value,form,reportId);if(payload&&payload.report_text!==value.trim()&&/^\s*01[｜|]/.test(payload.report_text)){setReportId(payload.report_id);setWaiting(false);setForm(old=>({...old,client:payload.client,landNumber:payload.land_number,researchDate:payload.research_date,reportText:payload.report_text,researchEvidence:payload.research_evidence||null,parcelLookup:null,returnToken:null,summary:{...payload.summary,...(payload.research_evidence?{_research_evidence:payload.research_evidence}:{})}}));setSyncMessage('已辨識回傳資料並帶入案件；尚未儲存。');return}}setForm(old=>({...old,[key]:value,...(['client','landNumber','researchDate','reportText'].includes(key)?{summary:null}:{}),...(['client','landNumber','researchDate'].includes(key)?{returnToken:null}:{}),...(key==='landNumber'?{parcelLookup:null,researchEvidence:null}: {})}));};
 useEffect(()=>{setExportFiles({});},[reportId,form.reportText,form.client,form.landNumber,form.researchDate,form.researchEvidence]);
 useEffect(()=>{
  const params=new URLSearchParams(location.search);
  if(params.get('handoff')==='approved'&&!params.get('case')){
   const handoff=readApprovedResearch();
   const researchCase=handoff?.case;
   if(researchCase&&typeof researchCase.client==='string'&&typeof researchCase.inputLandNumbers==='string'&&typeof researchCase.researchDate==='string'){
    try{
     const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}');
     if(saved.form&&approvedResearchState(saved.form).state==='ready'){
      setForm({...emptyForm,...saved.form});
      if(saved.reportId)setReportId(saved.reportId);
      setWaiting(!!saved.waiting);
      setLastLink(saved.lastLink||'');
     }else setForm({...emptyForm,client:researchCase.client,landNumber:researchCase.inputLandNumbers,researchDate:researchCase.researchDate});
    }catch{setForm({...emptyForm,client:researchCase.client,landNumber:researchCase.inputLandNumbers,researchDate:researchCase.researchDate});}
   }
  }else{
   try{sessionStorage.removeItem(HANDOFF_SESSION_KEY)}catch{}
  }
  setLoaded(true);
 },[]);
 useEffect(()=>{fetch('/api/readiness',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.json()).then(d=>setStorageState(d.message)).catch(()=>setStorageState('報告儲存服務暫時無法確認；草稿仍保留在此瀏覽器。'))},[]);
 useEffect(()=>{if(!loaded||restoringCase||!form.landNumber.trim())return;localStorage.setItem(STORAGE_KEY,JSON.stringify({form,reportId,waiting,lastLink,syncMessage}))},[loaded,restoringCase,form,reportId,waiting,lastLink,syncMessage]);
 useEffect(()=>{if(!loaded||restoringCase||!form.landNumber.trim())return;try{saveCheckpoint(localStorage,checkpointPayload(form,reportId));}catch{}},[loaded,restoringCase,form,reportId]);
 async function checkReturnedReport(silent=false,overrideId){const targetId=String(overrideId||reportId||'').trim();if(!targetId)return;if(overrideId)setReportId(targetId);if(!silent)setSyncMessage(`正在查詢報告回傳結果`);try{const res=await fetch(`/api/reports/${encodeURIComponent(targetId)}?t=${Date.now()}`,{cache:'no-store',signal:AbortSignal.timeout(12000)});const data=await res.json().catch(()=>({}));if(res.status===404){const metaResponse=await fetch('/api/cases?id='+encodeURIComponent(targetId),{cache:'no-store'});if(metaResponse.ok){const meta=await metaResponse.json();if(meta.case){if(silent&&targetId===reportId&&form.landNumber.trim()===meta.case.land_number.trim())return;setReportId(targetId);setForm(old=>({...emptyForm,client:meta.case.client,landNumber:meta.case.land_number,researchDate:meta.case.research_date,researchIntake:targetId===reportId?old.researchIntake:undefined}));setWaiting(meta.case.status==='researching');setSyncMessage('已載入案件資料，目前尚無回傳報告。');return;}}if(!silent)setSyncMessage(`尚未找到回傳結果。若 GPT 剛送出，請等 5 秒再試。`);return}if(!res.ok){setWaiting(false);setSyncMessage(`查詢失敗：${data.error||res.status}`);return}if(silent&&waiting&&data?.report?.report_text===form.reportText&&JSON.stringify(data.report.summary||null)===JSON.stringify(form.summary||null))return;if(data?.report?.report_text){setReportId(targetId);setForm(old=>({...old,client:data.report.client||old.client,landNumber:data.report.land_number||old.landNumber,researchDate:data.report.research_date||old.researchDate,summary:data.report.summary||null,researchEvidence:data.report.summary?._research_evidence||null,reportText:data.report.report_text}));setWaiting(false);setViewMode('card');setSyncMessage(data.report_quality?.status==='preliminary'?`已載入初評草稿；${data.report_quality.missing_core_fields.join('、')}尚待確認。`:`已成功載入回傳報告`)}}catch(error){setWaiting(false);setSyncMessage(`檢查回傳時發生錯誤：${error.message||'未知錯誤'}`)}}
 useEffect(()=>{if(!loaded)return;const id=new URLSearchParams(location.search).get('case');const params=new URLSearchParams(location.search);if(!id){setRestoringCase(false);return;}try{const saved=loadCheckpoint(localStorage,id,params.get('land'));if(saved){const p=saved.payload;setReportId(id);setForm({...emptyForm,client:p.client,landNumber:p.land_number,researchDate:p.research_date,reportText:p.report_text,summary:p.summary,parcelLookup:p.parcel_lookup,researchEvidence:p.research_evidence,researchIntake:p.research_intake});setWaiting(false);setSyncMessage('已恢復本案檢查點與補查紀錄；可接續調研或檢查回傳。');setRestoringCase(false);return;}}catch{}checkReturnedReport(false,id).finally(()=>setRestoringCase(false))},[loaded]);
 useEffect(()=>{if(!waiting)return;const timer=setInterval(()=>checkReturnedReport(true),5000);return()=>clearInterval(timer)},[waiting,hasReport,reportId]);
 useEffect(()=>{const onFocus=()=>{if(waiting)checkReturnedReport(true)};window.addEventListener('focus',onFocus);return()=>window.removeEventListener('focus',onFocus)},[waiting,hasReport,reportId]);
 async function authorizeCase(input){const r=await fetch('/api/auth/session',{cache:'no-store'});const session=await r.json();if(!r.ok)throw Error(session.error||'登入確認失敗');if(!session.enabled)return input;const issued=await fetch('/api/cases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report_id:reportId,client:input.client,land_number:input.landNumber,research_date:input.researchDate})});const d=await issued.json();if(!issued.ok)throw Error(d.error||'無法授權案件');const next={...input,returnToken:d.return_token};setForm(next);return next;}
 async function copyPrompt(){try{intakeUrls(intakeFor(form).urls)}catch(e){setSyncMessage(e.message);return}const state=approvedResearchState(form);if(state.state==='blocked'){setSyncMessage(state.reason);return false}try{const input=await authorizeCase(form);await navigator.clipboard.writeText(buildPrompt(input,reportId));setCopied(true);setTimeout(()=>setCopied(false),2200);return true}catch(error){setSyncMessage('指令準備或複製失敗：'+(error.message||'請從下方完整送件指令手動複製。'));return false}}
 async function openGpt(){if(busy)return;try{intakeUrls(intakeFor(form).urls)}catch(e){setSyncMessage(e.message);return}if(!canOpen){alert('請先填寫配合業主與目標地號。');return}const state=approvedResearchState(form);if(state.state==='blocked'){setSyncMessage(state.reason);return}setBusy('research');let pendingWindow=null;try{const newWindow=window.open('about:blank','_blank');pendingWindow=newWindow;if(newWindow)newWindow.opener=null;const readiness=await fetch('/api/readiness',{cache:'no-store',signal:AbortSignal.timeout(10000)});const storage=await readiness.json();if(storage.ready===false){pendingWindow?.close();setStorageState(storage.message);setSyncMessage(storage.message);return}let resolvedForm=form;setSyncMessage('正在核對官方地號識別碼，準備本案調研指令。');try{const response=await fetch('/api/land-parcels',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({land_number:form.landNumber}),signal:AbortSignal.timeout(35000)});const lookup=await response.json();if(!response.ok){if(response.status===422){if(newWindow)newWindow.close();setSyncMessage(lookup.message);return}}else{resolvedForm={...form,parcelLookup:lookup};setForm(old=>old.landNumber.trim()===lookup.input?{...old,parcelLookup:lookup}:old)}}catch{}resolvedForm=await authorizeCase(resolvedForm);const completePrompt=buildPrompt(resolvedForm,reportId);const link=gptLink(completePrompt);if(newWindow)newWindow.location.href=link;setLastLink(link);setWaiting(true);let didCopy=false;try{await navigator.clipboard.writeText(completePrompt);didCopy=true}catch{}setSyncMessage(`${newWindow?'已開啟 ChatGPT 新對話。':'新視窗遭瀏覽器阻擋，請點下方連結開啟 ChatGPT。'}${didCopy?'完整正式送件指令亦已複製作備援。':'若輸入框沒有帶入內容，可從下方完整送件指令複製。'}請從外掛程式分類選取「${LAND_MCP_APP_NAME}」，確認輸入框已帶入本次完整指令後送出；只有未帶入時才需貼上備援。完成後回到本頁會查詢回傳報告。`)}catch(error){pendingWindow?.close();setSyncMessage(error.message||'無法開始調研');}finally{setBusy('')}}
 async function savePastedReturn(){const payload=parseReturnedPayload(form.reportText,form,reportId);if(!payload){setSyncMessage('無法辨識回傳內容。請貼上外掛程式提供的完整六欄位 JSON，或從 01｜案件摘要 開始的完整報告。');return null}setSyncMessage('正在將貼上的報告儲存並驗證回傳結果。');try{const response=await fetch('/api/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const data=await response.json().catch(()=>({}));if(!response.ok||!data.success||!data.saved||!data.verified){setSyncMessage(`回傳儲存失敗：${data.error||data.detail||response.status}`);return null}setReportId(payload.report_id);setForm(old=>({...old,client:payload.client,landNumber:payload.land_number,researchDate:payload.research_date,summary:{...payload.summary,...(payload.research_evidence?{_research_evidence:payload.research_evidence}:{})},reportText:payload.report_text}));setWaiting(false);setViewMode('card');setSyncMessage(data.report_quality?.status==='preliminary'?`已儲存初評草稿；${data.report_quality.missing_core_fields.join('、')}尚待確認。`:'已成功儲存並核對回傳內容。');return payload}catch(error){setSyncMessage(`回傳儲存時發生錯誤：${error.message||'未知錯誤'}`);return null}}
 function reset(){const nextId=createReportId();setForm(emptyForm);setReportId(nextId);setWaiting(false);setSyncMessage('已建立新的空白評估。');setLastLink('');localStorage.removeItem(STORAGE_KEY);sessionStorage.removeItem(HANDOFF_SESSION_KEY);if(location.search)history.replaceState(history.state,'',location.pathname+location.hash)}
 function prepareExport(){const parsed=parseReturnedPayload(form.reportText,form,reportId);const payload=parsed?reportForOutput(parsed):null;if(!payload){setSyncMessage('請先貼上完整報告。');return null}const missing=validateTemplate(payload.report_text);if(missing.length){setSyncMessage('報告欄位尚未齊全：'+missing.join('、'));return null}const quality=assessReportQuality(parsed,{sourceChecks:form.summary?._source_checks||[]});if(quality.conflicts.length){setSyncMessage('請先處理內容衝突：'+quality.conflicts.join('；'));return null}return parsed}
 async function printPdf(){if(!hasReport||busy)return;const saved=prepareExport();if(!saved)return;setBusy('pdf');try{setSyncMessage('正在產生 PDF。');const response=await fetch(`/api/reports/${encodeURIComponent(saved.report_id)}/pdf`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(saved),signal:AbortSignal.timeout(65000)});const blob=await checkedArtifact(response,'pdf');offerDownload(blob,'pdf',fileName({...form,client:saved.client,landNumber:saved.land_number,researchDate:saved.research_date})+'.pdf');setSyncMessage('PDF 已產生並送交瀏覽器下載；若未取得檔案，請點下方下載連結。')}catch(error){setSyncMessage('PDF輸出失敗：'+error.message)}finally{setBusy('')}}
 async function copyReport(){if(hasReport){await navigator.clipboard.writeText(form.reportText);alert('已複製完整報告。')}}
 async function updateOriginal(file){
  if(!file||!hasReport||busy)return;
  const saved=parseReturnedPayload(form.reportText,form,reportId);
  if(!saved)return setSyncMessage('請先載入本案調研資料。');
  setBusy('local');
  try{
    if(!/\.xlsx$/i.test(file.name)||file.size>25*1024*1024)throw Error('請選擇 25 MB 以內的 .xlsx 原檔。');
    const {updateOwnerWorkbook}=await import('../lib/updateOwnerWorkbook.mjs');
    const blob=await updateOwnerWorkbook(await file.arrayBuffer(),saved);
    offerDownload(blob,'xlsx',file.name.replace(/\.xlsx$/i,'')+'_個案更新_'+saved.research_date+'.xlsx');
    setSyncMessage('已另存個案參考更新版。僅更新競案資料，不變更整案核實狀態。');
  }catch(error){setSyncMessage('原表更新失敗，'+error.message)}finally{setBusy('')}
 }
 async function downloadExcel(){if(!hasReport||busy)return;const saved=prepareExport();if(!saved)return;setBusy('excel');try{setSyncMessage('正在產生 Excel 簡表。');const response=await fetch(`/api/reports/${encodeURIComponent(saved.report_id)}/excel`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(saved),signal:AbortSignal.timeout(65000)});const blob=await checkedArtifact(response,'xlsx');offerDownload(blob,'xlsx',`${fileName({...form,client:saved.client,landNumber:saved.land_number,researchDate:saved.research_date})}_土地評估簡表.xlsx`);setSyncMessage('Excel 已產生並送交瀏覽器下載；若未取得檔案，請點下方下載連結。')}catch(error){setSyncMessage('Excel輸出失敗：'+error.message)}finally{setBusy('')}}
 const quality=hasReport?assessReportQuality({report_text:form.reportText,summary:form.summary,research_evidence:form.researchEvidence||form.summary?._research_evidence,land_number:form.landNumber,research_date:form.researchDate},{sourceChecks:form.summary?._source_checks||[]}):null;
 const [mapStartedFor,setMapStartedFor]=useState(null);
 const mapKey=JSON.stringify([reportId,form.landNumber,intakeFor(form)]);
 const mapPrepared=mapStartedFor===mapKey;
 const started=Boolean(waiting||lastLink||hasReport||mapPrepared);
 const steps=[
  ['填基地','case-intake',canOpen?'基本資料已填':'填業主與地號',canOpen?2:0],
  ['調研／製圖','case-actions',waiting?'等候調研回傳':mapPrepared?'製圖交接已準備':'兩項可分開做',started?1:0],
  ['報告與下載','case-report',hasReport?'可查看報告':'等候報告',hasReport?2:0]];
 const ownerArea=intakeFor(form).ownerArea||'';
 const changeIntake=value=>setForm(old=>old.landNumber.trim()===form.landNumber.trim()?{...old,researchIntake:{...value,land:old.landNumber.trim()}}:old);
 const imageKey=JSON.stringify([reportId,form.landNumber.trim()]);
 const dateOk=/^\d{4}-\d{2}-\d{2}$/.test(form.researchDate)&&Number.isFinite(Date.parse(form.researchDate))&&new Date(form.researchDate).toISOString().slice(0,10)===form.researchDate;
 const locked=!canOpen||!dateOk||!!busy;
 const unlock=busy?'請等目前的操作完成。':!canOpen?'填完配合業主與標的地號後即可開始調研或製圖。':'請輸入有效的調研日期（年-月-日）。';
 return <main className="app-shell streamlined-app land-workspace">
  <div className="print-fixed-footer"><span>DESIGN BY DAI YI SYUAN</span><strong>丸獸品牌整合行銷</strong></div>
  {homeHeader&&createPortal(<><h1 className="home-title" style={{whiteSpace:'normal'}}>丸獸品牌整合行銷｜<wbr/>土地評估系統</h1><div className="home-header-actions"><p className="workspace-status" role="status">{storageState}</p><button className="btn" onClick={reset} disabled={!!busy}>新增評估</button>{busy&&<small>目前的操作完成後即可新增。</small>}</div></>,homeHeader)}
  <nav aria-label="評估流程" className="workspace-nav workflow-steps no-print">{steps.map(([label,id,detail,state],i)=><a key={id} href={'#'+id} data-state={state} aria-current={i===(hasReport?2:canOpen?1:0)?'step':undefined}><span className="step-number">{String(i+1).padStart(2,'0')}</span><strong>{label}</strong><small>{detail}</small></a>)}</nav>
  <section className="workflow-grid document-flow">
   <section id="case-intake" className="panel input-panel">
    <div className="panel-header compact"><p className="eyebrow small">01 / 案件資料</p><h2>案件基本資料</h2><p className="muted">填業主和完整地號就可以開始。業主有給土地面積再填。</p></div>
    <div className="panel-body simple-form">
     <div className="quick-intake">
      <label className="field"><span>配合業主 <small>必填</small></span><input required disabled={!!busy} value={form.client} onChange={e=>setField('client',e.target.value)} placeholder="例如：弘峻建設"/></label>
      <label className="field"><span>標的地號 <small>必填</small></span><textarea id="target-land-number" required disabled={!!busy} rows={2} value={form.landNumber} onChange={e=>setField('landNumber',e.target.value)} placeholder="例如：新北市蘆洲區光華段1442、1442-1地號"/></label>
      <label className="field"><span>業主提供的土地面積 <small>選填</small></span><input aria-describedby="owner-area-hint" disabled={!!busy} maxLength={80} value={ownerArea} onChange={e=>{const ownerArea=e.target.value;setForm(old=>({...old,researchIntake:{...intakeFor(old),land:old.landNumber.trim(),ownerArea}}));}} placeholder="例如：350 坪 或 1,157 ㎡"/></label>
      <p id="owner-area-hint" className="muted">請填這次全部地號的合計並保留單位。不確定就留空，調研時再核對。</p>
     </div>
     <details className="utility-details"><summary>基地四向現況</summary>
      <SiteFrontage value={intakeFor(form)} disabled={!!busy} onChange={changeIntake}/>
     </details>
     <details className="utility-details"><summary>補錄官方截圖（選填）</summary>
      <OwnerScreenshot key={imageKey} caseKey={imageKey} disabled={!form.landNumber.trim()||!!busy}/>
     </details>
     <label style={{display:'flex',alignItems:'center',gap:8,marginBlock:10}}>
      <input type="checkbox" style={{width:'auto'}} checked={!!intakeFor(form).comparablesOnly} disabled={!!busy}
        onChange={e=>changeIntake({...intakeFor(form),comparablesOnly:e.target.checked})}/>只更新個案參考
     </label>
     {intakeFor(form).comparablesOnly&&<p className="muted">調研回傳後選取原 Excel，核對業主、地號與案名後另存副本。其餘欄位和雙圖保留。</p>}
     <p className="muted">個案參考預設剔除一樓及特殊交易，含一樓的連層戶也會排除。原始筆數與剔除筆數可在成交統計查閱。</p>
     <details className="utility-details"><summary>指定競案網址（選填）</summary>
      <ResearchIntake value={intakeFor(form)} disabled={!!busy} onChange={changeIntake}/>
     </details>
    </div>
   </section>
   <section id="case-actions" className="panel launch-panel">
    <div className="panel-header compact"><p className="eyebrow small">02 / 調研與製圖</p><h2>調研與製圖</h2><p className="muted">兩項工作可分開啟動，共用本案資料。</p></div>
    <div className="panel-body simple-form">
     {locked&&<p className="muted" id="launch-unlock">{unlock}</p>}
     <div className="action-pair">
      <div className="launch-card"><h3>土地調研</h3><p className="muted">開啟 ChatGPT 並帶入調研指令。完成後回到本頁查看報告。</p>
       <button className="btn primary start-research" onClick={openGpt} aria-describedby={locked?"launch-unlock":undefined} disabled={locked}>{hasReport?'接續本案調研':'前往 ChatGPT 開始調研'}</button>
      </div>
      <div className="launch-card"><h3>地圖製作</h3><p className="muted">開啟 ChatGPT 並複製本案製圖指令。切到工作模式貼上；地圖留在製圖對話。</p>
       <MapHandoff onPrepared={()=>setMapStartedFor(mapKey)} disabled={locked} key={mapKey} landNumber={form.landNumber} intake={intakeFor(form)}/>
      </div>
     </div>
     <div className="sync-box" role="status" aria-live="polite"><strong>調研回傳狀態</strong><p>{waiting||lastLink||hasReport||busy==='research'||syncMessage!=='尚未開始等待 GPT 回傳。'?syncMessage:'尚未開始調研。'}</p>{lastLink&&<a className="fallback-link" href={lastLink} target="_blank" rel="noreferrer">重新開啟本案調研</a>}</div>
     <details className="utility-details"><summary>調研備援與進階工具</summary>
      <ParcelLocation landNumber={form.landNumber} onResolved={lookup=>setForm(old=>old.landNumber.trim()===lookup.input?{...old,parcelLookup:lookup}:old)}/>
      <div className="ux-utilities"><button className="btn" onClick={()=>checkReturnedReport(false)} disabled={!!busy}>檢查／載入回傳</button><button className="btn" onClick={copyPrompt} disabled={locked}>{copied?'指令已複製':'複製完整調研指令'}</button><a href={`/research-workbench?case=${encodeURIComponent(reportId)}&land=${encodeURIComponent(form.landNumber)}`}>開啟調研工作台</a></div>
      <details className="utility-details home-prompt"><summary>查看完整調研指令</summary><label className="field"><span className="visually-hidden">完整送件指令</span><textarea rows={8} readOnly value={prompt}/></label></details>
     </details>
    </div>
   </section>
   <section id="case-report" className="panel preview-panel">
    <div className="panel-header preview-header"><div><p className="eyebrow small">03 / 評估成果</p><h2>報告與下載</h2><p className="muted">{hasReport?'閱讀報告，或下載檔案留存。':'調研完成並回傳後，報告會出現在這裡。'}</p></div>

    </div>
    <div className="report-controls no-print">
     {hasReport&&<div className="quality-note" role="status"><strong>{quality.label}</strong><p>{quality.missing_core_fields.length?`尚待確認：${quality.missing_core_fields.join('、')}`:'內容已檢查；來源仍依主代理實際查閱核對。'}</p></div>}
     <div aria-label="已產生的檔案">{Object.entries(exportFiles).map(([kind,file])=><p key={kind}><a href={file.url} download={file.name}>重新下載 {kind==='pdf'?'PDF':'Excel 簡表'}</a><span>（本頁有效；修改報告後請重新產生）</span></p>)}</div>
     {hasReport&&<details key={String(!!intakeFor(form).comparablesOnly)} className="utility-details no-print" open={!!intakeFor(form).comparablesOnly}>
      <summary>只更新原 Excel 的個案參考</summary>
      <p>請選取同案單張簡表。只在本機更新狀態、兩項均價及成交備註，原檔不會上傳。初評資料仍須複核。</p>
      <label className="field"><span>選取原檔並下載更新副本</span>
       <input type="file" accept=".xlsx" disabled={!!busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';updateOriginal(file)}}/>
      </label>
     </details>}
     <div className="toolbar export-toolbar no-print" aria-label="報告輸出"><button aria-describedby={!hasReport||busy?"export-unlock":undefined} className="btn" onClick={printPdf} disabled={!hasReport||!!busy}>輸出 PDF</button><button aria-describedby={!hasReport||busy?"export-unlock":undefined} className="btn primary" onClick={downloadExcel} disabled={!hasReport||!!busy||!!intakeFor(form).comparablesOnly}>{busy==='excel'?'正在產生…':'下載 Excel 簡表'}</button>{(!hasReport||busy)&&<p id="export-unlock" className="muted">{busy?'請等目前的操作完成。':'載入本案評估報告後，即可輸出 PDF 或下載 Excel 簡表。'}</p>}</div>
     {hasReport&&<details className="utility-details"><summary>查看已回傳的基地資料</summary><dl className="document-case-values" aria-label="基地資料">{[['標的位置',['基地位置','標的位置']],['土地分區',['土地分區','使用分區']],['基地面積',['基地面積','土地面積']],['法定建蔽率',['法定建蔽率','建蔽率']],['法定容積率',['法定容積率','容積率']],['臨路條件',['臨路條件']],['學區',['學區','學區資訊']],['里別',['里別']]].map(([label,aliases])=>{const v=fieldBlock(form.reportText,aliases);return <div key={label}><dt>{label}</dt><dd>{v||<span className="pending-data">待核實</span>}</dd></div>})}</dl></details>}
     <details className="utility-details" open={manualOpen} onToggle={e=>setManualOpen(e.currentTarget.open)}><summary>手動貼回或修改報告</summary><div className="paste-area"><label className="field"><span>完整報告或回傳資料</span><textarea rows={8} value={form.reportText} onChange={e=>setField('reportText',e.target.value)} placeholder="貼上從 01｜案件摘要 到 12｜結論的完整報告，或完整回傳 JSON。"/></label><button className="btn" onClick={savePastedReturn} disabled={!hasReport||!!busy}>儲存並載入報告</button>{(!hasReport||busy)&&<p className="muted">{busy?"請等目前的操作完成。":"貼上完整報告或回傳資料後，即可儲存。"}</p>}</div></details>
     {hasReport&&<ReportAdjustments key={reportId} text={form.reportText} onApply={text=>{setForm(old=>({...old,reportText:text,summary:null}));setSyncMessage('調整已套用；請重新核實修改項目後再正式送件。');}}/>}
     {hasReport&&<div className="report-tabs"><button className={viewMode==='card'?'active':''} onClick={()=>setViewMode('card')}>業主閱讀版</button><button className={viewMode==='raw'?'active':''} onClick={()=>setViewMode('raw')}>原文版</button><button onClick={copyReport}>複製全文</button></div>}
    </div>
    {hasReport?(viewMode==='card'?<Report text={form.reportText} form={form}/>:<article className="report-paper raw-paper"><div className="report-brand-row"><div className="report-brand-title">丸獸品牌整合行銷｜原文版</div></div><pre className="text-report">{form.reportText}</pre></article>):<details className="utility-details blank-report-preview"><summary>預覽報告版型</summary><ReportSkeleton/></details>}

   </section>
  </section>
  <footer className="designer-credit"><span>設計</span><strong>DAI YI SYUAN</strong></footer>
 </main>
}

