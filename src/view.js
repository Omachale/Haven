import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { V3, canvasEl, CANOPY, clamp } from './core.js';
import { renderPass } from './post.js';

/* ======================================================================
   Cameras & view modes
   - Free: orbit camera for building/inspecting
   - Iso:  orthographic game-style view
   - Roof: the player's lookout on the canopy roof, mouse-look + zoom;
           binoculars (B) narrow the view to ~6 degrees with a mask
   ====================================================================== */
export const persp=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,0.1,600);
persp.position.set(23,13.5,28);
export const ORTHO_H=34;
export const ortho=new THREE.OrthographicCamera(-1,1,1,-1,-200,600);
export function sizeOrtho(){const a=innerWidth/innerHeight;ortho.left=-ORTHO_H*a/2;ortho.right=ORTHO_H*a/2;ortho.top=ORTHO_H/2;ortho.bottom=-ORTHO_H/2;ortho.updateProjectionMatrix();}
sizeOrtho();
export const roofCam=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,0.1,600);
export const ROOF={y:CANOPY.y+0.66+1.65, x0:CANOPY.x0+0.5, x1:CANOPY.x1-0.5, z0:CANOPY.z0+0.5, z1:CANOPY.z1-0.5};
export const roof={yaw:0,pitch:0.02,fov:60,targetFov:60,binoc:false};
roofCam.position.set(0,ROOF.y,CANOPY.z0+0.8);
export let camera=persp;
export let viewMode='Free';

export const controlsP=new OrbitControls(persp,canvasEl);controlsP.target.set(0,1.5,-2.5);controlsP.enableDamping=true;controlsP.dampingFactor=0.08;controlsP.maxPolarAngle=Math.PI*0.495;controlsP.minDistance=1;controlsP.maxDistance=400;
export const controlsO=new OrbitControls(ortho,canvasEl);controlsO.enableDamping=true;controlsO.dampingFactor=0.08;controlsO.enabled=false;controlsO.minZoom=0.4;controlsO.maxZoom=6;controlsO.maxPolarAngle=Math.PI*0.49;
controlsP.update();
export let controls=controlsP;

// binocular mask overlay: two eyepieces, slightly overlapping. A real SVG <mask>
// (white = black overlay shows, black circles = cut-outs) so the overlap stays clear
// (the old even-odd path painted the overlap black). Soft inner edge via blur.
const mask=document.createElementNS('http://www.w3.org/2000/svg','svg');
mask.setAttribute('style','position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none;z-index:4');
mask.innerHTML=`<defs><filter id="binoSoft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="6"/></filter>
  <mask id="binoMask" maskUnits="userSpaceOnUse"><rect id="binoR" fill="#fff"/><g filter="url(#binoSoft)"><circle id="binoA" fill="#000"/><circle id="binoB" fill="#000"/></g></mask></defs>
  <rect id="binoFill" fill="#000" mask="url(#binoMask)"/>`;
document.body.appendChild(mask);
function drawMask(){const w=innerWidth,h=innerHeight,o0=0.80,r=Math.min(h*0.48,w*0.49/(1+o0)),cx=w/2,cy=h/2,o=r*o0;
  for(const id of ['binoR','binoFill']){const e=mask.querySelector('#'+id);e.setAttribute('x',0);e.setAttribute('y',0);e.setAttribute('width',w);e.setAttribute('height',h);}
  const set=(id,x)=>{const c=mask.querySelector('#'+id);c.setAttribute('cx',x);c.setAttribute('cy',cy);c.setAttribute('r',r);};
  set('binoA',cx-o);set('binoB',cx+o);
  mask.setAttribute('viewBox',`0 0 ${w} ${h}`);}
drawMask();addEventListener('resize',drawMask);

export function setView(mode){
  viewMode=mode;
  controlsP.enabled=controlsO.enabled=false;
  if(mode==='Iso'){
    const tgt=controlsP.target.clone();tgt.y=0;
    if(Math.hypot(tgt.x,tgt.z)>60)tgt.set(0,0,-2.5);
    const yaw=THREE.MathUtils.degToRad(40), pitch=THREE.MathUtils.degToRad(35.264);
    const dir=new V3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    ortho.position.copy(tgt).addScaledVector(dir,42);controlsO.target.copy(tgt);ortho.zoom=1;ortho.updateProjectionMatrix();
    controlsO.update();camera=ortho;controls=controlsO;controlsO.enabled=true;
  }else if(mode==='Roof'){
    camera=roofCam;controls=null;
  }else{camera=persp;controls=controlsP;controlsP.enabled=true;}
  if(renderPass)renderPass.camera=camera;
  updateRoof(0);
}
export function setIso(on){setView(on?'Iso':'Free');}

// roof mouse-look
let drag=null;
canvasEl.addEventListener('pointerdown',e=>{if(viewMode!=='Roof')return;drag={x:e.clientX,y:e.clientY};canvasEl.setPointerCapture(e.pointerId);});
canvasEl.addEventListener('pointermove',e=>{if(!drag)return;const k=THREE.MathUtils.degToRad(roof.fov)/innerHeight;
  roof.yaw+=(e.clientX-drag.x)*k;roof.pitch=clamp(roof.pitch-(e.clientY-drag.y)*k,-1.2,1.2);drag={x:e.clientX,y:e.clientY};});
canvasEl.addEventListener('pointerup',()=>{drag=null;});
canvasEl.addEventListener('wheel',e=>{if(viewMode!=='Roof')return;e.preventDefault();roof.binoc=false;roof.targetFov=clamp(roof.targetFov*Math.pow(1.0015,e.deltaY),2.5,75);},{passive:false});
export function toggleBinoculars(){if(viewMode!=='Roof')setView('Roof');roof.binoc=!roof.binoc;roof.targetFov=roof.binoc?6:60;}

export function updateRoof(dt,keys={}){
  if(viewMode!=='Roof'){mask.style.display='none';return;}
  roof.fov+= (roof.targetFov-roof.fov)*Math.min(1,dt*10||1);
  // walk around the canopy roof with WASD (yaw-relative), clamped to the roof
  const sp=2.2*dt,f=new V3(Math.sin(roof.yaw),0,-Math.cos(roof.yaw)),r=new V3(Math.cos(roof.yaw),0,Math.sin(roof.yaw));
  const p=roofCam.position;
  if(keys.KeyW)p.addScaledVector(f,sp);if(keys.KeyS)p.addScaledVector(f,-sp);if(keys.KeyD)p.addScaledVector(r,sp);if(keys.KeyA)p.addScaledVector(r,-sp);
  p.x=clamp(p.x,ROOF.x0,ROOF.x1);p.z=clamp(p.z,ROOF.z0,ROOF.z1);p.y=ROOF.y;
  roofCam.fov=roof.fov;roofCam.aspect=innerWidth/innerHeight;roofCam.updateProjectionMatrix();
  roofCam.rotation.set(0,0,0);roofCam.rotateY(-roof.yaw);roofCam.rotateX(roof.pitch);
  mask.style.display=roof.fov<14?'block':'none';
}
// where the rain volume etc. should centre
export function viewFocus(out){
  if(viewMode==='Roof'){const f=new V3();roofCam.getWorldDirection(f);return out.copy(roofCam.position).addScaledVector(f,Math.min(18,0.6*20*60/roof.fov));}
  return out.copy(controls.target);
}
