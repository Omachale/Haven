import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mix, params, renderer, scene } from './core.js';
import { camera } from './view.js';
import { farScene, farCam } from './atmosphere.js';

/* ======================================================================
   Post-processing
   ====================================================================== */
export let composer,renderPass,farPass,bloomPass,finalPass;
export function buildPost(){
  const rt=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:4});
  composer=new EffectComposer(renderer,rt);composer.setPixelRatio(params.renderScale);composer.setSize(innerWidth,innerHeight);
  // far layer first (sky, terrain, mountains, distant forest), then the station on top with a fresh depth buffer
  farPass=new RenderPass(farScene,farCam);composer.addPass(farPass);
  renderPass=new RenderPass(scene,camera);renderPass.clear=false;renderPass.clearDepth=true;composer.addPass(renderPass);
  // safety net: a single NaN/inf pixel (from any shader) is spread by the bloom blur into
  // big flickering black blocks; replace such pixels with black before the bloom sees them
  const clean=new ShaderPass({uniforms:{tDiffuse:{value:null}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:'uniform sampler2D tDiffuse;varying vec2 vUv;void main(){vec4 c=texture2D(tDiffuse,vUv);'+
      'if(any(isnan(c))||any(isinf(c)))c=vec4(0.0,0.0,0.0,1.0);gl_FragColor=clamp(c,vec4(0.0),vec4(5000.0));}'});
  composer.addPass(clean);
  bloomPass=new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),params.bloomStrength,params.bloomRadius,params.bloomThreshold);composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  finalPass=new ShaderPass({uniforms:{tDiffuse:{value:null},uTime:{value:0},uGrain:{value:params.grain},uVig:{value:params.vignette},uRes:{value:new THREE.Vector2(innerWidth,innerHeight)}},
    vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`uniform sampler2D tDiffuse;uniform float uTime,uGrain,uVig;uniform vec2 uRes;varying vec2 vUv;
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){vec4 c=texture2D(tDiffuse,vUv);vec2 d=vUv-0.5;d.x*=uRes.x/uRes.y;float v=(1.0-smoothstep(0.25,1.05,length(d)));c.rgb*=mix(1.0,v,uVig);
        float g=h(vUv*uRes+fract(uTime*13.1)*91.7)-0.5;float lum=dot(c.rgb,vec3(0.299,0.587,0.114));c.rgb+=g*uGrain*(1.0-lum*0.6);gl_FragColor=c;}`});
  composer.addPass(finalPass);
}

