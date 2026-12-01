import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wellFixture} from '../src/tower/mapTypes.ts';
import {studyMesh} from '../src/tower/studyMesh.ts';
const dto={map:wellFixture,subjectPoses:wellFixture.markers.map(p=>({...p,roomId:p.surfaceId.split('/')[0]+'/room'}))};
test('cutaway filters only bridge geometry and preserves server subject poses',()=>{
 const all=studyMesh(dto,new Set()),cut=studyMesh(dto,new Set(['F1/bridge']));
 assert.ok(all.some(b=>b.id==='F1/bridge'));assert.ok(!cut.some(b=>b.id==='F1/bridge'));
 for(const b of cut)assert.deepEqual(b.vertices,all.find(a=>a.id===b.id).vertices);
 assert.deepEqual(cut.filter(b=>b.subject).map(b=>b.id),dto.subjectPoses.map(p=>p.id));
});
test('F2 physical aperture has no slab triangles at the central hole',()=>{
 const slab=studyMesh(dto,new Set()).find(b=>b.id==='F2/slab');
 for(let i=0;i<slab.vertices.length;i+=24){const v=slab.vertices;if(v[i+2]!==8||v[i+10]!==8||v[i+18]!==8)continue;
  const x=(v[i]+v[i+8]+v[i+16])/3,y=(v[i+1]+v[i+9]+v[i+17])/3;
  assert.ok(x<7.5||x>=25.5||y<7.5||y>=25.5,'a top triangle filled the actual well aperture');
 }
});
test('A/B presentation filters supplemental billboards without changing DTO geometry or poses',()=>{
 const all=studyMesh(dto,new Set()),ab=studyMesh(dto,new Set(),new Set(['A','B']));
 assert.deepEqual(ab.filter(b=>b.subject).map(b=>b.id),['A','B']);
 assert.equal(dto.subjectPoses.length,4);
 for(const b of ab.filter(b=>!b.subject))assert.deepEqual(b.vertices,all.find(a=>a.id===b.id).vertices);
});
