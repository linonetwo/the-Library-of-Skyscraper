export const inkVertex = `
in vec2 aPosition;
in vec2 aUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
out vec2 vUV;
void main(){vUV=aUV;vec3 p=uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.0);gl_Position=vec4(p.xy,0.0,1.0);}`;
export const inkFragment = `
precision highp float;
in vec2 vUV;
uniform float uProgress;
uniform float uSeed;
uniform float uMode;
out vec4 finalColor;
void main(){
 vec2 p=(vUV-.5)*2.; float a=0.;
 if(uMode<0.5){
  float angle=atan(p.y,p.x); float radius=length(p); float wobble=.05*sin(angle*11.+uSeed)+.035*sin(angle*23.-uSeed);
  float edge=1.-smoothstep(.68+wobble,.76+wobble,radius);
  float square=max(abs(p.x),abs(p.y)); float seal=(1.-smoothstep(.40,.44,square))-(1.-smoothstep(.30,.34,square));
  float cross=max(1.-smoothstep(.035,.065,abs(p.x)),1.-smoothstep(.035,.065,abs(p.y)))*(1.-smoothstep(.27,.32,square));
  float bleed=pow(max(0.,cos(angle*4.)),12.)*(1.-smoothstep(.62,1.,radius));
  a=max(edge*.4,max(seal,cross)*.75)+bleed*.2; a*=(.6+.4*smoothstep(0.,.15,uProgress))*(1.-smoothstep(.68,1.,uProgress));
 }else if(uMode>2.5){
  float stroke=1.-smoothstep(.14,.45,abs(p.y)+.12*sin(p.x*13.+uSeed));
  a=stroke*(1.-smoothstep(.8,1.,uProgress))*(1.-smoothstep(.8,1.,abs(p.x)));
 }else if(uMode>1.5){
  float angle=atan(p.y,p.x); float radius=length(p); float spokes=pow(max(0.,cos(angle*3.+uSeed)),30.);
  a=spokes*smoothstep(.15,.25,radius)*(1.-smoothstep(.72,.85,radius))*(1.-uProgress);
 }else{
  float r=length(p);float ang=atan(p.y,p.x);float arc=0.;
  for(int i=0;i<3;i++){float fi=float(i);float ring=abs(r-(.72-fi*.15-uProgress*.15));float stroke=1.-smoothstep(.012+fi*.009,.035+fi*.009,ring);float broken=step(.18,fract((ang+3.14159)*2.3+fi*.37+uSeed));arc=max(arc,stroke*broken);}
  a=arc*(1.-smoothstep(.8,1.,uProgress));
 }
 finalColor=vec4(vec3(.12,.22,.22)*a,a);
}`;
