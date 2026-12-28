import { FACE_SIZE, type FaceShape } from './faces';
import type { Pose } from './pose';

/**
 * Draws one portrait, posed. The picture is the approved artwork itself: the shader bends it by a few pixels
 * (head turn over a rounded head, lips, brows, breathing), slides the irises, and lowers a painted eyelid.
 */
const VERT = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv=vec2(a.x,1.-a.y); gl_Position=vec4(a*2.-1.,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex;
uniform vec4 look;      // head x,y  eyes x,y
uniform vec4 face;      // roll, smile, brow, breath
uniform float blink;
uniform vec4 eyeA[2];   // centre, half width, angle
uniform vec4 eyeB[2];   // up, down, iris centre
uniform vec2 brow[2]; uniform vec2 mouth[2];
const vec2 SIZE=vec2(1080.,1350.);
vec4 at(vec2 p){ return texture(tex,p/SIZE,-.6); }
float bump(vec2 d,vec2 s){ d/=s; return exp(-dot(d,d)); }
void main(){
  vec2 p=uv*SIZE;
  float head=1.-smoothstep(735.,945.,p.y);
  // breathing: the shoulders rise a little more than the head
  p.y+=face.w*mix(4.,2.4,head);
  p.x=540.+(p.x-540.)*(1.-face.w*.0035*(1.-head));
  // tilt around the base of the neck
  float r=-face.x*.05*head; vec2 k=vec2(540.,850.); vec2 d=p-k;
  p=k+vec2(d.x*cos(r)-d.y*sin(r),d.x*sin(r)+d.y*cos(r));
  // turn: the middle of the face travels further than its edge, the nose furthest
  vec2 e=(p-vec2(535.,490.))/vec2(330.,430.);
  float depth=.42+max(0.,1.-dot(e,e))+.32*bump(p-vec2(555.,565.),vec2(62.,70.));
  p-=look.xy*vec2(38.,22.)*depth*head;
  // lips and brows
  vec2 q=p;
  q+=face.y*(bump(p-mouth[0],vec2(38.,34.))*vec2(7.,15.)+bump(p-mouth[1],vec2(38.,34.))*vec2(-7.,15.));
  q.y+=face.z*12.*(bump(p-brow[0],vec2(70.,24.))+bump(p-brow[1],vec2(66.,24.)));
  vec4 c=at(q);
  for(int i=0;i<2;i++){
    vec2 l=q-eyeA[i].xy; float s=sin(eyeA[i].w), n=cos(eyeA[i].w);
    l=vec2(l.x*n+l.y*s,-l.x*s+l.y*n);
    float t=l.x/eyeA[i].z; if(abs(t)>1.25||abs(l.y)>90.) continue;
    float arc=max(0.,1.-pow(abs(t),2.3));
    float top=-eyeB[i].x*arc, low=eyeB[i].y*arc;
    // iris: slides inside the opening, fading to nothing at the lids and corners
    vec2 di=q-eyeB[i].zw;
    float slide=(1.-smoothstep(24.,46.,abs(di.x)))*smoothstep(0.,9.,l.y-top-3.)*smoothstep(0.,7.,low-l.y);
    c=mix(c,at(q-look.zw*vec2(12.,5.)*slide),step(.001,slide));
    if(blink>.02){
      float lid=mix(top,low-2.,blink);
      float inside=smoothstep(-13.,-8.,l.y-top*1.)*(1.-smoothstep(-1.,1.5,l.y-lid))*(1.-smoothstep(.93,1.08,abs(t)));
      // the lid takes its colour from the skin just under the same eye
      vec2 u=vec2(l.x*.82,eyeB[i].y+13.); u=vec2(u.x*n-u.y*s,u.x*s+u.y*n)+eyeA[i].xy;
      vec3 skin=at(u).rgb*mix(.9,1.02,smoothstep(top,low,l.y));
      c.rgb=mix(c.rgb,skin,inside);
      float lash=1.-smoothstep(2.2,4.4,abs(l.y-lid)); lash*=1.-smoothstep(.95,1.1,abs(t));
      c.rgb=mix(c.rgb,vec3(.10,.065,.055)*c.a,lash*smoothstep(.02,.12,blink));
    }
  }
  o=c;
}`;

export interface FaceRenderer { draw(pose: Pose): void; resize(cssWidth: number): void; dispose(): void }

/** null when this device cannot draw it smoothly; the still picture then simply stays. */
export function createFaceRenderer(canvas: HTMLCanvasElement, image: HTMLImageElement, shape: FaceShape): FaceRenderer | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, failIfMajorPerformanceCaveat: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s); gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('agent motion unavailable:', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const u = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform4fv(u('eyeA'), shape.eyes.flatMap((e) => [e.cx, e.cy, e.half, e.angle]));
  gl.uniform4fv(u('eyeB'), shape.eyes.flatMap((e) => [e.up, e.down, e.irisX, e.irisY]));
  gl.uniform2fv(u('brow'), shape.brows.flat());
  gl.uniform2fv(u('mouth'), shape.mouth.flat());
  const look = u('look'), face = u('face'), blink = u('blink');

  return {
    resize(cssWidth) {
      const w = Math.min(FACE_SIZE.width, Math.round(cssWidth * Math.min(2, window.devicePixelRatio || 1)));
      if (!w || canvas.width === w) return;
      canvas.width = w; canvas.height = Math.round((w * FACE_SIZE.height) / FACE_SIZE.width);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    draw(p) {
      gl.uniform4f(look, p.headX, p.headY, p.eyeX, p.eyeY);
      gl.uniform4f(face, p.roll, p.smile, p.brow, p.breath);
      gl.uniform1f(blink, p.blink);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
