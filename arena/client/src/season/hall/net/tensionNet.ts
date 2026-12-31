// The hall projects this square in surface coordinates. The two thread
// families become diamonds in the isometric view; alternating crossings
// pass over and under. The actual footprint clip lives in the floor pass.
export const tensionNet = `
in vec2 v;
uniform float uAge;
float wire(float d,float w){return 1.-smoothstep(w,w+.065,d);}
void main(){
  float tight=smoothstep(0.,.49,uAge);
  float fray=max(0.,(uAge-.5)*2.);
  vec2 p=v/(.72+.28*tight);
  vec2 q=p*3.7;
  q+=(1.-tight)*.28*sin(q.yx*2.2);
  vec2 lane=floor(q+.5), d=abs(q-lane);
  vec2 cut=fract(lane*vec2(.61,.37)+vec2(.13,.45));
  vec2 alive=1.-smoothstep(.58*cut,.58*cut+.38,vec2(fray));
  float warp=wire(d.x,.018)*alive.x, weft=wire(d.y,.018)*alive.y;
  float over=mod(lane.x+lane.y,2.);
  vec3 silk=mix(vec3(.24,.86,.84),vec3(.84,1.,.87),
    mix(weft,warp,over));
  float thread=max(warp,weft);
  float knot=wire(d.x+d.y,.07)*min(alive.x,alive.y);
  vec2 axis=vec2(max(abs(p.x),abs(p.y)),min(abs(p.x),abs(p.y)));
  float corner=max(abs(axis.x-.81),axis.y);
  float pin=(1.-smoothstep(.008,.026,abs(corner-.067))+
             1.-smoothstep(.01,.028,corner))*(1.-fray);
  float fade=(1.-smoothstep(.87,1.06,length(p)))*(.56+.44*tight);
  float shade=max(wire(d.x,.079)*alive.x,wire(d.y,.079)*alive.y);
  vec3 col=mix(vec3(.025,.085,.15),silk,thread);
  col=mix(col,vec3(1.,.80,.36),min(1.,pin+.8*knot));
  float a=fade*clamp(.13*(1.-fray)+.44*shade+.41*thread+knot+pin,0.,1.);
  result=vec4(col*a,a);
}`;
