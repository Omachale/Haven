import * as THREE from 'three';
import { CANOPY, FOG_COL, PAD, R, lights, mix, mkCanvas, rng, scene, tex, world } from './core.js';

/* ======================================================================
   Sky, ambient, moths
   ====================================================================== */
export let skyMat=null,moths=null,mothData=[];
export function buildSky(){
  skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,uniforms:{uTime:{value:0},uTop:{value:new THREE.Color(0x020306)},uHor:{value:FOG_COL.clone()},uSky:{value:1}},
    vertexShader:`varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec3 vP;uniform vec3 uTop;uniform vec3 uHor;uniform float uTime;uniform float uSky;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<3;i++){s+=a*n(p);p*=2.03;a*=.5;}return s;}
      void main(){float y=max(vP.y,0.);vec3 c=mix(uHor,uTop,pow(y,0.45));
        vec2 uv=vP.xz/(vP.y+0.25)*1.6+vec2(uTime*0.004,uTime*0.002);float cl=smoothstep(0.35,0.8,fb(uv));
        c+=vec3(0.025,0.03,0.04)*cl*smoothstep(0.0,0.4,y)*uSky;gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`});
  const sky=new THREE.Mesh(new THREE.SphereGeometry(450,32,16),skyMat);sky.frustumCulled=false;scene.add(sky);
  const hemi=new THREE.HemisphereLight(0x3a4e6a,0x0d0c0a,1.5);world.add(hemi);lights.misc.push(hemi);
  const moon=new THREE.DirectionalLight(0x8ea6d6,0.5);moon.position.set(-40,60,-30);world.add(moon);lights.misc.push(moon);
  // moths around the lights
  const N=36;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(N*3),3));
  const c=mkCanvas(32,32),cg=c.getContext('2d');const gr=cg.createRadialGradient(16,16,0,16,16,16);gr.addColorStop(0,'rgba(255,250,235,1)');gr.addColorStop(0.4,'rgba(255,240,210,0.5)');gr.addColorStop(1,'rgba(255,240,210,0)');cg.fillStyle=gr;cg.fillRect(0,0,32,32);
  moths=new THREE.Points(g,new THREE.PointsMaterial({size:0.07,map:tex(c,{wrap:false}),color:new THREE.Color(1.6,1.5,1.3),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  moths.frustumCulled=false;world.add(moths);
  const centres=[[-4.3,CANOPY.y-0.5,0],[4.3,CANOPY.y-0.5,0],[0,CANOPY.y-0.4,3.4],[11.9,6.0,9.6],[-12.9+0.6,7.0,11.4+0.9],[0,PAD.y+3.0,-11.0]];
  for(let i=0;i<N;i++){const cc=centres[i%centres.length];mothData.push({c:cc,r:R(0.2,1.3),s:R(0.8,2.6)*(rng()<0.5?-1:1),ph:R(0,6.28),y:R(0.1,0.7),wob:R(2,6)});}
}
export function updateMoths(t){const a=moths.geometry.attributes.position;mothData.forEach((m,i)=>{const ang=t*m.s+m.ph;a.setXYZ(i,m.c[0]+Math.cos(ang)*m.r+Math.sin(t*m.wob+i)*0.08,m.c[1]-m.y+Math.sin(t*m.wob*0.7+m.ph)*0.25,m.c[2]+Math.sin(ang*1.3)*m.r);});a.needsUpdate=true;}

