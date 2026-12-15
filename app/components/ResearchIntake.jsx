'use client';
import {directionNotes,MAX_COMPARABLES} from '../../lib/researchIntake.mjs';

export function SiteFrontage({value={},onChange,disabled}){
 const {sides,...rest}=value;
 const text=!sides&&typeof rest.notes==='string'?rest.notes:directionNotes(value);
 return <fieldset className="site-directions" disabled={disabled}>
  <label className="field"><span>東、西、南、北向一併填寫（選填）</span>
   <textarea rows={3} maxLength={3000} value={text} onChange={e=>onChange({...rest,notes:e.target.value})} placeholder="例如：東側臨復興街，西側鄰空地，南側鄰透天，北側臨巷道。"/>
  </label>
 </fieldset>;
}

export default function ResearchIntake({value={},onChange,disabled}){
 const legacy=typeof value.urls==='string'?value.urls.trim().split(/\s+/).filter(Boolean):[];
 const saved=Array.isArray(value.urls)?value.urls:legacy;
 const urls=Array.from({length:Math.max(4,saved.length)},(_,i)=>saved[i]||'');
 return <fieldset className="competitor-inputs" disabled={disabled}><legend>指定競案網址（選填）</legend>
  <p className="muted">有指定競案再貼上；可留空，不影響調研或製圖。</p>
  {urls.length>MAX_COMPARABLES&&<p role="status">舊草稿超過五格，請移除多出的網址。</p>}
  {urls.map((url,i)=><div className="competitor-row" key={i}>
   <label className="field"><span>競案網址 {i+1}</span><input type="url" maxLength={500} value={url} onChange={e=>onChange({...value,urls:urls.map((item,j)=>j===i?e.target.value:item)})} placeholder="貼上 591 或樂居網址"/></label>
   {i>=4&&<button type="button" className="btn" aria-label={'移除競案網址 '+(i+1)} onClick={()=>onChange({...value,urls:urls.filter((_,j)=>i!==j)})}>移除</button>}
  </div>)}
  <button type="button" className="btn" disabled={urls.length>=MAX_COMPARABLES} onClick={()=>onChange({...value,urls:[...urls,'']})}>＋新增競案網址</button>
  {urls.length>=MAX_COMPARABLES&&<small>目前最多五筆競案。</small>}
 </fieldset>;
}
