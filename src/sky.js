import * as THREE from 'three';
import { CANOPY, FOG_COL, PAD, R, lights, mix, mkCanvas, rng, scene, tex, world } from './core.js';

/* ======================================================================
   Moths around the station lights
   ====================================================================== */
export let moths=null,mothData=[];
export function buildSky(){
  // moths around the lights
  const N=36;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(N*3),3));
  const c=mkCanvas(32,32),cg=c.getContext('2d');const gr=cg.createRadialGradient(16,16,0,16,16,16);gr.addColorStop(0,'rgba(255,250,235,1)');gr.addColorStop(0.4,'rgba(255,240,210,0.5)');gr.addColorStop(1,'rgba(255,240,210,0)');cg.fillStyle=gr;cg.fillRect(0,0,32,32);
  moths=new THREE.Points(g,new THREE.PointsMaterial({size:0.07,map:tex(c,{wrap:false}),color:new THREE.Color(1.6,1.5,1.3),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  moths.frustumCulled=false;world.add(moths);
  const centres=[[-4.3,CANOPY.y-0.5,0],[4.3,CANOPY.y-0.5,0],[0,CANOPY.y-0.4,3.4],[11.9,6.0,9.6],[-12.9+0.6,7.0,11.4+0.9],[0,PAD.y+3.0,-11.0]];
  for(let i=0;i<N;i++){const cc=centres[i%centres.length];mothData.push({c:cc,r:R(0.2,1.3),s:R(0.8,2.6)*(rng()<0.5?-1:1),ph:R(0,6.28),y:R(0.1,0.7),wob:R(2,6)});}
}
export function updateMoths(t){const a=moths.geometry.attributes.position;mothData.forEach((m,i)=>{const ang=t*m.s+m.ph;a.setXYZ(i,m.c[0]+Math.cos(ang)*m.r+Math.sin(t*m.wob+i)*0.08,m.c[1]-m.y+Math.sin(t*m.wob*0.7+m.ph)*0.25,m.c[2]+Math.sin(ang*1.3)*m.r);});a.needsUpdate=true;}

