// v is local to one standing folio. Each leaf has its own moving fore-edge
// and curled baseline; the mirrored side turns half a beat behind the recto.
export const foldPages = `
in vec2 v;
uniform float uPhase;
uniform float uAge;
float rule(float x, float w){
  return 1.-smoothstep(w,w+.016,abs(x));
}
void main(){
  bool prepare=uPhase<.5, recoil=uPhase>.5&&uPhase<1.5;
  bool arrive=uPhase>2.5;
  float t=uAge;
  float turn=arrive?t:1.-t;
  float open=prepare?.25+.62*smoothstep(.0,.9,t):smoothstep(.0,.88,turn);
  float strength=prepare?.46+.44*t:(1.-smoothstep(.72,1.,t));
  vec2 p=v;
  p.x+=.038*p.y*(arrive?-1.:1.);
  if(recoil){
    float bent=smoothstep(.0,.58,t+.08);
    p.y=(p.y-.49*bent-.28*abs(p.x)*bent)/(1.-.74*bent);
    open*=1.-.28*bent;
  }
  float side=sign(p.x);
  float width=.035+open*(.79+side*.09*sin(6.28*t));
  float x=abs(p.x)/width;
  float curl=sin(x*3.14159);
  float spread=sin(3.14159*open);
  float y=p.y+.105*x+.09*curl+.055*spread*side*x;
  float corner=y+.716-(x-.75)*.62;
  float edge=min(min(width-abs(p.x),.715-abs(y)),corner);
  float leaf=smoothstep(-.012,.008,edge);
  float band=rule(edge,.012)+.6*rule(edge-.054,.003);
  float row=(y+.58)*8.;
  float run=fract(floor(row)*.618);
  float lines=rule((fract(row)-.5)/8.,.001);
  lines*=smoothstep(.16,.21,x)*(1.-smoothstep(.62+.17*run,.66+.17*run,x));
  lines*=step(abs(y),.51)*(.32+.68*smoothstep(.07,.22,fract(x*5.+run)));
  vec3 paper=mix(vec3(.38,.18,.08),vec3(1.,.87,.57),
                 .27+.62*curl+.09*side);
  paper*=1.-.6*lines;
  float crease=rule(corner-.145,.007)*step(.76,x);
  paper=mix(paper,vec3(1.,.95,.75),max(crease,.68*step(.76,x)*step(corner,.145)));
  // A second, thinner page flips across the binding.
  float angle=cos(3.14159*(arrive?1.-t:t));
  float flap=p.x/(width*angle+.0001);
  float fy=p.y+.24*flap+.08*sin(3.14159*flap);
  float back=step(0.,flap)*(1.-smoothstep(.965,1.,flap))*
    (1.-smoothstep(.645,.672,abs(fy)));
  vec3 verso=mix(vec3(.34,.19,.13),vec3(1.,.95,.75),.54+.46*flap);
  paper=mix(paper,verso,.90*back);
  paper=mix(paper,vec3(1.,.94,.68),min(1.,band));
  float spine=rule(p.x,.008)*(1.-smoothstep(.6,.8,abs(p.y)));
  float shine=exp(-abs(p.x)*19.)*(1.-smoothstep(.6,1.,abs(p.y)));
  vec3 foil=recoil?vec3(1.,.46,.2):vec3(.58,1.,.93);
  float a=max(leaf*.80,back*.90);
  vec3 rgb=paper*a+foil*(.78*shine+spine);
  float opacity=clamp(a+shine+spine,0.,1.);
  result=vec4(min(rgb,vec3(opacity)),opacity)*strength;
}`;
