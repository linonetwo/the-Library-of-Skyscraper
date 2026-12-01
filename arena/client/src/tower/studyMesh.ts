import type {TowerStudyDTO} from './studyTypes';
import type {Point3Milli} from './mapTypes';
type Connector = {id:string;path:{id:string;from:Point3Milli;to:Point3Milli;supportId:string;widthMm?:number;thicknessMm?:number}[]};
export type Batch={id:string;vertices:Float32Array;subject:boolean};
/** Actual slab/box faces, in metres. Vertex: XYZ, UV, linear RGB. */
export function studyMesh(dto:TowerStudyDTO,cut:ReadonlySet<string>,visibleSubjects?:ReadonlySet<string>,connectors:Connector[]=[]):Batch[]{
 const batches:Batch[]=[];
 function box(id:string,x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,color:number[]){
  const data:number[]=[];
  const quad=(p:number[][],shade:number)=>{for(const i of [0,1,2,0,2,3])data.push(...p[i],0,0,...color.map(c=>c*shade));};
  quad([[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],1);
  quad([[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],[x0,y0,z0]],.42);
  quad([[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],.58);
  quad([[x1,y1,z0],[x0,y1,z0],[x0,y1,z1],[x1,y1,z1]],.78);
  quad([[x0,y1,z0],[x0,y0,z0],[x0,y0,z1],[x0,y1,z1]],.5);
  quad([[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1]],.7);
  batches.push({id,vertices:new Float32Array(data),subject:false});
 }
 for(const s of dto.map.surfaces){if(cut.has(s.id))continue;
  const base=s.id==='F1/bridge'?[.76,.57,.29]:s.plane.z===0?[.33,.46,.44]:s.plane.z===4000?[.55,.53,.4]:[.66,.65,.52];
  for(const r of s.cellsOrStrip)for(let u=r.uMin;u<r.uMax;u++){
   const shade=1-((u+r.v)%3)*.024;
   box(s.id,u-.5,r.v-.5,(s.plane.z-s.thickness)/1000,u+.5,r.v+.5,s.plane.z/1000,base.map(c=>c*shade));
  }
 }
 for(const s of dto.map.solids){if(cut.has(s.id))continue;box(s.id,s.shape.xMin/1000,s.shape.yMin/1000,s.zRange.min/1000,s.shape.xMax/1000,s.shape.yMax/1000,s.zRange.max/1000,[.23,.29,.3]);}
 for(const connector of connectors) for(const segment of connector.path){
  const a=segment.from,b=segment.to,steps=Math.max(1,Math.ceil(Math.abs(b.z-a.z)/250));
  for(let i=0;i<steps;i++){const t=i/steps,u=(i+1)/steps,x0=(a.x+(b.x-a.x)*t)/1000,x1=(a.x+(b.x-a.x)*u)/1000,y0=(a.y+(b.y-a.y)*t)/1000,y1=(a.y+(b.y-a.y)*u)/1000,z=(a.z+(b.z-a.z)*u)/1000,w=(segment.widthMm??2000)/2000;
   box(`${connector.id}/${segment.id}`,Math.min(x0,x1)-w,Math.min(y0,y1)-w,z-(segment.thicknessMm??150)/1000,Math.max(x0,x1)+w,Math.max(y0,y1)+w,z,[.61,.47,.31]);
  }
 }
 for(const p of dto.subjectPoses){
  if(visibleSubjects&&!visibleSubjects.has(p.id))continue;
  const x=p.point.x/1000,y=p.point.y/1000,z=p.point.z/1000;
  // Same 192px reference portrait and foot pivot for every subject. No camera-dependent scale.
  const corners=[[-.75,.75,-19.2/78.384,0,1],[.75,-.75,-19.2/78.384,1,1],[.75,-.75,172.8/78.384,1,0],[-.75,.75,172.8/78.384,0,0]];
  const data:number[]=[];for(const i of [0,1,2,0,2,3]){const [dx,dy,dz,u,v]=corners[i];data.push(x+dx,y+dy,z+dz,u,v,1,1,1);}
  batches.push({id:p.id,vertices:new Float32Array(data),subject:true});
 }
 const grouped=new Map<string,Batch[]>();for(const b of batches){const entries=grouped.get(b.id)??[];entries.push(b);grouped.set(b.id,entries);}
 return [...grouped.entries()].map(([id,entries])=>{const vertices=new Float32Array(entries.reduce((n,b)=>n+b.vertices.length,0));let offset=0;for(const b of entries){vertices.set(b.vertices,offset);offset+=b.vertices.length;}return {id,subject:entries[0].subject,vertices};});
}
