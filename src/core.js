import * as THREE from 'three';

export const TEST = new URLSearchParams(location.search).has('test');
export const V3 = THREE.Vector3;

/* ======================================================================
   Utilities: RNG, noise, canvas textures
   ====================================================================== */
export function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
export let rng = mulberry32(20261214);
export const R = (a=0,b=1)=>a+(b-a)*rng();
export const clamp=(v,a,b)=>v<a?a:v>b?b:v;
export const smooth=(e0,e1,x)=>{const t=clamp((x-e0)/(e1-e0),0,1);return t*t*(3-2*t);};
export const mix=(a,b,t)=>a+(b-a)*t;

export const P=new Uint16Array(512), G=new Float32Array(512);
(()=>{const r=mulberry32(7);const p=new Uint16Array(256);for(let i=0;i<256;i++)p[i]=i;for(let i=255;i>0;i--){const j=(r()*(i+1))|0;const t=p[i];p[i]=p[j];p[j]=t;}for(let i=0;i<512;i++){P[i]=p[i&255];G[i]=r()*2-1;}})();
export function vn(x,y,px=256,py=256){
  const xi=Math.floor(x), yi=Math.floor(y); const xf=x-xi, yf=y-yi;
  let x0=xi%px; if(x0<0)x0+=px; let y0=yi%py; if(y0<0)y0+=py;
  const x1=(x0+1)%px, y1=(y0+1)%py;
  const u=xf*xf*(3-2*xf), v=yf*yf*(3-2*yf);
  const a=G[P[P[x0&255]+(y0&255)]], b=G[P[P[x1&255]+(y0&255)]], c=G[P[P[x0&255]+(y1&255)]], d=G[P[P[x1&255]+(y1&255)]];
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
}
export function fbm(x,y,oct=4,px=256,py=256){let s=0,a=0.5,n=0;for(let i=0;i<oct;i++){s+=a*vn(x,y,px,py);n+=a;x*=2;y*=2;px*=2;py*=2;a*=0.5;}return s/n;}
export function ih(x,y){let h=(Math.imul(x|0,374761393)+Math.imul(y|0,668265263))|0;h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return (h>>>0)/4294967296;}
export function vor(x,y){const xi=Math.floor(x),yi=Math.floor(y);let f1=9,f2=9;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const cx=xi+i,cy=yi+j;const dx=cx+ih(cx,cy)-x,dy=cy+ih(cy+917,cx-311)-y;const d=dx*dx+dy*dy;if(d<f1){f2=f1;f1=d;}else if(d<f2)f2=d;}return Math.sqrt(f2)-Math.sqrt(f1);}

export function mkCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
export let MAX_ANISO=8;
export function tex(c,{srgb=true,repeat=[1,1],wrap=true}={}){
  const t=new THREE.CanvasTexture(c);
  if(srgb)t.colorSpace=THREE.SRGBColorSpace;
  if(wrap){t.wrapS=t.wrapT=THREE.RepeatWrapping;}
  t.repeat.set(repeat[0],repeat[1]); t.anisotropy=MAX_ANISO; return t;
}
export function normalFromHeight(hm,w,h,strength,wrap=true){
  const c=mkCanvas(w,h),g=c.getContext('2d'),img=g.createImageData(w,h),d=img.data;
  for(let y=0;y<h;y++){for(let x=0;x<w;x++){
    let xl=x-1,xr=x+1,yu=y-1,yd=y+1;
    if(wrap){xl=(xl+w)%w;xr%=w;yu=(yu+h)%h;yd%=h;}else{xl=Math.max(xl,0);xr=Math.min(xr,w-1);yu=Math.max(yu,0);yd=Math.min(yd,h-1);}
    const dx=(hm[y*w+xr]-hm[y*w+xl])*strength, dy=(hm[yd*w+x]-hm[yu*w+x])*strength;
    let nx=-dx,ny=dy,nz=1;const l=Math.hypot(nx,ny,nz);nx/=l;ny/=l;nz/=l;
    const i=(y*w+x)*4;d[i]=(nx*.5+.5)*255;d[i+1]=(ny*.5+.5)*255;d[i+2]=(nz*.5+.5)*255;d[i+3]=255;
  }}
  g.putImageData(img,0,0);return c;
}
// Generic per-pixel texture generator: fn(u,v,x,y) -> [r,g,b,height,rough,alpha]
export function genTex(w,h,fn,{normalStrength=2,wrap=true,alpha=false}={}){
  const cc=mkCanvas(w,h),gc=cc.getContext('2d'),ic=gc.createImageData(w,h),dc=ic.data;
  const rc=mkCanvas(w,h),gr=rc.getContext('2d'),ir=gr.createImageData(w,h),dr=ir.data;
  const hm=new Float32Array(w*h);const out=[0,0,0,0,0.8,1];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    out[3]=0;out[4]=0.8;out[5]=1;fn((x+.5)/w,(y+.5)/h,x,y,out);
    const i=(y*w+x)*4;
    dc[i]=clamp(out[0],0,1)*255;dc[i+1]=clamp(out[1],0,1)*255;dc[i+2]=clamp(out[2],0,1)*255;dc[i+3]=alpha?clamp(out[5],0,1)*255:255;
    const r=clamp(out[4],0,1)*255;dr[i]=r;dr[i+1]=r;dr[i+2]=r;dr[i+3]=255;
    hm[y*w+x]=out[3];
  }
  gc.putImageData(ic,0,0);gr.putImageData(ir,0,0);
  return {color:cc,rough:rc,normal:normalFromHeight(hm,w,h,normalStrength,wrap),height:hm};
}
export const toLin=(c)=>Math.pow(c,2.2);
export const yieldFrame=()=>new Promise(r=>requestAnimationFrame(()=>r()));
export async function progress(msg,frac){document.getElementById('loadmsg').textContent=msg;document.getElementById('loadbar').style.width=(frac*100)+'%';await yieldFrame();}

/* ======================================================================
   Renderer, scene, cameras
   ====================================================================== */
export const canvasEl=document.getElementById('c');
export const renderer=new THREE.WebGLRenderer({canvas:canvasEl,antialias:false,powerPreference:'high-performance',preserveDrawingBuffer:TEST});
export const params={
  renderScale: Math.min(devicePixelRatio,1), autoRes:true, maxScale: Math.min(devicePixelRatio,1),
  exposure:1.0, bloomOn:true, rain:'Moderate', autoWind:true, windDir:30, bloomStrength:0.4, bloomRadius:0.45, bloomThreshold:1.1,
  fogDensity:0.024, canopy:1.0, shop:1.0, poles:1.0, sky:1.0, wind:1.0, grain:0.04, vignette:0.38, envIntensity:0.6,
};
renderer.setPixelRatio(params.renderScale);
renderer.setSize(innerWidth,innerHeight);
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=params.exposure;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.info.autoReset=false;
renderer.shadowMap.autoUpdate=false; // scene is static: shadows are baked once at start
MAX_ANISO=renderer.capabilities.getMaxAnisotropy();

export const scene=new THREE.Scene();
export const FOG_COL=new THREE.Color(0x10161f);
scene.fog=new THREE.FogExp2(FOG_COL,params.fogDensity);
scene.background=FOG_COL.clone();
export const world=new THREE.Group();scene.add(world);


/* ======================================================================
   Wind (shared vertex animation for vegetation)
   ====================================================================== */
export const windU={uTime:{value:0},uWind:{value:1},uWindDir:{value:new THREE.Vector3(1,0,0.45).normalize()}};
export function addWind(mat,{amp=0.2,freq=1,flutter=0}={}){
  mat.onBeforeCompile=(sh)=>{
    sh.uniforms.uTime=windU.uTime;sh.uniforms.uWind=windU.uWind;sh.uniforms.uWindDir=windU.uWindDir;
    sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
      attribute float aFlex; uniform float uTime; uniform float uWind; uniform vec3 uWindDir;`)
    .replace('#include <begin_vertex>',`#include <begin_vertex>
      {
        vec3 wdir=uWindDir;
        #ifdef USE_INSTANCING
          mat3 im=mat3(instanceMatrix); float s2=max(dot(im[0],im[0]),1e-5);
          vec3 base=instanceMatrix[3].xyz + im*position;
        #else
          vec3 base=(modelMatrix*vec4(position,1.0)).xyz;
        #endif
        float ph=base.x*0.21+base.z*0.17;
        float gust=0.55+0.45*sin(dot(base.xz,wdir.xz)*0.13-uTime*1.1);
        float s=(sin(uTime*${(1.6*freq).toFixed(3)}+ph)*0.65+sin(uTime*${(2.9*freq).toFixed(3)}+ph*2.3)*0.35)*gust;
        float fl=sin(uTime*7.3+base.x*3.1+base.y*2.7+base.z*2.3)*${flutter.toFixed(4)};
        vec3 disp=(wdir*(s*0.7+0.35*gust)*${amp.toFixed(4)}+vec3(fl*0.5,fl,fl*0.4))*aFlex*uWind;
        #ifdef USE_INSTANCING
          disp=transpose(im)*disp/s2;
        #endif
        transformed+=disp;
      }`);
  };
  mat.customProgramCacheKey=()=>`wind_${amp}_${freq}_${flutter}`;
  return mat;
}

/* ======================================================================
   Layout constants (metres). Road runs along X in front (+Z) of station.
   ====================================================================== */
export const PAD={x0:-13.3,x1:13.3,z0:-21.5,z1:12.1,y:0.09};
export const ROAD={X0:-40,X1:40,Z0:12,Z1:22,W:4096,H:512};
export const SHOP={x0:-9,x1:9,z0:-19,z1:-12,h:4.6};
export const CANOPY={x0:-9.7,x1:9.7,z0:-5.1,z1:5.1,y:5.05};
export const ISLANDS=[-4.3,4.3];
export const potholes=[{x:-8.5,z:15.2,r:0.55},{x:3.2,z:18.5,r:0.85},{x:14,z:14.7,r:0.42},{x:-21,z:17.8,r:1.05},{x:24,z:19.2,r:0.6},{x:-31,z:15,r:0.75},{x:8.7,z:15.9,r:0.36},{x:-14.5,z:19.6,r:0.5},{x:30,z:16.4,r:0.9},{x:-2.5,z:14.3,r:0.3}];
export const breaks=[{x:-4.5,z:20.1,r:1.7},{x:19.5,z:13.7,r:1.25},{x:-27,z:20.4,r:2.2},{x:34,z:20.6,r:1.8}];


/* ======================================================================
   Geometry helpers
   ====================================================================== */
export function mesh(geo,mat,{cast=true,receive=true,parent=world}={}){const m=new THREE.Mesh(geo,mat);m.castShadow=cast;m.receiveShadow=receive;parent.add(m);return m;}
export function box(w,h,d,mat,x,y,z,opt={}){const m=mesh(new THREE.BoxGeometry(w,h,d),mat,opt);m.position.set(x,y,z);return m;}
export function cyl(rt,rb,h,mat,x,y,z,seg=16,opt={}){const m=mesh(new THREE.CylinderGeometry(rt,rb,h,seg),mat,opt);m.position.set(x,y,z);return m;}
export function worldUV(geo,tile,axis='xz'){const p=geo.attributes.position,uv=geo.attributes.uv;for(let i=0;i<p.count;i++){const a=axis==='xz'?p.getX(i):p.getX(i),b=axis==='xz'?-p.getZ(i):p.getY(i);uv.setXY(i,a/tile,b/tile);}uv.needsUpdate=true;return geo;}
export function planeXZ(x0,x1,z0,z1,y,mat,tile=4,opt={}){const g=new THREE.PlaneGeometry(x1-x0,z1-z0);g.rotateX(-Math.PI/2);g.translate((x0+x1)/2,y,(z0+z1)/2);worldUV(g,tile);return mesh(g,mat,{cast:false,...opt});}
export function cylBetween(a,b,r0,r1,seg=6){const dir=new V3().subVectors(b,a);const len=dir.length();const g=new THREE.CylinderGeometry(r1,r0,len,seg,1,true);g.translate(0,len/2,0);
  const uv=g.attributes.uv;const ru=Math.max(1,Math.round((r0+r1)*Math.PI/0.35));for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*ru,uv.getY(i)*len/1.2);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0,1,0),dir.normalize()));g.translate(a.x,a.y,a.z);return g;}
export function contactShadow(x,z,w,d,strength=0.6,rot=0){
  const c=mkCanvas(128,128),g=c.getContext('2d');const gr=g.createRadialGradient(64,64,4,64,64,62);gr.addColorStop(0,`rgba(0,0,0,${strength})`);gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,128,128);
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({map:tex(c,{wrap:false}),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}));
  m.rotation.x=-Math.PI/2;m.rotation.z=rot;m.position.set(x,PAD.y+0.006,z);m.renderOrder=2;world.add(m);return m;
}
export function lightPool(x,y,z,w,d,color,strength=0.5,rot=0){
  const c=mkCanvas(128,128),g=c.getContext('2d');const gr=g.createRadialGradient(64,64,0,64,64,64);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(0.35,'rgba(255,255,255,0.45)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128);
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({map:tex(c,{wrap:false}),color:new THREE.Color(color).multiplyScalar(strength),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-6,polygonOffsetUnits:-6}));
  m.rotation.x=-Math.PI/2;m.rotation.z=rot;m.position.set(x,y,z);m.renderOrder=3;world.add(m);m.userData.base=strength;m.userData.col=new THREE.Color(color);pools.push(m);return m;
}
export const pools=[];
// growing buffers for custom vegetation geometry
export function GeoBuf(){return {pos:[],nor:[],uv:[],col:[],flex:[],idx:[]};}
export function bufToGeo(b){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(b.pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(b.nor,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(b.uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(b.col,3));g.setAttribute('aFlex',new THREE.Float32BufferAttribute(b.flex,1));g.setIndex(b.idx);return g;}


export const lights={canopy:[],shop:[],poles:[],misc:[]};
export const emissives={canopy:[],shop:[]};
