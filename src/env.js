import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { params, renderer, scene, world } from './core.js';
import { moths } from './sky.js';

/* ======================================================================
   Environment reflections (captured once from the forecourt)
   ====================================================================== */
export function buildEnv(){
  const pm=new THREE.PMREMGenerator(renderer);
  const prevBg=scene.background;
  moths.visible=false;
  world.position.set(-0,-1.7,-3.0); // capture from 1.7 m above the forecourt, between the islands
  const rt=pm.fromScene(scene,0.02,0.1,500);
  world.position.set(0,0,0);moths.visible=true;scene.background=prevBg;
  scene.environment=rt.texture;scene.environmentIntensity=params.envIntensity;pm.dispose();
}

/* ======================================================================
   Merge static meshes that share a material (cuts draw calls a lot)
   ====================================================================== */
export function mergeStatic(){
  world.updateMatrixWorld(true);
  const groups=new Map();
  world.traverse(o=>{
    if(!o.isMesh||o.isInstancedMesh||Array.isArray(o.material))return;
    if(o.customDepthMaterial||o.geometry.attributes.aFlex||o.geometry.attributes.color)return;
    if(o.material.transparent||o.renderOrder)return;
    const g=o.geometry;if(!g.attributes.uv||!g.attributes.normal)return;
    const key=o.material.uuid+'|'+o.castShadow+'|'+o.receiveShadow;
    let a=groups.get(key);if(!a){a=[];groups.set(key,a);}a.push(o);
  });
  let before=0,after=0;
  for(const arr of groups.values()){before+=arr.length;if(arr.length<2){after++;continue;}
    const geos=arr.map(o=>{const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
      for(const n of Object.keys(g.attributes))if(n!=='position'&&n!=='normal'&&n!=='uv')g.deleteAttribute(n);
      for(const n of Object.keys(g.morphAttributes))delete g.morphAttributes[n];
      g.applyMatrix4(o.matrixWorld);g.clearGroups();return g;});
    const merged=mergeGeometries(geos,false);if(!merged){after+=arr.length;continue;}
    const m=new THREE.Mesh(merged,arr[0].material);m.castShadow=arr[0].castShadow;m.receiveShadow=arr[0].receiveShadow;world.add(m);
    arr.forEach(o=>o.parent.remove(o));after++;}
  console.log(`mergeStatic: ${before} meshes -> ${after}`);
}

