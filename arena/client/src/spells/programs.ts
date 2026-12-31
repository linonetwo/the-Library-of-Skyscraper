export const vertex = `
in vec2 aPosition;
in vec2 aUV;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
out vec2 v;
void main(){
  v=aUV*2.-1.;
  gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
}`;

const paper = `
in vec2 v;
uniform float uAge, uPhase;
float hash(vec2 p){return fract(sin(dot(p,vec2(123.4,345.6)))*4375.2);}
float line(float d,float w){return 1.-smoothstep(w,w+.012,abs(d));}
float box(vec2 p){return max(abs(p.x),abs(p.y));}
void paint(vec3 c,float a){a=clamp(a,0.,1.);gl_FragColor=vec4(c*a,a);}
`;

// Ground seal: broken outer rim and four mirrored, hooked strokes.
export const inkStamp = paper + `
#ifdef INK_FLOOR
uniform vec3 uRoom;
#endif
void main(){
  float t=uAge;
  vec3 gold=vec3(1.,.84,.44), red=vec3(1.,.14,.055);
  float r=length(v), a=atan(v.y,v.x);
  if(uPhase==3.){
#ifdef INK_FLOOR
    // The live stamp has a 128×64 half extent. Undo the map's 2:1
    // projection once to cut the wet edge at the delivered floor boundary.
    if(box(uRoom.xy+vec2(v.x+v.y,v.y-v.x))>uRoom.z)discard;
#endif
    vec2 q=vec2(v.x+v.y,v.y-v.x)*(.98+.34*exp(-18.*t));
    float fiber=hash(floor(q*vec2(58.,160.)));
    vec2 p=abs(q)+.028*(fiber-.5);
    float d=box(p);
    float rim=line(d-.69,.04)+line(d-.59,.012);
    float hook=line(p.x-.44,.038)*step(.13,p.y)*step(p.y,.45)
      +line(p.y-.44,.04)*step(p.x,.45)
      +line(p.y-.24,.04)*step(p.x,.28)
      +line(p.x-.18,.04)*step(p.y,.24);
    float stamp=min(1.,rim+hook+line(d-.05,.035));
    float bleed=1.-smoothstep(.71,.76+fiber*.11*t,d);
    float spark=line(d-.74-t*.65,.018)*(1.-smoothstep(.02,.32,t));
    paint(mix(vec3(.17,.012,.03),mix(gold,red,smoothstep(.04,.6,t)),stamp)+spark,
      (bleed*.82+stamp+spark)*(1.-smoothstep(.54,1.,t)));
  }else if(uPhase==2.){
    float x=v.x*.5+.5;
    float y=v.y+.38*sin(x*3.14159);
    float w=.42*pow(max(0.,sin(x*3.14159)),.6)*(.32+x);
    float dry=hash(floor(vec2(x*9.,y*62.)));
    float brush=line(y,w*(.72+.44*dry));
    float edge=line(y+w,.025)+line(y-w*1.45,.012);
    float core=line(y+.08,w*.42)*step(.19,dry);
    paint(mix(mix(red,vec3(.08,.014,.045),core),gold,min(1.,edge)),
      (brush+edge+line(y,w*2.)*.22)*(1.-smoothstep(.06,.42,t)));
  }else{
    bool broken=uPhase==1.;
    float radius=broken?.13+.68*t:.73-.63*t;
    float stroke=0.;
    for(int i=0;i<3;i++){
      float k=float(i);
      float b=a+k*2.094+t*(broken?-1.:3.8);
      vec2 p=vec2(cos(b),sin(b))*r;
      float u=p.y/(broken?.31:.58);
      float f=p.x-radius+u*u*(broken?.05:.38);
      float grain=hash(floor(vec2(f*115.,u*6.)));
      stroke+=line(f,(.085-.017*k)*(1.-abs(u))*(.5+grain))*step(abs(u),.96);
    }
    float star=broken?0.:exp(-9.*r)*(1.+t)+line(v.x*v.y,.001)*max(0.,.6-r);
    float fleck=0.;
    for(int i=0;i<18;i++){
      float n=float(i), theta=n*2.4+t*.45;
      vec2 loc=vec2(cos(theta),sin(theta))*radius*(.65+.58*hash(vec2(n,1.)));
      vec2 delta=(v-loc)*vec2(1.,1.5);
      fleck+=line(length(delta),.008+.022*hash(vec2(n,2.)));
    }
    paint(mix(red,gold,min(1.,star+stroke*.74+fleck))+star,
      (stroke+fleck+star+.28*exp(-6.*abs(r-radius)))*(broken?1.-t*t:t*2.+.15));
  }
}`;

// Orthographic page folds; each leaf has an independent hinge and typeset lines.
export const foldPages = paper + `
void main(){
  float t=uAge;
  float open=uPhase==0.?.2+.7*t:(uPhase==1.?1.-t:sin(1.2+t*1.94));
  vec2 p=v;
  float alpha=.36*exp(-3.*length(p));
  vec3 mint=vec3(.13,.96,.86), c=mint;
  for(int i=0;i<4;i++){
    float k=float(i);
    float s=(i==0||i==2)?1.:-1.;
    float w=(.62+.26*cos(5.*t+k*2.))*open;
    float x=p.x*s/max(.002,w);
    float y=p.y+x*(.13+.16*sin(k+t*3.))-.035*k;
    vec2 q=vec2(x*2.-1.,y*1.62);
    float d=box(q);
    float border=line(d-.97,.025)+line(d-.84,.009);
    float type=line(fract(y*11.)-.5,.067)*step(box(q),.7);
    if(d<1.){
      c=mix(mint*.29,mint,x*.76)+vec3(.85,.76,.4)*(border+.5*type);
      alpha=.48+.24*x+border+type;
    }
  }
  float slit=exp(-42.*abs(p.x))*max(0.,1.-abs(p.y));
  paint(c+slit*2.,(alpha+slit)*min(1.,open*6.));
}`;
