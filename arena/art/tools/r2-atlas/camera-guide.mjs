// An orthographic drawing aid, never a game texture. Run: node camera-guide.mjs E
const bearing={N:0,NE:45,E:90,SE:135,S:180,SW:225,W:270,NW:315};
const direction=process.argv[2]??'SW';
const radians=n=>Math.PI*n/180;
const yaw=radians(bearing[direction]),pitch=radians(30);
// right, forward, up are model axes. Positive camera depth points toward the viewer.
function project(right,forward,up) {
 const x=right*Math.cos(yaw)+forward*Math.sin(yaw);
 const depth=right*Math.sin(yaw)-forward*Math.cos(yaw);
 return [152+x,408+depth*Math.sin(pitch)-up*Math.cos(pitch)].map(n=>+n.toFixed(2));
}
function curve(points,close=false) {
 return `M${points.map(p=>project(...p).join(' ')).join(' L')}${close?' Z':''}`;
}
function ring(right,forward,up,radius,depth) {
 return curve(Array.from({length:48},(_,i)=>{
  const a=i*Math.PI/24;
  return [right+radius*Math.cos(a),forward+depth*Math.sin(a),up];
 }),true);
}
const paths=[
 ['#477c80',ring(0,0,0,68,68)],
 ['#a55048',curve([[0,0,0],[0,0,450]])],
 ['#78658c',ring(0,0,414,43,39)], // approximate hair latitude
 ['#78658c',curve([[0,0,450],[0,38,411],[0,44,378],[0,31,342]])], // facial midline
 ['#9a753f',ring(0,0,318,52,25)], // shoulder plane
 ['#9a753f',ring(0,0,206,39,19)],
 ...[-1,1].flatMap(side=>[
  ['#49758d',ring(side*24,side*10,0,16,29)],
  ['#49758d',ring(side*24,side*10,51,16,18)],
 ]),
 ['#476e5a',curve([[0,0,0],[0,82,0],[-8,67,0],[0,82,0],[8,67,0]])],
];
console.log(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480" viewBox="0 0 360 480"><title>R2 ${direction} camera guide, pitch 30 degrees</title><g fill="none" stroke-width="1.5">${paths.map(([color,d])=>`<path stroke="${color}" d="${d}"/>`).join('')}</g><circle cx="152" cy="408" r="2.5" fill="#a55048"/></svg>`);
