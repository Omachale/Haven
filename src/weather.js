import * as THREE from 'three';
import { CANOPY, P, PAD, R, SHOP, V3, clamp, fbm, ih, lights, mix, mkCanvas, params, renderer, rng, scene, smooth, tex, windU } from './core.js';
import { moths } from './sky.js';
import { MAT } from './textures.js';
import { camera, ortho, viewFocus } from './view.js';
const _focus=new THREE.Vector3();

/* ======================================================================
   Weather: changing wind, GPU rain, splashes, edge drips, wet surfaces
   ====================================================================== */
export const RAIN_LEVELS={Off:0,Moderate:0.55,Heavy:1};
export const weather={amt:0,wet:0,puddle:0,speed:1.5,dir:0.6,vel:new THREE.Vector2(),drift:new THREE.Vector2()};
export const wetU={uTime:windU.uTime,uWet:{value:0},uPuddle:{value:0},uRipple:{value:0},uRainSlope:{value:new THREE.Vector2()},tNoise:{value:null}};
// shelters: [xmin,xmax,zmin,zmax], underside height, top height
export const SHELTERS=[
  {r:[CANOPY.x0-0.15,CANOPY.x1+0.15,CANOPY.z0-0.15,CANOPY.z1+0.15],h:CANOPY.y,top:CANOPY.y+0.66},
  {r:[SHOP.x0,SHOP.x1,SHOP.z0,SHOP.z1],h:PAD.y+SHOP.h,top:PAD.y+SHOP.h-0.12},
  {r:[SHOP.x0-0.3,SHOP.x1+0.3,SHOP.z1,SHOP.z1+1.9],h:PAD.y+3.34,top:PAD.y+3.5},
];
export const f3=(v)=>v.toFixed(3);
export const SHELTER_GLSL=`
uniform vec2 uRainSlope;
float sdR(vec2 q,vec4 r){vec2 c=vec2(r.x+r.y,r.z+r.w)*0.5,h=vec2(r.y-r.x,r.w-r.z)*0.5;vec2 d=abs(q-c)-h;return length(max(d,0.0))+min(max(d.x,d.y),0.0);}
float rectDry(vec3 p,vec4 r,float H){if(p.y>H-0.02)return 0.0;vec2 q=p.xz-uRainSlope*(H-p.y);return (1.0-smoothstep(-0.3,0.2,sdR(q,r)));}
float shelterDry(vec3 p){float d=0.0;
${SHELTERS.map(s=>`  d=max(d,rectDry(p,vec4(${s.r.map(f3).join(',')}),${f3(s.h)}));`).join('\n')}
  return d;}
float surfH(vec2 xz){
${SHELTERS.map(s=>`  if(sdR(xz,vec4(${s.r.map(f3).join(',')}))<0.0) return ${f3(s.top)};`).join('\n')}
  if(sdR(xz,vec4(${[PAD.x0,PAD.x1,PAD.z0,PAD.z1].map(f3).join(',')}))<0.0) return ${f3(PAD.y+0.005)};
  return 0.04;}
bool inSlab(vec3 p){
${SHELTERS.map(s=>`  if(p.y>${f3(s.h-0.05)}&&p.y<${f3(s.top)}&&sdR(p.xz,vec4(${s.r.map(f3).join(',')}))<0.0) return true;`).join('\n')}
  return false;}
`;
// cheap analytic "lights" for rain particles (rain is only really visible where it's lit)
export const NRL=7;
export const rainLightU={uLH:{value:new Array(NRL).fill(99)},uLP:{value:Array.from({length:NRL},()=>new THREE.Vector4())},uLC:{value:Array.from({length:NRL},()=>new THREE.Color())},uAmb:{value:new THREE.Color(0.03,0.038,0.05)}};
export const LIT_GLSL=`
uniform vec4 uLP[${NRL}];uniform vec3 uLC[${NRL}];uniform float uLH[${NRL}];uniform vec3 uAmb;
vec3 litAt(vec3 p){vec3 c=uAmb;for(int i=0;i<${NRL};i++){float f=clamp(1.0-length(p-uLP[i].xyz)/uLP[i].w,0.0,1.0);c+=uLC[i]*f*f*(1.0-smoothstep(uLH[i]-0.1,uLH[i]+0.25,p.y));}return c;}
float h12(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec2 h22(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
`;
export function setupRainLights(){
  const L=rainLightU.uLP.value,C=rainLightU.uLC.value;let i=0;
  const cool=[0.95,1.0,1.1],warm=[1.1,0.95,0.78];
  const H=rainLightU.uLH.value;const put=(x,y,z,r,col,k,g,mh=99)=>{L[i].set(x,y,z,r);C[i].userData={col,k,g};H[i]=mh;i++;};
  put(-4.3,3.0,0,11,cool,4.5,'canopy',CANOPY.y);put(4.3,3.0,0,11,cool,4.5,'canopy',CANOPY.y);
  put(0,2.0,-10.4,6,warm,2.6,'shop',PAD.y+3.4);
  lights.poles.forEach(l=>{const m=l.position.clone().lerp(l.target.position,0.4);put(m.x,m.y,m.z,9,[0.92,0.97,1.08],4,'poles',7.2);});
  put(11.9,5.6,10.4,4,[0.35,0.85,1.0],2,'canopy');
  while(i<NRL)put(0,-100,0,0.001,cool,0,'canopy');
}
export function updateRainLights(){
  const C=rainLightU.uLC.value;
  C.forEach(c=>{const u=c.userData;const g=u.g==='shop'?params.shop:u.g==='poles'?params.poles:params.canopy;c.setRGB(u.col[0]*u.k*g,u.col[1]*u.k*g,u.col[2]*u.k*g);});
  rainLightU.uAmb.value.setRGB(0.05,0.06,0.08).multiplyScalar(params.sky);
}

export let rainMesh,dripMesh,splashMesh;
export const RAIN_MAX=30000,DRIP_MAX=1100,SPLASH_MAX=5000;
export const rainU={uTime:windU.uTime,uRainSlope:wetU.uRainSlope,uCenter:{value:new V3()},uSize:{value:new V3(46,24,46)},uDrift:{value:new THREE.Vector2()},uWindVel:{value:new THREE.Vector2()},
  uSpeed:{value:9.5},uLen:{value:0.03},uWidth:{value:0.015},uAlpha:{value:0.6},uPix:{value:0.002},uOrtho:{value:0},uFog:{value:0.024},uAmt:{value:0},uRate:{value:2.4},...rainLightU};
export function rainVS(drip){return `
attribute vec4 aSeed;${drip?'attribute vec4 aEdge;':''}
uniform float uTime,uSpeed,uLen,uWidth,uAlpha,uPix,uOrtho,uFog;uniform vec3 uCenter,uSize;uniform vec2 uDrift,uWindVel;
varying vec3 vCol;varying float vA;varying vec2 vQ;
${SHELTER_GLSL}${LIT_GLSL}
void main(){
  float spd=uSpeed*(0.85+0.3*aSeed.w);
  vec3 vel=vec3(uWindVel.x,-spd,uWindVel.y);
  vec3 P;
  ${drip?`
  float topY=aEdge.w;float fall=fract(aSeed.y+uTime*spd*0.8/topY)*topY;
  P=vec3(aEdge.x,topY-fall,aEdge.y);float ft=fall/(spd*0.8);
  P.xz+=vec2(aSeed.x-0.5,aSeed.z-0.5)*0.12+uWindVel*ft*0.85;
  vel.y*=0.8;
  `:`
  P.y=uCenter.y+uSize.y*0.5-fract(aSeed.y+uTime*spd/uSize.y)*uSize.y;
  vec2 xz=aSeed.xz*uSize.xz+uDrift;
  P.xz=uCenter.xz+(fract((xz-uCenter.xz)/uSize.xz+0.5)-0.5)*uSize.xz;
  `}
  bool hide=P.y<surfH(P.xz)-0.02&&!(${drip?'true':'false'}&&P.y>0.12);
  ${drip?'hide=P.y<0.1||shelterDry(P)>0.5;':'hide=hide||shelterDry(P)>0.5||inSlab(P)||P.y<0.03;'}
  vec3 T=P-vel*uLen;
  vec4 a=viewMatrix*vec4(P,1.0),b=viewMatrix*vec4(T,1.0);
  vec2 sd2=b.xy-a.xy;vec2 sdir=normalize(sd2+vec2(0.0,1e-4));vec2 perp=vec2(-sdir.y,sdir.x);
  float px=uOrtho>0.5?uPix:uPix*max(-a.z,0.01);
  float w=max(uWidth${drip?'*1.6':''},px*1.1);
  vec3 v=mix(a.xyz,b.xyz,position.y)+vec3(perp*(position.x*w),0.0);
  gl_Position=hide?vec4(2.0,2.0,2.0,1.0):projectionMatrix*vec4(v,1.0);
  float dist=length(P-cameraPosition);
  vA=uAlpha*clamp(uWidth/w,0.5,1.0)*exp(-pow(dist*uFog,2.0))*smoothstep(0.4,2.0,-a.z+uOrtho*10.0)${drip?'*1.4':''};
  vCol=litAt(P);vQ=vec2(position.x*2.0,position.y);
}`;}
export const rainFS=`varying vec3 vCol;varying float vA;varying vec2 vQ;
void main(){float e=1.0-abs(vQ.x);float along=mix(1.0,0.15,vQ.y);gl_FragColor=vec4(vCol*vA*e*e*along,1.0);}`;
export const splashVS=`
attribute vec4 aSeed;uniform float uTime,uRate,uFog;uniform vec3 uCenter,uSize;
varying vec3 vCol;varying float vA,vLife;varying vec2 vQ;
${SHELTER_GLSL}${LIT_GLSL}
void main(){
  float tt=uTime*uRate*(0.8+0.4*aSeed.z)+aSeed.w;float life=fract(tt),cyc=floor(tt);
  vec2 r=h22(aSeed.xy*91.7+cyc*vec2(0.1371,0.2913));
  vec2 xz=uCenter.xz+(r-0.5)*uSize.xz*0.8;
  float h=surfH(xz);vec3 P=vec3(xz.x,h+0.012,xz.y);
  bool hide=shelterDry(P)>0.5;
  float s=mix(0.03,0.22,sqrt(life))*(0.6+0.8*aSeed.z);
  vec3 W=P+vec3(position.x*s,0.0,position.y*s);
  gl_Position=hide?vec4(2.0,2.0,2.0,1.0):projectionMatrix*viewMatrix*vec4(W,1.0);
  vLife=life;vQ=position.xy*2.0;vCol=litAt(P+vec3(0.0,0.3,0.0))+uAmb*2.5;
  vA=exp(-pow(length(P-cameraPosition)*uFog,2.0));
}`;
export const splashFS=`varying vec3 vCol;varying float vA,vLife;varying vec2 vQ;
void main(){float r=length(vQ);if(r>1.0)discard;float ring=smoothstep(0.62,0.86,r)*(1.0-smoothstep(0.86,1.0,r));
  float a=ring*pow(1.0-vLife,2.0)*0.9+(1.0-smoothstep(0.0,0.35,r))*(1.0-smoothstep(0.0,0.15,vLife))*2.0;
  gl_FragColor=vec4(vCol*a*vA*0.8,1.0);}`;

export function quadGeo(){const g=new THREE.InstancedBufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([-0.5,0,0,0.5,0,0,0.5,1,0,-0.5,1,0],3));g.setIndex([0,1,2,0,2,3]);return g;}
export function seedAttr(n){const a=new Float32Array(n*4);for(let i=0;i<a.length;i++)a[i]=rng();return new THREE.InstancedBufferAttribute(a,4);}
export function buildWeather(){
  setupRainLights();
  const blend={transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,fog:false,side:THREE.DoubleSide};
  // rain streaks
  const g=quadGeo();g.setAttribute('aSeed',seedAttr(RAIN_MAX));g.instanceCount=0;
  rainMesh=new THREE.Mesh(g,new THREE.ShaderMaterial({uniforms:rainU,vertexShader:rainVS(false),fragmentShader:rainFS,...blend}));rainMesh.frustumCulled=false;rainMesh.renderOrder=10;scene.add(rainMesh);
  // drips off the canopy edge and the shop awning
  const edges=[];const per=(x0,z0,x1,z1,y,nx,nz,n)=>{for(let i=0;i<n;i++){const t=rng();edges.push(mix(x0,x1,t)+nx*0.14,mix(z0,z1,t)+nz*0.14,0,y);}};
  const {x0,x1,z0,z1}=CANOPY;const cy=CANOPY.y-0.02;
  per(x0-0.15,z1+0.15,x1+0.15,z1+0.15,cy,0,1,300);per(x0-0.15,z0-0.15,x1+0.15,z0-0.15,cy,0,-1,300);
  per(x0-0.15,z0,x0-0.15,z1,cy,-1,0,170);per(x1+0.15,z0,x1+0.15,z1,cy,1,0,170);
  per(SHOP.x0-0.3,SHOP.z1+1.9,SHOP.x1+0.3,SHOP.z1+1.9,PAD.y+3.34,0,1,160);
  const dg=quadGeo();dg.setAttribute('aSeed',seedAttr(edges.length/4));dg.setAttribute('aEdge',new THREE.InstancedBufferAttribute(new Float32Array(edges),4));dg.instanceCount=0;
  dripMesh=new THREE.Mesh(dg,new THREE.ShaderMaterial({uniforms:rainU,vertexShader:rainVS(true),fragmentShader:rainFS,...blend}));dripMesh.frustumCulled=false;dripMesh.renderOrder=10;dripMesh.userData.max=edges.length/4;scene.add(dripMesh);
  // splashes
  const sg=new THREE.InstancedBufferGeometry();sg.setAttribute('position',new THREE.Float32BufferAttribute([-0.5,-0.5,0,0.5,-0.5,0,0.5,0.5,0,-0.5,0.5,0],3));sg.setIndex([0,1,2,0,2,3]);
  sg.setAttribute('aSeed',seedAttr(SPLASH_MAX));sg.instanceCount=0;
  splashMesh=new THREE.Mesh(sg,new THREE.ShaderMaterial({uniforms:rainU,vertexShader:splashVS,fragmentShader:splashFS,...blend,polygonOffset:true,polygonOffsetFactor:-8,polygonOffsetUnits:-8}));
  splashMesh.frustumCulled=false;splashMesh.renderOrder=9;scene.add(splashMesh);
}

/* wet surfaces: darker, glossier, puddles with ripples, dry where sheltered (follows the wind) */
export function puddleNoise(){
  const N=256;const c=mkCanvas(N,N),g=c.getContext('2d'),img=g.createImageData(N,N),d=img.data;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const v=fbm(x/N*4,y/N*4,5,4,4)*0.5+0.5;const i=(y*N+x)*4;d[i]=d[i+1]=d[i+2]=clamp((v-0.5)*1.9+0.5,0,1)*255;d[i+3]=255;}
  g.putImageData(img,0,0);const t=tex(c,{srgb:false});t.anisotropy=1;return t;
}
export function addWet(mat,{puddles=true}={}){
  const prev=mat.onBeforeCompile;   // keep any hook the material already has (e.g. the ground's)
  mat.onBeforeCompile=(sh,r)=>{
    if(prev)prev(sh,r);
    Object.assign(sh.uniforms,wetU);
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWP;')
      .replace('#include <project_vertex>','#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.0)).xyz;');
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vWP;uniform float uWet,uPuddle,uRipple,uTime;uniform sampler2D tNoise;
      ${SHELTER_GLSL}
      float hR(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      vec2 ripple(vec2 xz,float t){vec2 acc=vec2(0.0);vec2 g=xz*2.2;vec2 cell=floor(g);
        for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 c=cell+vec2(float(i),float(j));float h=hR(c);float ph=fract(t*(0.7+h*0.6)+h*7.0);
          vec2 ctr=c+vec2(h,fract(h*13.7));vec2 d=g-ctr;float r=length(d);float R=ph*0.85;float w=(1.0-smoothstep(0.0,0.16,abs(r-R)))*(1.0-ph);acc+=d/(r+1e-3)*sin((r-R)*34.0)*w;}
        return acc*0.4;}`)
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      float wetHere=0.0,pud=0.0;
      if(uWet>0.001){
        wetHere=uWet*(1.0-shelterDry(vWP));
        vec3 wN=normalize((vec4(vNormal,0.0)*viewMatrix).xyz);float up=smoothstep(0.8,0.95,abs(wN.y));
        ${puddles?`float nz=texture2D(tNoise,vWP.xz/13.0).r*0.75+texture2D(tNoise,vWP.xz/4.1+0.37).r*0.25;
        float th=1.0-uPuddle*0.3;pud=smoothstep(th,th+0.09,nz)*up*wetHere;`:''}
        roughnessFactor=mix(roughnessFactor,roughnessFactor*0.38+0.05,wetHere*mix(0.5,1.0,up));
        roughnessFactor=mix(roughnessFactor,0.025,pud);
        diffuseColor.rgb*=mix(1.0,0.68,wetHere);diffuseColor.rgb*=mix(1.0,0.72,pud);
      }`)
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      if(pud>0.01){vec3 nU=normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);vec2 rp=uRipple>0.0?ripple(vWP.xz,uTime)*uRipple:vec2(0.0);
        vec3 nP=normalize(nU+(viewMatrix*vec4(rp.x,0.0,rp.y,0.0)).xyz);normal=normalize(mix(normal,nP,pud));}`);
  };
  mat.customProgramCacheKey=()=>'wet'+(puddles?1:0);
}
export function setupWetMaterials(){
  wetU.tNoise.value=puddleNoise();
  [MAT.concrete,MAT.asphalt,MAT.roof,MAT.ground,MAT.paintWhite,MAT.paintYellowDecal].forEach(m=>addWet(m,{puddles:true}));
  [MAT.kerb,MAT.asphaltChunk,MAT.deck,MAT.render,MAT.rust,MAT.paintYellow,MAT.wood,MAT.bark].forEach(m=>m&&addWet(m,{puddles:false}));
}

/* wind: slowly wandering direction, layered gusts and occasional strong bursts */
export function updateWeather(dt,t,snap=false){
  const target=RAIN_LEVELS[params.rain]??0;
  const k=snap?1:Math.min(1,dt*0.35);
  weather.amt+=(target-weather.amt)*k;
  const wetT=target>0?0.75+0.25*target:0;
  weather.wet+=snap?(wetT-weather.wet):(wetT-weather.wet)*Math.min(1,dt*(wetT>weather.wet?0.06:0.012));
  weather.puddle+=snap?(target-weather.puddle):(target-weather.puddle)*Math.min(1,dt*(target>weather.puddle?0.03:0.01));
  // wind
  const base=(1.3+2.9*weather.amt)*params.wind;
  let sp=base,dir=params.windDir*Math.PI/180;
  if(params.autoWind){
    const g=0.62+0.22*Math.sin(t*0.21)+0.14*Math.sin(t*0.53+1.3)+0.1*Math.sin(t*1.37+0.4);
    const cyc=t/14,id=Math.floor(cyc),ph=cyc-id;const burst=ih(id,7)>0.45?smooth(0,0.12,ph)*smooth(0.5,0.22,ph):0;
    sp=base*(g+burst*0.95);
    dir+=0.75*Math.sin(t*0.019)+0.3*Math.sin(t*0.067+2.0)+burst*0.25*Math.sin(id);
  }
  weather.speed+=snap?(sp-weather.speed):(sp-weather.speed)*Math.min(1,dt*1.8);
  weather.dir+=snap?(dir-weather.dir):(dir-weather.dir)*Math.min(1,dt*0.8);
  weather.vel.set(Math.cos(weather.dir),Math.sin(weather.dir)).multiplyScalar(weather.speed);
  weather.drift.addScaledVector(weather.vel,dt);
  // vegetation
  windU.uWindDir.value.set(Math.cos(weather.dir),0,Math.sin(weather.dir));
  windU.uWind.value=0.25+weather.speed*0.42;
  // rain uniforms
  const spd=rainU.uSpeed.value=9+1.5*weather.amt;
  wetU.uRainSlope.value.copy(weather.vel).multiplyScalar(1/spd);
  rainU.uWindVel.value.copy(weather.vel);rainU.uDrift.value.copy(weather.drift);
  viewFocus(_focus);rainU.uCenter.value.set(_focus.x,_focus.y+6,_focus.z);
  rainU.uFog.value=scene.fog.density;rainU.uOrtho.value=camera.isOrthographicCamera?1:0;
  const hPx=renderer.domElement.height;
  rainU.uPix.value=camera.isOrthographicCamera?(ortho.top-ortho.bottom)/ortho.zoom/hPx:2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/hPx;
  const iso=camera.isOrthographicCamera;
  rainU.uAlpha.value=(0.7+0.3*weather.amt)*(iso?1.6:1);rainU.uLen.value=iso?0.055:0.03;
  rainLightU.uAmb.value.setRGB(0.05,0.06,0.08).multiplyScalar(params.sky*(iso?2.4:1));
  const a=weather.amt<0.01?0:weather.amt;
  rainMesh.geometry.instanceCount=Math.round(RAIN_MAX*a);
  dripMesh.geometry.instanceCount=Math.round(dripMesh.userData.max*Math.min(1,a*1.3));
  splashMesh.geometry.instanceCount=Math.round(SPLASH_MAX*a);
  rainMesh.visible=dripMesh.visible=splashMesh.visible=a>0;
  wetU.uWet.value=weather.wet;wetU.uPuddle.value=weather.puddle*weather.wet;wetU.uRipple.value=weather.amt;
  scene.environmentIntensity=params.envIntensity*(1+0.6*weather.wet);
  moths.visible=weather.amt<0.2;
}
export function windLabel(){const d=((weather.dir*180/Math.PI+180)%360+360)%360;const names=['E','SE','S','SW','W','NW','N','NE'];return `${weather.speed.toFixed(1)} m/s ${names[Math.round(d/45)%8]}`;}

