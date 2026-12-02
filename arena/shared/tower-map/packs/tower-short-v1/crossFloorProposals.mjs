/** Authoring geometry, not authoritative standing support or runtime transport. */
export function crossFloorProposals(proposal){
 const room=(floor,slot)=>{const result=proposal.rooms.find(r=>r.floorId===`F${floor}`&&r.tags.includes(`room/F${floor}/${slot}`));if(!result)throw new Error(`Missing selected landing room F${floor}/${slot}`);return result;};
 const endpoint=(r,facing)=>{const s=r.sockets.find(s=>s.facing===facing);if(!s)throw new Error('Missing landing socket');return {roomId:r.id,floorId:r.floorId,socketId:s.id,boundaryAnchorMilli:{x:s.x*1000,y:s.y*1000,z:s.z},positionMilli:{x:s.x*1000,y:s.y*1000+(facing==='north'?1000:-1000),z:s.z},facing};};
 const connections=[];
 for(let floor=0;floor<5;floor++)for(const lane of ['north','south']){
 const from=endpoint(room(floor,lane==='north'?0:14),lane),to=endpoint(room(floor+1,lane==='north'?1:15),lane);
 const sign=lane==='north'?-1:1,a=from.positionMilli,b=to.positionMilli;
 const points=[a,{x:a.x,y:from.boundaryAnchorMilli.y+sign*2000,z:a.z},{x:b.x,y:to.boundaryAnchorMilli.y+sign*2000,z:b.z},b];
 const id=`stair/${lane}/F${floor}-F${floor+1}`;
 connections.push({id,kind:'always-open-walk',mode:'ramp-stair-proposal',direction:'bidirectional',from,to,widthMilli:2000,headroomMilli:2400,centerlineMilli:points,
 supports:points.slice(1).map((p,i)=>({id:`${id}/strip-${i}`,from:points[i],to:p,widthMilli:2000,thicknessMilli:200})),
 landings:[{socketId:from.socketId,centerMilli:a,widthMilli:2000,depthMilli:2000},{socketId:to.socketId,centerMilli:b,widthMilli:2000,depthMilli:2000}],
 clearance:{status:'requires-authority-swept-volume-and-bake',requiredHeadroomMilli:2400},authorityBake:'not-run'});
 }
 return {status:'authoring-cross-floor-proposal-not-baked',connections};
}
