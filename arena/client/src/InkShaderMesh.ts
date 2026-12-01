import {GlProgram,Mesh,MeshGeometry,Shader,UniformGroup} from 'pixi.js';
import {inkFragment,inkVertex} from './inkShaderSource';
export class InkShaderMesh {
 readonly uniforms=new UniformGroup({uProgress:{value:0,type:'f32'},uSeed:{value:0,type:'f32'},uMode:{value:0,type:'f32'}});
 readonly mesh:Mesh<MeshGeometry,Shader>;
 constructor(width:number,height:number){
  const geometry=new MeshGeometry({positions:new Float32Array([-width/2,-height/2,width/2,-height/2,width/2,height/2,-width/2,height/2]),uvs:new Float32Array([0,0,1,0,1,1,0,1]),indices:new Uint32Array([0,1,2,0,2,3])});
  const shader=new Shader({glProgram:GlProgram.from({vertex:inkVertex,fragment:inkFragment}),resources:{inkUniforms:this.uniforms}});
  this.mesh=new Mesh({geometry,shader}); this.mesh.eventMode='none';
 }
 destroy(){const {geometry,shader}=this.mesh;this.mesh.destroy();geometry.destroy(true);shader?.destroy(false);}
 update(x:number,y:number,progress:number,seed:number,mode:number){this.mesh.position.set(x,y);this.uniforms.uniforms.uProgress=progress;this.uniforms.uniforms.uSeed=seed;this.uniforms.uniforms.uMode=mode;}
}
