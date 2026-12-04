import {draw} from './render.mjs';
const layers = [
  {id:'coat',label:'衣装',name:'纸页领巡书短外套',visible:true,x:0,y:0,width:360,height:480},
  {id:'face',label:'脸部',name:'C1-B · 注册脸',visible:true,x:0,y:0,width:360,height:480},
  {id:'hairFront',label:'前发',name:'书签短发 · 注册发件',visible:true,x:0,y:0,width:360,height:480},
];
const views=[['large',1.5],['actual',.325],['far',.2]];
const status=document.querySelector('#status');
const active=()=>layers.find(layer=>layer.id===document.querySelector('#active').value);
function render(){for(const [id,scale] of views)draw(document.getElementById(id),scale,layers,document.querySelector('#guides').checked)}
function registration(){
  document.querySelector('#registration').replaceChildren(...['x','y','width','height'].map(key=>{
    const label=document.createElement('label');label.textContent=key;
    const input=document.createElement('input');input.type='number';input.step='.1';input.value=active()[key];
    input.setAttribute('aria-label',`配准 ${key}`);
    input.oninput=()=>{active()[key]=Number(input.value);render()};label.append(input);return label;
  }));
}
async function load(layer,url,name){
  const image=new Image();image.src=url;await image.decode();layer.image=image;layer.name=name;
  document.getElementById(`${layer.id}-name`).textContent=`${name} · ${image.naturalWidth}×${image.naturalHeight}`;
  status.textContent=`已载入${layer.label}：${name}`;render();
}
for(const layer of layers){
  const row=document.createElement('div');row.className='slot';
  const head=document.createElement('label');head.className='slot-head';head.textContent=layer.label;
  const enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=true;
  enabled.setAttribute('aria-label',`显示${layer.label}`);enabled.onchange=()=>{layer.visible=enabled.checked;render()};head.append(enabled);
  const name=document.createElement('p');name.id=`${layer.id}-name`;name.className='slot-name';name.textContent=layer.name;
  const file=document.createElement('input');file.type='file';file.accept='image/png';file.setAttribute('aria-label',`载入${layer.label} PNG`);
  file.onchange=async()=>{const selected=file.files[0];if(!selected)return;const url=URL.createObjectURL(selected);
    try{await load(layer,url,selected.name);document.querySelector('#active').value=layer.id;registration()}
    catch(error){status.textContent=`素材载入：${error.message}`}finally{URL.revokeObjectURL(url)}};
  row.append(head,name,file);document.querySelector('#slots').append(row);
}
document.querySelector('#active').onchange=registration;
document.querySelector('#guides').onchange=render;
document.querySelector('#frame').onclick=()=>{Object.assign(active(),{x:0,y:0,width:360,height:480});registration();render()};
document.querySelector('#export').onclick=()=>{
  const data={canvas:[360,480],layers:layers.map(({image,label,...layer})=>layer)};
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='doll-registration.json';link.click();URL.revokeObjectURL(url);
};
document.querySelector('#import').onchange=async(event)=>{
  const file=event.target.files[0];if(!file)return;
  try{const data=JSON.parse(await file.text());for(const saved of data.layers){const layer=layers.find(item=>item.id===saved.id);
    for(const key of ['x','y','width','height','visible'])layer[key]=saved[key];
    document.querySelector(`[aria-label="显示${layer.label}"]`).checked=layer.visible;}
    registration();render();status.textContent='配准已载入；素材沿用当前 PNG'}catch(error){status.textContent=`配准载入：${error.message}`}
};
registration();
const source='../concept/face-c1/coat-paper';
await Promise.all([
  load(layers[0],`${source}/coat-registered.png`,layers[0].name),
  load(layers[1],`${source}/face-registered.png`,layers[1].name),
  load(layers[2],`${source}/hair-registered.png`,layers[2].name),
]);
document.querySelector('.workspace').dataset.ready='true';
status.textContent='衣装、脸部、前发三层已就绪 · 共用 360×480 注册画布';
