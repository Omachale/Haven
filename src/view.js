import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { V3, canvasEl } from './core.js';
import { renderPass } from './post.js';

export const persp=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,0.1,600);
persp.position.set(23,13.5,28);
export const ORTHO_H=34;
export const ortho=new THREE.OrthographicCamera(-1,1,1,-1,-200,600);
export function sizeOrtho(){const a=innerWidth/innerHeight;ortho.left=-ORTHO_H*a/2;ortho.right=ORTHO_H*a/2;ortho.top=ORTHO_H/2;ortho.bottom=-ORTHO_H/2;ortho.updateProjectionMatrix();}
sizeOrtho();
export let camera=persp;

export const controlsP=new OrbitControls(persp,canvasEl);controlsP.target.set(0,1.5,-2.5);controlsP.enableDamping=true;controlsP.dampingFactor=0.08;controlsP.maxPolarAngle=Math.PI*0.495;controlsP.minDistance=1;controlsP.maxDistance=160;
export const controlsO=new OrbitControls(ortho,canvasEl);controlsO.enableDamping=true;controlsO.dampingFactor=0.08;controlsO.enabled=false;controlsO.minZoom=0.4;controlsO.maxZoom=6;controlsO.maxPolarAngle=Math.PI*0.49;
controlsP.update();
export let controls=controlsP;

export function setIso(on){
  if(on){
    const tgt=controlsP.target.clone();tgt.y=0;
    const yaw=THREE.MathUtils.degToRad(40), pitch=THREE.MathUtils.degToRad(35.264);
    const dir=new V3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    ortho.position.copy(tgt).addScaledVector(dir,42);controlsO.target.copy(tgt);ortho.zoom=1;ortho.updateProjectionMatrix();
    controlsO.update();camera=ortho;controls=controlsO;controlsP.enabled=false;controlsO.enabled=true;
  }else{camera=persp;controls=controlsP;controlsO.enabled=false;controlsP.enabled=true;}
  renderPass.camera=camera;
}

