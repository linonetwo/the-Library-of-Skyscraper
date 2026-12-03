import {useEffect,useRef} from 'react';
import {prepareEmbeddedWardrobe} from './embeddedWardrobeCanvas';
import {r2Directions,supportsR2Coats} from './r2Directions';
import type {Appearance} from './types';
export default function EquippedWardrobePortrait({appearance}:{appearance:Appearance}){
 const canvas=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{let active=true;const direction=r2Directions.find(supportsR2Coats);if(direction)void prepareEmbeddedWardrobe(canvas.current!,direction,appearance.hair==='midnight'?'bun':'bob',appearance.mantle??appearance.outfit==='scholar',appearance.top??'ink').then(draw=>{if(active){draw();canvas.current!.style.width="100%";canvas.current!.style.height="auto";}});return()=>{active=false;};},[appearance]);
 return <div style={{width:200,maxWidth:"100%"}}><canvas ref={canvas} aria-label="当前已装备衣装" style={{maxWidth:"100%",objectFit:"contain"}}/></div>;
}
