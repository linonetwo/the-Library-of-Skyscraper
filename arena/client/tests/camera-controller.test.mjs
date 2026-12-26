import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CameraController} from '../src/cameraController.ts';
const bounds={minX:-500,maxX:500,minY:-500,maxY:500};
const center=()=>({x:100,y:200});
test('scene presets retain true tile width at desktop and 390px',()=>{
 for(const width of [1200,390]) for(const pixels of [72,112,160]) {
  const camera=new CameraController();camera.focus({kind:'actor',id:'a',revision:1});
  const t=camera.apply(bounds,width,600,pixels/128,center,center);
  assert.equal(t.scale*128,pixels);assert.equal(t.x+100*t.scale,width/2);
 }
});
test('preset after a manual pan preserves center and replay has independent camera',()=>{
 const live=new CameraController(),replay=new CameraController();
 live.focus({kind:'room',id:'r',revision:1});live.apply(bounds,390,600,1,center,center);
 live.pan(20,30,390,600);
 const oldCenter=live.mode.center;
 const t=live.apply(bounds,390,600,72/128,center,center);
 assert.equal(t.x+oldCenter.x*t.scale,195);assert.equal(t.scale,72/128);
 assert.equal(replay.mode.kind,'overview');assert.equal(replay.transform.scale,1);
});
test('wheel zoom retains the world point under the cursor',()=>{
 const camera=new CameraController();camera.focus({kind:'actor',id:'a',revision:1});
 const before=camera.apply(bounds,390,600,112/128,center,center);
 const pointer={x:70,y:180,revision:1};
 const world={x:(pointer.x-before.x)/before.scale,y:(pointer.y-before.y)/before.scale};
 camera.anchorZoom(pointer);
 const after=camera.apply(bounds,390,600,160/128,center,center);
 assert.ok(Math.abs(world.x*after.scale+after.x-pointer.x)<1e-9);
 assert.ok(Math.abs(world.y*after.scale+after.y-pointer.y)<1e-9);
 // A preset with no fresh wheel intent changes scale around the saved center.
 const manualCenter=camera.mode.center;
 const preset=camera.apply(bounds,390,600,72/128,center,center);
 assert.equal(manualCenter.x*preset.scale+preset.x,195);
});
