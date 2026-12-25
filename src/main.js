import * as THREE from 'three';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { R, TEST, V3, emissives, lights, params, pools, progress, renderer, scene, windU, world } from './core.js';
import { mergeStatic } from './env.js';
import { atmo, buildAtmosphere, farCam, farScene, recaptureEnv, skyMat, syncFarCam, updateAtmosphere } from './atmosphere.js';
import { buildWorld, updateWorld } from './world/world.js';
import { summonInView } from './world/creatures.js';
const CANOPY_Z0=-5.1;
import { bloomPass, buildPost, composer, finalPass, renderPass } from './post.js';
import { buildSky, updateMoths } from './sky.js';
import { buildCanopy, buildDerelict, buildGround, buildPumps, buildRoad, buildShop, buildSigns } from './station.js';
import { buildMaterials } from './textures.js';
import { buildVegetation } from './vegetation.js';
import { camera, controls, controlsP, ortho, persp, roof, roofCam, setIso, setView, sizeOrtho, toggleBinoculars, updateRoof, viewMode } from './view.js';
import { buildWeather, f3, rainMesh, rainU, setupWetMaterials, splashMesh, updateRainLights, updateWeather, weather, windLabel } from './weather.js';

/* ======================================================================
   GUI, input, loop
   ====================================================================== */
export function applyParams(){
  bloomPass.strength=params.bloomStrength;bloomPass.radius=params.bloomRadius;bloomPass.threshold=params.bloomThreshold;
  finalPass.uniforms.uGrain.value=params.grain;finalPass.uniforms.uVig.value=params.vignette;scene.environmentIntensity=params.envIntensity;
  lights.canopy.forEach(l=>l.intensity=l.userData.base*params.canopy);lights.shop.forEach(l=>l.intensity=l.userData.base*params.shop);lights.poles.forEach(l=>l.intensity=l.userData.base*params.poles);
  emissives.canopy.forEach(m=>m.emissiveIntensity=m.userData.base*params.canopy);emissives.shop.forEach(m=>m.emissiveIntensity=m.userData.base*params.shop);
  if(rainMesh)updateRainLights();
  pools.forEach(p=>p.material.color.copy(p.userData.col).multiplyScalar(p.userData.base*params.shop));
}
export function buildGUI(){
  [...lights.canopy,...lights.shop,...lights.poles,...lights.misc].forEach(l=>l.userData.base=l.intensity);
  [...emissives.canopy,...emissives.shop].forEach(m=>m.userData.base=m.emissiveIntensity);
  if(TEST)return;
  const gui=new GUI({title:'Scene tuning'});gui.close();
  const f1=gui.addFolder('Light');f1.add(params,'exposure',0.2,3,0.01).onChange(applyParams);f1.add(params,'canopy',0,3,0.01).name('canopy lights').onChange(applyParams);f1.add(params,'shop',0,3,0.01).name('shop lights').onChange(applyParams);
  f1.add(params,'poles',0,3,0.01).name('pole lights').onChange(applyParams);f1.add(params,'sky',0,4,0.01).name('night sky / ambient').onChange(applyParams);f1.add(params,'envIntensity',0,2,0.01).name('reflections').onChange(applyParams);
  const ft=gui.addFolder('Time & view');
  ft.add(params,'time',0,24,0.05).name('time of day (T)').listen();
  ft.add({p:()=>cycleTime()},'p').name('next preset: night/dawn/day/dusk');
  ft.add(params,'view',['Free','Iso','Roof']).name('view (V)').listen().onChange(v=>setView(v));
  ft.add({b:()=>{toggleBinoculars();params.view='Roof';}},'b').name('binoculars (B)');
  const fw=gui.addFolder('Weather');fw.add(params,'rain',['Off','Moderate','Heavy']).name('rain (R)').listen();
  fw.add(params,'autoWind').name('changing wind');fw.add(params,'wind',0,2.5,0.01).name('wind strength');fw.add(params,'windDir',0,360,1).name('wind heading°');
  fw.add({wetNow:()=>updateWeather(0,clock.elapsedTime,true)},'wetNow').name('skip to fully wet/dry');
  const f2=gui.addFolder('Atmosphere');f2.add(params,'haze',0,4,0.01).name('distance haze');
  const f3=gui.addFolder('Post');f3.add(params,'bloomStrength',0,2,0.01).onChange(applyParams);f3.add(params,'bloomRadius',0,1,0.01).onChange(applyParams);f3.add(params,'bloomThreshold',0,3,0.01).onChange(applyParams);
  f3.add(params,'grain',0,0.15,0.001).onChange(applyParams);f3.add(params,'vignette',0,1,0.01).onChange(applyParams);
  const fq=gui.addFolder('Performance');
  fq.add(params,'autoRes').name('auto resolution');
  fq.add(params,'renderScale',0.4,2,0.05).name('render scale').listen().onChange(v=>setScale(v));
  fq.add(params,'bloomOn').name('bloom').onChange(v=>bloomPass.enabled=v);
}
export const keys={};
addEventListener('keydown',e=>{if(e.target.tagName==='INPUT')return;keys[e.code]=true;if(e.code==='KeyI'){setIso(camera!==ortho);params.view=viewMode;}if(e.code==='KeyV'){const o=['Free','Iso','Roof'];setView(o[(o.indexOf(viewMode)+1)%3]);params.view=viewMode;}if(e.code==='KeyB'){toggleBinoculars();params.view=viewMode;}if(e.code==='KeyT')cycleTime();if(e.code==='KeyR'){const o=['Off','Moderate','Heavy'];params.rain=o[(o.indexOf(params.rain)+1)%3];}if(e.code==='KeyC'){const m=summonInView(camera);flash(m?'Something stirs: '+m:'No hiding place in that direction - try looking at the suburbs, town, lake or ridge');}if(e.code==='KeyH'){const h=document.getElementById('hud');h.style.display=h.style.display==='none'?'':'none';}});
addEventListener('keyup',e=>{keys[e.code]=false;});
let flashT=0;function flash(msg){let el=document.getElementById('flash');if(!el){el=document.createElement('div');el.id='flash';el.style.cssText='position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:6;color:#ddd;font:13px system-ui;background:rgba(0,0,0,.55);padding:5px 10px;border-radius:4px;pointer-events:none';document.body.appendChild(el);}el.textContent=msg;el.style.display='';clearTimeout(flashT);flashT=setTimeout(()=>el.style.display='none',3500);}
// binoculars gather more light than the eye: at night the view through them is brightened,
// so shapes can be made out against moonlit grass and walls (it ramps in as the lens zooms)
function binoGain(){if(viewMode!=='Roof')return;const z=Math.min(1,Math.max(0,(14-roof.fov)/6));renderer.toneMappingExposure*=1+2.2*atmo.night*z;}
export const TIME_PRESETS=[23,5.95,13,18.1];
export function cycleTime(){const i=TIME_PRESETS.findIndex(v=>Math.abs(v-params.time)<0.01);params.time=TIME_PRESETS[(i+1)%TIME_PRESETS.length];}
export function moveCamera(dt){
  if(!controls)return;
  const sp=(keys.ShiftLeft||keys.ShiftRight?18:6)*dt*(camera===ortho?2/ortho.zoom:1);
  const fwd=new V3().subVectors(controls.target,camera.position);fwd.y=0;if(fwd.lengthSq()<1e-6)return;fwd.normalize();const right=new V3(-fwd.z,0,fwd.x);const mv=new V3();
  if(keys.KeyW)mv.add(fwd);if(keys.KeyS)mv.sub(fwd);if(keys.KeyD)mv.add(right);if(keys.KeyA)mv.sub(right);if(keys.KeyE)mv.y+=1;if(keys.KeyQ)mv.y-=1;
  if(mv.lengthSq()===0)return;mv.normalize().multiplyScalar(sp);camera.position.add(mv);controls.target.add(mv);
}
export function setScale(v){params.renderScale=v;renderer.setPixelRatio(v);composer.setPixelRatio(v);onResize();}
export function onResize(){persp.aspect=innerWidth/innerHeight;persp.updateProjectionMatrix();roofCam.aspect=innerWidth/innerHeight;roofCam.updateProjectionMatrix();sizeOrtho();renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight);bloomPass.resolution.set(innerWidth,innerHeight);finalPass.uniforms.uRes.value.set(innerWidth,innerHeight);}
addEventListener('resize',onResize);

export const fmtTime=(h)=>{const m=Math.round(h*60)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
export const clock=new THREE.Clock();let fpsAcc=0,fpsN=0,lastAdj=0;
// compass: a strip across the top showing which way the camera faces (0 = north, 90 = east)
const compass=document.createElement('canvas');compass.width=420;compass.height=44;
compass.style.cssText='position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:5;pointer-events:none;width:420px;height:44px';
document.body.appendChild(compass);let lastHead=-999;const _cd=new THREE.Vector3();
function drawCompass(){
  camera.getWorldDirection(_cd);const head=((Math.atan2(_cd.x,-_cd.z)*180/Math.PI)+360)%360;
  if(Math.abs(head-lastHead)<0.15)return;lastHead=head;
  const g=compass.getContext('2d'),W=420,pxPerDeg=W/120;g.clearRect(0,0,W,44);
  g.fillStyle='rgba(0,0,0,0.45)';g.fillRect(0,0,W,30);
  const names={0:'N',45:'NE',90:'E',135:'SE',180:'S',225:'SW',270:'W',315:'NW'};
  g.textAlign='center';g.textBaseline='middle';
  for(let d=Math.floor((head-62)/15)*15;d<=head+62;d+=15){const dd=((d%360)+360)%360,x=W/2+(d-head)*pxPerDeg;
    const big=dd%45===0;g.strokeStyle='rgba(230,230,220,0.8)';g.beginPath();g.moveTo(x,big?2:4);g.lineTo(x,big?9:7);g.stroke();
    if(big){g.fillStyle=dd===0?'#ff8a6a':'#e8e4d8';g.font=(dd%90===0?'bold 15px':'12px')+' system-ui';g.fillText(names[dd],x,19);}}
  g.fillStyle='#ffd27a';g.beginPath();g.moveTo(W/2,30);g.lineTo(W/2-6,40);g.lineTo(W/2+6,40);g.fill();
  g.font='bold 11px system-ui';g.fillStyle='#ffd27a';g.fillText(Math.round(head)+'°',W/2+26,37);
}
export function frame(){
  const dt=Math.min(clock.getDelta(),0.1),t=clock.elapsedTime;
  moveCamera(dt);if(controls)controls.update();updateRoof(dt,keys);drawCompass();
  windU.uTime.value=t;finalPass.uniforms.uTime.value=t;updateMoths(t);updateWeather(dt,t);updateAtmosphere(t);binoGain();updateWorld(t);
  syncFarCam(camera);farScene.visible=viewMode!=='Iso';
  composer.render();
  const inf=renderer.info.render;const calls=inf.calls,tris=inf.triangles;renderer.info.reset();
  fpsAcc+=dt;fpsN++;
  if(fpsAcc>1){const fps=fpsN/fpsAcc;fpsAcc=0;fpsN=0;
    if(params.autoRes&&clock.elapsedTime-lastAdj>2){
      if(fps<48&&params.renderScale>0.55){setScale(Math.max(0.55,+(params.renderScale-0.1).toFixed(2)));lastAdj=clock.elapsedTime;}
      else if(fps>58&&params.renderScale<params.maxScale){setScale(Math.min(params.maxScale,+(params.renderScale+0.05).toFixed(2)));lastAdj=clock.elapsedTime;}}
    document.getElementById('fps').innerHTML=`${fps.toFixed(0)} fps · res ${Math.round(params.renderScale*100)}% · ${calls} draws · ${(tris/1e3).toFixed(0)}k tris<br>${fmtTime(params.time)} · rain: ${params.rain} · wind ${windLabel()}${viewMode==='Roof'?' · zoom '+(60/roof.fov).toFixed(1)+'×':''}`;}
}

/* ---------- test hooks (used for automated screenshots) ---------- */
export const VIEWS={
  hero:{p:[23,13.5,28],t:[0,1.5,-2.5]},
  iso:{iso:true},
  canopy:{p:[9,2.2,10.5],t:[-1,2.2,-3]},
  road:{p:[-6,1.7,25],t:[-1,1.2,8]},
  shop:{p:[4,1.8,-5.5],t:[0,1.6,-14]},
  car:{p:[-15,3,27],t:[-21,0.8,19]},
  side:{p:[-17.5,3,1.5],t:[-6,1.5,-10]},
  pole:{p:[-4,12,26],t:[-14,0,12]},
  edge:{p:[2,2.4,13],t:[-1,3.6,4]},
  top:{p:[-4.3,4.7,7.5],t:[-4.3,0,-1]},
  // roof lookout: yaw 0 = north (mountains), PI/2 = east (lake), PI = south (town), -PI/2 = west (ridge)
  over:{p:[600,420,2600],t:[0,0,-5000]}, overW:{p:[2600,300,400],t:[-4000,0,0]},
  roofN:{roof:[0,0.0,60]}, roofE:{roof:[Math.PI/2,-0.03,60]}, roofS:{roof:[Math.PI,-0.04,60]}, roofW:{roof:[-Math.PI/2,-0.02,60]},
  binoN:{roof:[0,0.035,6]}, subN:{roof:[0.02,-0.012,6]}, subNE:{roof:[0.3,-0.01,8]}, subNW:{roof:[-0.28,-0.01,8]}, subZ:{roof:[0.08,-0.016,3]}, subFar:{roof:[0.0,-0.002,3]}, litHouse:{roof:[0.615,-0.0125,3.5,8,-4.5]}, litClose:{p:[425,10,-925],t:[435,4,-984]}, litRoof:{roof:[0.418,-0.001,2.5,0,-4.3]}, litRoofE:{roof:[0.41,-0.001,2.5,8,-4.3]}, peaks:{roof:[0.3,0.12,14]}, seam:{roof:[0.3,-0.12,14]}, binoNE:{roof:[0.45,0.02,6]}, binoNW:{roof:[-0.5,0.03,6]}, binoE:{roof:[1.45,0.0,6]}, lakeE:{roof:[1.62,-0.008,6,8,-1]}, lakeZ:{roof:[1.6,-0.01,2.5,8,-1]}, lakeJetty:{roof:[1.57,-0.014,2,8,-1]}, binoW:{roof:[-1.4,0.01,6]}, treesNW:{roof:[-0.6,0.015,5,-9,-4.5]}, treesW:{roof:[-1.3,0.01,5,-9,0]}, treesSW:{roof:[-2.2,0.0,5,-9,4.5]}, treesNE:{roof:[0.7,0.012,5,9,-4.5]}, fW:{p:[-45,8,10],t:[-1250,110,-60],fov:6}, fNW:{p:[-30,9,-45],t:[-1500,170,-3000],fov:5}, fNE:{p:[30,9,-45],t:[2400,180,-5000],fov:5}, fSW:{p:[-30,8,45],t:[-1500,70,2000],fov:6}, fN:{p:[0,10,-50],t:[300,520,-7000],fov:3}, binoS:{roof:[Math.PI,0.0,6]}, townS:{roof:[Math.PI+0.05,0.004,5,0,4.3]}, townZ:{roof:[Math.PI+0.06,0.006,2.5,0,4.3]}, townSE:{roof:[Math.PI-0.25,0.003,5,0,4.3]}, townSW:{roof:[Math.PI+0.3,0.003,5,0,4.3]}, townClose:{p:[100,60,1200],t:[120,10,2300]},
};
window.__VIEWS=VIEWS;
window.__shot=(name,tt=3)=>{const v=VIEWS[name];
  if(v.iso){setView('Iso');}else if(v.roof){setView('Roof');roofCam.position.set(v.roof[3]??0,roofCam.position.y,v.roof[4]??(CANOPY_Z0+0.8));roof.yaw=v.roof[0];roof.pitch=v.roof[1];roof.fov=roof.targetFov=v.roof[2];roof.binoc=v.roof[2]<14;updateRoof(0.016);}
  else{setView('Free');persp.fov=v.fov??(persp.userData.fov0??=persp.fov);persp.updateProjectionMatrix();controlsP.maxDistance=v.p[1]>100||v.fov?1e5:400;persp.position.set(...v.p);controlsP.target.set(...v.t);controlsP.update();}
  windU.uTime.value=tt;updateMoths(tt);updateWeather(0,tt,true);updateAtmosphere(tt,true);binoGain();updateWorld(tt);syncFarCam(camera);farScene.visible=viewMode!=="Iso";lastHead=-999;drawCompass();composer.render();return true;};
window.__bench=(n=2)=>{const gl=renderer.getContext();const px=new Uint8Array(4);composer.render();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);renderer.info.reset();const t=performance.now();for(let i=0;i<n;i++){composer.render();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);}return {ms:(performance.now()-t)/n,calls:renderer.info.render.calls,tris:renderer.info.render.triangles};};
window.__set=(o)=>{Object.assign(params,o);applyParams();};
window.__atmo=atmo;window.__cam=()=>camera;
window.__dbg={get composer(){return composer},get bloomPass(){return bloomPass},get renderPass(){return renderPass},farScene,lights,renderer,scene,world,THREE,get rain(){return rainMesh},get splash(){return splashMesh},rainU,weather};

/* ======================================================================
   Build
   ====================================================================== */
// Compile every shader now (rain, splashes and far areas included) so turning the camera
// or starting the rain never stalls on a first-time shader build.
async function warmUp(){
  const hidden=[];
  for(const sc of [scene,farScene])sc.traverse(o=>{if(!o.visible&&(o.isMesh||o.isPoints||o.isLineSegments||o.isGroup)){hidden.push(o);o.visible=true;}});
  try{
    if(renderer.compileAsync){await renderer.compileAsync(farScene,farCam);await renderer.compileAsync(scene,camera);}
    else{renderer.compile(farScene,farCam);renderer.compile(scene,camera);}
    composer.render();
  }finally{hidden.forEach(o=>o.visible=false);}
}
(async function main(){
  try{
    await progress('Mixing concrete…',0.05);buildMaterials();
    await progress('Breaking the road…',0.25);buildRoad();
    await progress('Pouring the forecourt…',0.45);buildGround();buildCanopy();buildPumps();
    await progress('Stocking the shop…',0.55);buildShop();buildSigns();buildDerelict();
    await progress('Letting it grow over…',0.7);buildVegetation();
    await progress('Raising the mountains…',0.78);buildAtmosphere();await buildWorld(progress);
    await progress('Switching the lights on…',0.9);buildSky();buildPost();
    renderPass.camera=camera;
    mergeStatic();
    setupWetMaterials();
    buildGUI();applyParams();
    updateAtmosphere(0,true);
    buildWeather();updateRainLights();updateWeather(0,0,true);
    renderer.shadowMap.needsUpdate=true;
    await progress('Warming up…',0.97);await warmUp();
    document.getElementById('loading').style.display='none';
    if(TEST){window.__ready=true;}else{renderer.setAnimationLoop(frame);}
  }catch(e){console.error(e);document.getElementById('loadmsg').textContent='Error: '+e.message;window.__ready='error';}
})();
