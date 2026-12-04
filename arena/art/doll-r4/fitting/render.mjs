export const rig = {width:360,height:480,top:16,chin:116,sole:416,anchor:[152,408]};
export function draw(canvas, scale, layers, guides) {
  const ratio = globalThis.devicePixelRatio || 1;
  canvas.width = Math.round(rig.width * scale * ratio);
  canvas.height = Math.round(rig.height * scale * ratio);
  canvas.style.width = `${rig.width * scale}px`;
  canvas.style.height = `${rig.height * scale}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale * ratio, scale * ratio);
  for (const layer of layers) if (layer.visible && layer.image) {
    ctx.drawImage(layer.image, layer.x, layer.y, layer.width, layer.height);
  }
  if (!guides) return;
  ctx.lineWidth = 1 / scale;
  ctx.strokeStyle = '#66847588';
  ctx.setLineDash([3 / scale, 4 / scale]);
  for (const y of [16,116,216,316,416]) {
    ctx.beginPath();ctx.moveTo(86,y);ctx.lineTo(220,y);ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = '#a76743';
  ctx.beginPath();ctx.moveTo(232,rig.top);ctx.lineTo(232,rig.chin);ctx.stroke();
  for (const y of [rig.top,rig.chin]) {
    ctx.beginPath();ctx.moveTo(227,y);ctx.lineTo(237,y);ctx.stroke();
  }
  const [x,y] = rig.anchor;
  ctx.beginPath();ctx.moveTo(x-8,y);ctx.lineTo(x+8,y);ctx.moveTo(x,y-8);ctx.lineTo(x,y+8);ctx.stroke();
  if (scale >= 1) {
    ctx.fillStyle='#52695d';ctx.font='9px system-ui';
    ctx.fillText('HEAD · 100',244,68);ctx.fillText('脚锚 152,408',164,434);
  }
}
