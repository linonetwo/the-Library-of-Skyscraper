import * as T from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

// Art-direction viewer only. Use the exact meshes and metre units of gallery.rs.
export async function furnish(scene) {
  const loader = new GLTFLoader();
  const [shelf,lamp,rail] = await Promise.all(["archive-bay","gallery-lamp","gallery-rail"]
    .map(async file => (await loader.loadAsync("./"+file+".glb")).scene));
  function place(model,x,y,z,yaw=0){
    const object=model.clone(); object.position.set(x,y,z); object.rotation.y=yaw; scene.add(object);
    return object;
  }
  const box=(x,y,z,hex,metalness=0)=>new T.Mesh(new T.BoxGeometry(x,y,z),
    new T.MeshStandardMaterial({color:hex,roughness:.65,metalness}));
  const tiles=[0xccb8a4,0xd6c5af,0xc6ac91,0x7d543f,0x88634d,0x955e42].map(c=>box(.994,.2,.994,c));
  const brass=box(.024,.015,7.96,0xc28d46,.25);
  const leg=box(.36,3.2,.36,0x274557);
  for(const h of [0,-3.35]){
    for(let i=-8;i<8;i++)for(let j=-8;j<8;j++){
      const x=i+.5,z=j+.5;
      const landing=Math.max(Math.abs(x),Math.abs(z))<4;
      if(!h&&!landing&&Math.abs(z)>1&&Math.abs(x)>1)continue;
      place(tiles[Math.abs(i*i+j*7+i*j)%3+(landing?0:3)],x,h-.1,z);
    }
    for(let i=-3;i<=3;i+=2){
      place(shelf,i,h,-3.58);
      if(i!==-3)place(shelf,-3.58,h,i,Math.PI/2);
    }
  }
  for(const s of [-1,1]){
    for(const r of [3.81,3.72]){
      place(brass,s*r,.002,0);
      place(brass,0,.002,s*r,Math.PI/2);
    }
    for(const k of [-2.4,2.4]){
      place(rail,3.94,0,k,Math.PI/2).scale.x=1.4;
      place(rail,k,0,3.94).scale.x=1.4;
    }
    for(const z of [5,7]){
      place(rail,s*.93,0,z,Math.PI/2);
      place(rail,z,0,s*.93);
    }
    for(const [x,z] of [[-2.96,1.0],[1.0,-2.96],[3.46,3.46],[-2.75,-2.75]]){
      if(s===-1)place(leg,x,-1.75,z);
      else {
        const fixture=place(lamp,x,0,z);
        fixture.traverse(o=>{if(o.isMesh)o.castShadow=false});
        const light=new T.PointLight(0xffc178,8,5.4,1.6);
        light.position.set(x,1.58,z);scene.add(light);
      }
    }
  }
  const overhead=new T.PointLight(0xc3d8ff,61,14,1.8);
  overhead.position.set(-1,5.3,.45); scene.add(overhead);
  place(lamp,-1,6.9,.45).rotation.z=Math.PI;
  for(const r of [1.49,1.54,1.85]){
    const inlay=new T.Mesh(new T.RingGeometry(r,r+.018,96),new T.MeshStandardMaterial({color:0xb0864c,side:T.DoubleSide}));
    inlay.rotation.x=-Math.PI/2;inlay.position.y=.005;scene.add(inlay);
  }
}
