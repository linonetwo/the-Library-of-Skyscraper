import {useState} from 'react';
import {createPortal} from 'react-dom';
import SwDollLab from './SwDollLab';
import {useDialog} from './useDialog';
import type {Appearance} from './types';
import './styles/wardrobe-preview.css';
export default function WardrobePreviewDialog({onClose,appearance,onEquip,canEquip=false}:{onClose:()=>void;appearance?:Appearance;onEquip?:(change:Partial<Appearance>)=>Promise<unknown>;canEquip?:boolean}){
 const dialog=useDialog(onClose),[draft,setDraft]=useState<Pick<Appearance,'top'|'mantle'|'hair'>>({top:appearance?.top??'ink',mantle:appearance?.mantle??appearance?.outfit==='scholar',hair:appearance?.hair??'ivory'}),[pending,setPending]=useState(false),[error,setError]=useState('');
 async function confirm(){if(pending||!canEquip||!onEquip)return;setPending(true);const result=await onEquip(draft);if(result)onClose();else{setPending(false);setError('装备未生效，请检查赛局状态后重试。');}}
 return createPortal(<div className="wardrobe-preview-backdrop" onClick={e=>{if(e.target===e.currentTarget&&!pending)onClose();}}><section ref={dialog} className="wardrobe-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="wardrobe-preview-title" tabIndex={-1}><header className="wardrobe-preview-heading"><div><h2 id="wardrobe-preview-title">试穿衣装</h2><p>{appearance?'确认后装备到当前角色；取消保留原装束。':'仅为试穿预览，不会更改角色装备。'}</p></div><button disabled={pending} onClick={onClose} aria-label="关闭试穿衣装">返回角色面板 ×</button></header><SwDollLab embedded initialAppearance={appearance} onDraftChange={setDraft}/>{onEquip&&<button disabled={!canEquip||pending} onClick={confirm}>{pending?'正在装备…':'装备到角色'}</button>}{error&&<p role="alert">{error}</p>}</section></div>,document.body);
}
