import * as T from "three";
import {ruler} from "./ruler.mjs";

const load = async name => {
  const tex=await new T.TextureLoader().loadAsync(`./${name}.png`);
  tex.colorSpace=T.SRGBColorSpace;
  return tex;
};

export async function doll(spec,pitch) {
  const [base,cape]=await Promise.all([load(spec.id),spec.id==="hero"&&load("overlay")]);
  const {width,height}=base.image;
  const r=ruler(spec,pitch);
  const root=new T.Group();
  const plane=new T.PlaneGeometry(1,1,36,64);
  const attr=plane.attributes.position, uv=plane.attributes.uv;
  for(let i=0;i<attr.count;i++)attr.setXYZ(i,r.x(uv.getX(i)*width),r.y((1-uv.getY(i))*height),0);
  const original=attr.array.slice();
  const dress=texture=>{
    const mat=new T.MeshBasicMaterial({map:texture,alphaTest:.43,side:T.DoubleSide});
    const mesh=new T.Mesh(plane,mat);
    root.add(mesh);
    return mesh;
  };
  const under=dress(base);
  const top=cape&&dress(cape);
  if(top)top.position.z=.002;
  const shadow=new T.Mesh(new T.PlaneGeometry(.9,.5),
    new T.ShaderMaterial({
      vertexShader:`varying vec2 q; void main(){q=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 q;void main(){float h=length(q);float s=length(vec2(abs(q.x)-.36,q.y));gl_FragColor=vec4(.09,.03,.065,.33*(1.-smoothstep(.1,1.,h))+.35*(1.-smoothstep(.05,.51,s)));}`,
      transparent:true,depthWrite:false,
    }));
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=.014;
  shadow.scale.setScalar(spec.cm/162);
  root.add(shadow);
  const label=document.createElement("span");
  label.textContent=`${spec.cm} cm`;
  document.querySelector("#marks").appendChild(label);
  const marker=new T.Vector3();
  return {root,label,spec,
    project(camera){
      root.localToWorld(marker.set(0,r.y(0)+.09,0)).project(camera);
      label.style.left=`${(1+marker.x)*innerWidth/2}px`;
      label.style.top=`${(1-marker.y)*innerHeight/2}px`;
    },
    pose(time,travel,sign,rain){
      under.scale.x=sign;
      if(top){top.visible=rain;top.scale.x=sign}
      // Motion check: drive both layers with the same mesh. Stride advances
      // with distance, not frame count. This is a front cel, not 8-way art.
      const phase=travel*2*Math.PI/.84;
      const breath=.005*Math.sin(time*1.65+spec.cm);
      for(let i=0;i<attr.count;i++){
        const x=original[i*3],y=original[i*3+1],t=y*100/spec.cm;
        const leg=1-T.MathUtils.smoothstep(t,.07,.39);
        const shoulder=T.MathUtils.smoothstep(t,.25,.72);
        const foot=leg*Math.sin(phase)*Math.tanh(x*50);
        const lift=Math.max(0,leg*Math.sin(phase+Math.PI/2)*Math.tanh(x*50));
        attr.setXY(i,x+.062*foot+breath*shoulder,
          y+breath*shoulder+Math.abs(Math.sin(phase))*.016*shoulder+(travel ? .046*lift : 0));
      }
      attr.needsUpdate=true;
    }
  };
}
