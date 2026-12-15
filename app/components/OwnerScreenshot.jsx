'use client';
import {useEffect,useState} from 'react';

const IMAGE_LIMIT=15*1024*1024;
const accepted=new Set(['image/png','image/jpeg','image/webp']);
function withImageStore(mode,work){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('land-evaluation-owner-images',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('images');
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('本機圖片儲存暫時無法使用。'));
  req.onsuccess=()=>{
   const db=req.result;
   const tx=db.transaction('images',mode);
   const operation=work(tx.objectStore('images'));
   tx.oncomplete=()=>{db.close();resolve(operation.result);};
   tx.onabort=tx.onerror=()=>{db.close();reject(tx.error);};
  };
 });
}
export default function OwnerScreenshot({caseKey,disabled}){
 const [file,setFile]=useState(null),[url,setUrl]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  withImageStore('readonly',store=>store.get(caseKey)).then(f=>{if(active)setFile(f||null);}).catch(()=>{if(active)setMessage('無法讀取這個瀏覽器的圖片。');});
  return()=>{active=false;};
 },[caseKey]);
 useEffect(()=>{
  if(!file){setUrl('');return;}
  const objectUrl=URL.createObjectURL(file);setUrl(objectUrl);
  return()=>URL.revokeObjectURL(objectUrl);
 },[file]);
 async function choose(next){
  if(!next)return;
  if(!accepted.has(next.type)||next.size>IMAGE_LIMIT||next.size===0){setMessage('請選擇 15 MB 以內的 PNG、JPG 或 WebP 圖片。');return;}
  setBusy(true);setMessage('');
  try{
   const decoded=await createImageBitmap(next);decoded.close();
   await withImageStore('readwrite',store=>store.put(next,caseKey));setFile(next);
  }catch{setMessage('無法儲存圖片，請確認檔案可開啟，或改用此瀏覽器可儲存的視窗。');}
  finally{setBusy(false);}
 }
 async function remove(){
  setBusy(true);setMessage('');
  try{await withImageStore('readwrite',store=>store.delete(caseKey));setFile(null);}catch{setMessage('未能移除這張圖片。');}
  finally{setBusy(false);}
 }
 return <div className="owner-screenshot">
  <label className="field"><span>業主提供的官方截圖（選填）</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled||busy} onChange={e=>{const next=e.target.files?.[0];e.target.value='';void choose(next);}}/></label>
  <p className="muted">{disabled?'先填標的地號，即可加入圖片。':'圖片只留在這個瀏覽器，不會送到伺服器。調研時，請在 ChatGPT 對話附上原圖。'}</p>
  {file&&url&&<div className="owner-image-selected"><img src={url} alt="已選官方截圖預覽"/><a href={url} download={file.name}>{file.name}（下載）</a><button className="btn" type="button" disabled={busy||disabled} onClick={remove}>移除</button></div>}
  {message&&<p role="status">{message}</p>}
 </div>;
}
