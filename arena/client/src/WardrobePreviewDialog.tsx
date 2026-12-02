import {createPortal} from 'react-dom';
import SwDollLab from './SwDollLab';
import {useDialog} from './useDialog';
import './styles/wardrobe-preview.css';
export default function WardrobePreviewDialog({onClose}:{onClose:()=>void}){
 const dialog=useDialog(onClose);
 return createPortal(<div className="wardrobe-preview-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={dialog} className="wardrobe-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="wardrobe-preview-title" tabIndex={-1}><header className="wardrobe-preview-heading"><div><h2 id="wardrobe-preview-title">试穿衣装</h2><p>仅为试穿预览，不会更改角色装备。</p></div><button onClick={onClose} aria-label="关闭试穿衣装">返回角色面板 ×</button></header><SwDollLab embedded/></section></div>,document.body);
}
