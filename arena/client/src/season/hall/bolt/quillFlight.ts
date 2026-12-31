// One camera, in mm, for the opaque surfaces, cutout cels and the feather.
export const vertex = `#version 300 es
layout(location=0) in vec3 aWorld;
layout(location=1) in vec2 aUV;
uniform mat4 uProject;
uniform vec3 uFrom, uTo;
uniform float uT, uPhase;
out vec3 world;
out vec2 uv;
void main() {
  uv = aUV;
  world = aWorld;
  if (uPhase >= 0.) world += mix(uFrom, uTo, uT);
  gl_Position = uProject * vec4(world, 1.);
  if (uPhase==2.) gl_Position.z-=.0001; // coplanar break, not a second hit
}`;

export const quillFlight = `#version 300 es
precision highp float;
in vec2 uv;
in vec3 world;
uniform sampler2D uCel;
uniform float uAge,uPhase,uSeed,uStrength;
uniform vec4 uSlice, uWindow;
uniform float uRoof;
out vec4 color;

// A swept nib, split shaft and alternating, separated barbs. All distances
// are in the projected local ribbon, not screen pixels or wall time.
float quill(vec2 p) {
  float x=p.x, y=abs(p.y);
  float nib=max(max(-x,x-28.),max(y-x*.52, x-19.-y*.7));
  float stem=max(abs(x-39.)-36.,y-2.6);
  float k=x-y*.98;
  float barb=max(max(31.-k,k-69.),max(y-11.+.07*(k-31.),abs(mod(k,9.)-4.)-2.));
  return min(min(nib,stem),barb);
}
float shards(vec2 p) {
  float dist=100.;
  for(int i=0;i<7;i++){
    if(uPhase>1.5 && i>=3)break;
    float a=uPhase>1.5 ? (float(i)-1.)*1.94 : (float(i)-3.)*.68;
    a+=(uSeed-.5)*.28+uAge*.38;
    vec2 r=mat2(cos(a),-sin(a),sin(a),cos(a))*p;
    float spread=7.+uAge*(18.+4.*sin(float(i)*2.+uSeed));
    r.x-=spread;
    float d=.42*abs(r.x)+abs(r.y-r.x*.26)-4.3;
    dist=min(dist,max(d,1.-abs(r.y-r.x*.26)));
  }
  return dist;
}
void main() {
  if(world.z>=uRoof) discard;
  if(uSlice.z>0.){
    // The same landing cut as paint.ts, evaluated on the upper deck.
    vec2 p=world.xy+(uSlice.z-world.z)*uSlice.w;
    if(p.x>uSlice.x && p.y<uSlice.y) discard;
  }
  if(uPhase<0.){
    // Only the near gallery is cut. Keep the entire bridge and the lower floor.
    if(uWindow.z>0. && world.z>=uWindow.z-200.){
      vec2 p=world.xy+(uWindow.z-world.z)*uWindow.w;
      if(p.x>uWindow.x && p.y>uWindow.y) discard;
    }
    if(uPhase> -1.5 && texture(uCel,uv).a<.5) discard;
    color=vec4(0.);
    return;
  }
  if(uPhase>2.5){
    vec4 glyph=texture(uCel,uv);
    color=vec4(glyph.rgb*glyph.a,glyph.a)*uStrength;
    return;
  }
  float d=uPhase<.5 ? quill(uv) : shards(uv);
  float aa=clamp(fwidth(d),.4,1.8);
  float alpha=(1.-smoothstep(1.25-aa,1.25+aa,d))*uStrength;
  if(alpha<.002) discard;
  vec3 foil=mix(vec3(1.,.57,.15),vec3(1.,.96,.66),.48+.43*cos(uv.x*.15-uAge*5.+uSeed));
  vec3 fill=mix(foil,vec3(.72,1.,.98),smoothstep(-.55,.6,uv.y));
  vec3 rgb=mix(fill,vec3(.13,.08,.19),smoothstep(-aa*.7,aa*.48,d));
  if(uPhase<.5 && uv.x>6. && uv.x<17. && abs(uv.y)<(uv.x-6.)*.2) discard;
  color=vec4(rgb*alpha,alpha);
}`;
