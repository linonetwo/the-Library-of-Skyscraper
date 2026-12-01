import type {Batch} from './studyMesh';
import type {StudyCamera} from './studyTypes';
const vertex=`#version 300 es
in vec3 aPosition;in vec2 aUV;in vec3 aColor;
uniform vec2 uViewport;uniform vec3 uCamera;
out vec2 vUV;out vec3 vColor;
void main(){vec2 scene=vec2(64.0*(aPosition.x-aPosition.y),32.0*(aPosition.x+aPosition.y)-78.384*aPosition.z);
 vec2 p=(scene-uCamera.xy)*uCamera.z;gl_Position=vec4(p.x*2.0/uViewport.x,-p.y*2.0/uViewport.y,0.8-(aPosition.x+aPosition.y+aPosition.z)/80.0,1.0);vUV=aUV;vColor=aColor;}`;
const fragment=`#version 300 es
precision highp float;in vec2 vUV;in vec3 vColor;uniform sampler2D uPortrait;uniform bool uSubject;uniform bool uPick;uniform vec3 uId;out vec4 color;
void main(){vec4 texel=vec4(1.0);if(uSubject){texel=texture(uPortrait,vUV);if(texel.a<0.5)discard;}color=uPick?vec4(uId,1.0):vec4(texel.rgb*vColor,1.0);}`;
export class StudyGL{
 readonly gl:WebGL2RenderingContext;private program:WebGLProgram;private buffer:WebGLBuffer;private texture:WebGLTexture;
 private framebuffer:WebGLFramebuffer;private pickTexture:WebGLTexture;private depth:WebGLRenderbuffer;
 private width=0;private height=0;private batches:Batch[]=[];private camera:StudyCamera={x:0,y:650,scale:112/128};private ids:string[]=[];
 constructor(readonly canvas:HTMLCanvasElement,portrait:HTMLCanvasElement){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true,depth:true});if(!gl)throw new Error('WebGL2 depth buffer unavailable');this.gl=gl;
  const shader=(type:number,source:string)=>{const s=gl.createShader(type)!;gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s)||'Shader compile failed');return s;};
  this.program=gl.createProgram()!;for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){const s=shader(type,src);gl.attachShader(this.program,s);gl.deleteShader(s);}gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(this.program)||'Shader link failed');
  this.buffer=gl.createBuffer()!;this.texture=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,portrait);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  this.framebuffer=gl.createFramebuffer()!;this.pickTexture=gl.createTexture()!;this.depth=gl.createRenderbuffer()!;
 }
 render(batches:Batch[],camera:StudyCamera,reverse=false){this.batches=reverse?[...batches].reverse():batches;this.camera=camera;this.ids=[...new Set(batches.map(b=>b.id))];this.resize();this.draw(false);this.canvas.dataset.gpu=JSON.stringify({api:'webgl2',depthTest:true,depthFunc:'LESS',depthBits:this.gl.getParameter(this.gl.DEPTH_BITS),alphaCutoff:.5,reverse,draws:batches.length,vertices:batches.reduce((n,b)=>n+b.vertices.length/8,0),camera});}
 private resize(){const gl=this.gl,w=Math.max(1,Math.round(this.canvas.clientWidth*devicePixelRatio)),h=Math.max(1,Math.round(this.canvas.clientHeight*devicePixelRatio));if(w===this.width&&h===this.height)return;this.width=this.canvas.width=w;this.height=this.canvas.height=h;gl.bindTexture(gl.TEXTURE_2D,this.pickTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.bindRenderbuffer(gl.RENDERBUFFER,this.depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.pickTexture,0);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depth);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Picking depth framebuffer incomplete');gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
 private draw(pick:boolean){const gl=this.gl;gl.bindFramebuffer(gl.FRAMEBUFFER,pick?this.framebuffer:null);gl.viewport(0,0,this.width,this.height);gl.clearColor(pick?0:.055,pick?0:.095,pick?0:.11,1);gl.clearDepth(1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.depthMask(true);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);gl.disable(gl.DITHER);gl.useProgram(this.program);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.uniform1i(gl.getUniformLocation(this.program,'uPortrait'),0);gl.uniform1i(gl.getUniformLocation(this.program,'uPick'),Number(pick));gl.uniform2f(gl.getUniformLocation(this.program,'uViewport'),this.canvas.clientWidth,this.canvas.clientHeight);gl.uniform3f(gl.getUniformLocation(this.program,'uCamera'),this.camera.x,this.camera.y,this.camera.scale);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
  for(const [name,size,offset] of [['aPosition',3,0],['aUV',2,12],['aColor',3,20]] as const){const loc=gl.getAttribLocation(this.program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,32,offset);}
  for(const b of this.batches){gl.bufferData(gl.ARRAY_BUFFER,b.vertices,gl.STATIC_DRAW);gl.uniform1i(gl.getUniformLocation(this.program,'uSubject'),Number(b.subject));const id=this.ids.indexOf(b.id)+1;gl.uniform3f(gl.getUniformLocation(this.program,'uId'),(id&255)/255,((id>>8)&255)/255,0);gl.drawArrays(gl.TRIANGLES,0,b.vertices.length/8);}
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 }
 pick(x:number,y:number){this.draw(true);const gl=this.gl,p=new Uint8Array(4);gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.readPixels(Math.floor(x*devicePixelRatio),this.height-1-Math.floor(y*devicePixelRatio),1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);gl.bindFramebuffer(gl.FRAMEBUFFER,null);return this.ids[(p[0]|(p[1]<<8))-1]??null;}
 pixels(){const p=new Uint8Array(this.width*this.height*4);this.gl.bindFramebuffer(this.gl.FRAMEBUFFER,null);this.gl.readPixels(0,0,this.width,this.height,this.gl.RGBA,this.gl.UNSIGNED_BYTE,p);return p;}
 destroy(){const g=this.gl;g.deleteBuffer(this.buffer);g.deleteTexture(this.texture);g.deleteTexture(this.pickTexture);g.deleteRenderbuffer(this.depth);g.deleteFramebuffer(this.framebuffer);g.deleteProgram(this.program);g.getExtension('WEBGL_lose_context')?.loseContext();}
}
