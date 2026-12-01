import {useEffect,useState} from 'react';
import {serverUrl} from '../serverConnection';
/** The ordinary lobby exposes this developer study only when its authority enables it. */
export default function TowerStudyLink(){
 const [enabled,setEnabled]=useState(false);
 useEffect(()=>{const controller=new AbortController();fetch(serverUrl('/api/studies/tower/well-m0'),{signal:controller.signal}).then(async r=>{if(!r.ok)return;const dto=await r.json();if(!controller.signal.aborted)setEnabled(dto.kind==='towerStudy'&&dto.viewScope==='public-fixture');}).catch(()=>{});return()=>controller.abort();},[]);
 return enabled?<a href="/tower-study">天井剖视试验</a>:null;
}
