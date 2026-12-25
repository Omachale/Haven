import * as THREE from 'three';
import { R, fbm, genTex, ih, mix, mkCanvas, mulberry32, smooth, tex, vn, vor } from './core.js';
import { shrub } from './vegetation.js';

/* ======================================================================
   Materials & textures
   ====================================================================== */
export const MAT={};
export function buildMaterials(){
  // --- forecourt concrete (one texture = 4 m square slab with saw-cut joints)
  const conc=genTex(1024,1024,(u,v,x,y,o)=>{
    const n=fbm(u*6,v*6,5,6,6), f=fbm(u*48,v*48,3,48,48), s=ih(x,y);
    let c=0.6+n*0.045+f*0.025+(s>0.985?-0.12:s<0.01?0.06:0);
    const pore=s>0.993;
    const ju=Math.min(u,1-u),jv=Math.min(v,1-v);const joint=Math.min(ju,jv)<0.0022;
    const stain=smooth(0.25,0.7,fbm(u*3+11,v*3+4,3,3,3))*0.05;
    c-=stain; if(joint)c*=0.42;
    o[0]=c*1.0;o[1]=c*0.985;o[2]=c*0.955;
    o[3]=f*0.25+n*0.4-(joint?2.2:0)-(pore?0.8:0);
    o[4]=0.72+f*0.08+(joint?0.15:0);
  },{normalStrength:3});
  MAT.concrete=new THREE.MeshStandardMaterial({map:tex(conc.color),normalMap:tex(conc.normal,{srgb:false}),roughnessMap:tex(conc.rough,{srgb:false}),normalScale:new THREE.Vector2(0.6,0.6)});
  MAT.kerb=new THREE.MeshStandardMaterial({color:0xb9b6ae,roughness:0.85,map:MAT.concrete.map,normalMap:MAT.concrete.normalMap});
  MAT.paintWhite=new THREE.MeshStandardMaterial({color:0xe9e7df,roughness:0.6,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
  MAT.paintYellow=new THREE.MeshStandardMaterial({color:0xf0b81e,roughness:0.55});
  MAT.paintYellowDecal=MAT.paintYellow.clone();Object.assign(MAT.paintYellowDecal,{polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});

  // --- near ground: rich green pasture, a few drier patches, a little bare soil (tile 4 m)
  const gr=genTex(1024,1024,(u,v,x,y,o)=>{
    const n=fbm(u*5,v*5,5,5,5), m=fbm(u*9+3,v*9+7,4,9,9), f=vn(u*90,v*90,90,90);
    const blade=vn(u*260,v*60,260,60)*0.5+vn(u*90,v*420,90,420)*0.5, fine=vn(u*512,v*512,512,512);
    const dry=smooth(0.18,0.5,m)*0.7;
    let r=mix(0.12,0.24,dry)+blade*0.045-fine*0.03,g=mix(0.21,0.24,dry)+blade*0.06-fine*0.03,b=mix(0.05,0.085,dry)+blade*0.015;
    const soil=smooth(-0.3,-0.5,n);r=mix(r,0.16,soil);g=mix(g,0.13,soil);b=mix(b,0.09,soil);
    o[0]=r;o[1]=g;o[2]=b;o[3]=n*0.6+f*0.3+blade*0.4;o[4]=0.95;
  },{normalStrength:1.8});
  MAT.ground=new THREE.MeshStandardMaterial({map:tex(gr.color,{repeat:[80,80]}),normalMap:tex(gr.normal,{srgb:false,repeat:[80,80]}),roughness:0.95});
  // break up the 4 m repeat: blend a rotated, rescaled copy and broad lush/dry patches (~30 m)
  { const N=256,c=mkCanvas(N,N),g=c.getContext('2d'),im=g.createImageData(N,N);
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){const i=(y*N+x)*4;im.data[i]=(fbm(x/N*6,y/N*6,4,6,6)*0.5+0.5)*255;im.data[i+1]=(fbm(x/N*3+5,y/N*3+1,4,3,3)*0.5+0.5)*255;im.data[i+2]=(fbm(x/N*4+9,y/N*4+3,4,4,4)*0.5+0.5)*255;im.data[i+3]=255;}
    g.putImageData(im,0,0);const macro=tex(c,{srgb:false});
    MAT.ground.onBeforeCompile=(sh)=>{
      sh.uniforms.tMacro={value:macro};
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D tMacro;').replace('#include <map_fragment>',`
        vec4 g1=texture2D(map,vMapUv), g2=texture2D(map,vec2(vMapUv.y,-vMapUv.x)*0.61+0.37);
        vec4 mc=texture2D(tMacro,vMapUv*0.11);
        vec3 gc=mix(g1.rgb,g2.rgb,smoothstep(0.35,0.65,mc.r));
        gc*=mix(0.8,1.15,mc.g);
        gc=mix(gc,gc*vec3(1.15,1.04,0.72),smoothstep(0.62,0.85,mc.b)*0.55);
        diffuseColor.rgb*=gc;`);
    }; }

  // --- canopy soffit (linear metal tray), shop render, tiles, steel, bark, rust
  const sof=mkCanvas(256,256),gs=sof.getContext('2d');gs.fillStyle='#d9dcdc';gs.fillRect(0,0,256,256);
  for(let i=0;i<8;i++){gs.fillStyle='#a9adae';gs.fillRect(0,i*32,256,2);gs.fillStyle='#eceeee';gs.fillRect(0,i*32+2,256,1);}
  MAT.soffit=new THREE.MeshStandardMaterial({map:tex(sof,{repeat:[6,30]}),roughness:0.45,metalness:0.2});

  const ren=genTex(512,512,(u,v,x,y,o)=>{const n=fbm(u*8,v*8,4,8,8),f=vn(u*160,v*160,160,160);const c=0.66+n*0.03+f*0.02;o[0]=c;o[1]=c*0.97;o[2]=c*0.92;o[3]=f*0.6+n*0.3;o[4]=0.9;},{normalStrength:1.5});
  MAT.render=new THREE.MeshStandardMaterial({map:tex(ren.color,{repeat:[4,1]}),normalMap:tex(ren.normal,{srgb:false,repeat:[4,1]}),roughness:0.9});
  MAT.cladDark=new THREE.MeshStandardMaterial({color:0x2a3134,roughness:0.55,metalness:0.4});
  const rf=genTex(512,512,(u,v,x,y,o)=>{const n=fbm(u*4,v*4,4,4,4),f=vn(u*200,v*200,200,200);const seam=(u*4)%1<0.012||(v*2)%1<0.008;const st=smooth(0.1,0.5,fbm(u*3+7,v*3,3,3,3));
    let c=0.4+n*0.04+f*0.02-st*0.08-(seam?0.1:0);o[0]=c;o[1]=c*0.99;o[2]=c*0.97;o[3]=f*0.4+(seam?0.8:0);o[4]=0.8;},{normalStrength:2});
  MAT.roof=new THREE.MeshStandardMaterial({map:tex(rf.color,{repeat:[2,2]}),normalMap:tex(rf.normal,{srgb:false,repeat:[2,2]}),roughness:0.85});
  const rib=genTex(256,64,(u,v,x,y,o)=>{const p=(u*8)%1;const r=p<0.25?Math.sin(p/0.25*Math.PI):0;const n=fbm(u*4,v*1,3,4,1);const c=0.42+r*0.08+n*0.03;o[0]=c;o[1]=c*1.01;o[2]=c*1.02;o[3]=r*2;o[4]=0.5;},{normalStrength:4});
  MAT.deck=new THREE.MeshStandardMaterial({map:tex(rib.color,{repeat:[10,1]}),normalMap:tex(rib.normal,{srgb:false,repeat:[10,1]}),metalness:0.5,roughness:0.55});
  MAT.alu=new THREE.MeshStandardMaterial({color:0x8d9396,roughness:0.35,metalness:0.85});
  MAT.aluDark=new THREE.MeshStandardMaterial({color:0x2f3438,roughness:0.4,metalness:0.7});
  const br=genTex(256,64,(u,v,x,y,o)=>{const n=vn(u*400,v*6,400,6)*0.6+vn(u*900,v*12,900,12)*0.4;const c=0.62+n*0.06;o[0]=c;o[1]=c*1.01;o[2]=c*1.03;o[4]=0.32+n*0.06;});
  MAT.steel=new THREE.MeshStandardMaterial({map:tex(br.color,{repeat:[2,2]}),roughnessMap:tex(br.rough,{srgb:false,repeat:[2,2]}),metalness:0.92,roughness:1});
  MAT.teal=new THREE.MeshStandardMaterial({color:0x0c5866,roughness:0.42,metalness:0.25});
  MAT.tealDark=new THREE.MeshStandardMaterial({color:0x083c46,roughness:0.5,metalness:0.2});
  MAT.amber=new THREE.MeshStandardMaterial({color:0xf2a03d,roughness:0.5,emissive:0xf2a03d,emissiveIntensity:0.25});
  MAT.rubber=new THREE.MeshStandardMaterial({color:0x111214,roughness:0.65});
  MAT.blackGloss=new THREE.MeshStandardMaterial({color:0x07080a,roughness:0.15,metalness:0.3});
  MAT.white=new THREE.MeshStandardMaterial({color:0xe8e8e4,roughness:0.6});
  MAT.red=new THREE.MeshStandardMaterial({color:0xb3171c,roughness:0.4,metalness:0.1});
  MAT.green=new THREE.MeshStandardMaterial({color:0x1f5a31,roughness:0.55});
  MAT.glassDark=new THREE.MeshStandardMaterial({color:0x050607,roughness:0.08,metalness:0.6});

  const tl=genTex(512,512,(u,v,x,y,o)=>{const gu=(u*4)%1,gv=(v*4)%1;const grout=gu<0.012||gv<0.012;const n=fbm(u*20,v*20,3,20,20);const c=grout?0.45:0.8+n*0.025;o[0]=c;o[1]=c*0.99;o[2]=c*0.97;o[3]=grout?-1:0;o[4]=grout?0.9:0.35;},{normalStrength:2});
  MAT.tiles=new THREE.MeshStandardMaterial({map:tex(tl.color,{repeat:[7,2.7]}),roughnessMap:tex(tl.rough,{srgb:false,repeat:[7,2.7]}),normalMap:tex(tl.normal,{srgb:false,repeat:[7,2.7]})});

  const bk=genTex(256,512,(u,v,x,y,o)=>{const n=fbm(u*10,v*2.5,5,10,3);const ridge=1-Math.abs(fbm(u*14+2,v*1.6,4,14,2))*2.2;const lich=smooth(0.3,0.6,fbm(u*6+9,v*6,3,6,6));
    let r=0.2+n*0.05+ridge*0.04,g=0.17+n*0.04+ridge*0.035,b=0.14+n*0.03;r=mix(r,0.35,lich*0.5);g=mix(g,0.38,lich*0.5);b=mix(b,0.3,lich*0.5);
    o[0]=r;o[1]=g;o[2]=b;o[3]=ridge*1.5+n;o[4]=0.95;},{normalStrength:4});
  MAT.bark=new THREE.MeshStandardMaterial({map:tex(bk.color),normalMap:tex(bk.normal,{srgb:false}),roughness:0.95});

  const rs=genTex(512,512,(u,v,x,y,o)=>{const n=fbm(u*6,v*6,5,6,6),m=fbm(u*14+5,v*14,4,14,14),f=vn(u*120,v*120,120,120);
    const paint=smooth(0.12,0.22,n);let r=0.32+m*0.08,g=0.16+m*0.04,b=0.07;const pit=smooth(0.15,0.45,m)*0.5;r*=1-pit;g*=1-pit;b*=1-pit;
    r=mix(r,0.15,paint);g=mix(g,0.16,paint);b=mix(b,0.17,paint);o[0]=r;o[1]=g;o[2]=b;o[3]=f*0.5+m*0.8-(1-paint)*0.6;o[4]=mix(0.95,0.6,paint);},{normalStrength:3});
  MAT.rust=new THREE.MeshStandardMaterial({map:tex(rs.color,{repeat:[0.5,0.5]}),normalMap:tex(rs.normal,{srgb:false,repeat:[0.5,0.5]}),roughnessMap:tex(rs.rough,{srgb:false,repeat:[0.5,0.5]}),metalness:0.3});
  MAT.rustWheel=new THREE.MeshStandardMaterial({color:0x3a2416,roughness:0.9,metalness:0.4});
  MAT.wood=new THREE.MeshStandardMaterial({map:MAT.bark.map,normalMap:MAT.bark.normalMap,color:0x9a958c,roughness:0.95});
}

/* ---------- signage canvases ---------- */
export function drawLogo(g,cx,cy,h,{sub=false}={}){
  g.save();g.translate(cx,cy);
  g.font=`800 ${h}px "Segoe UI","Helvetica Neue",Arial,"DejaVu Sans",sans-serif`;g.textBaseline='middle';g.textAlign='left';
  try{g.letterSpacing=(h*0.08)+'px';}catch(e){}
  const text='HAVEN',tw=g.measureText(text).width,iw=h*1.15,gap=h*0.35,tot=iw+gap+tw;let x0=-tot/2;
  g.strokeStyle='#f6a843';g.lineWidth=h*0.17;g.lineJoin='round';g.lineCap='round';
  g.beginPath();g.moveTo(x0+iw*0.04,h*0.12);g.lineTo(x0+iw*0.5,-h*0.36);g.lineTo(x0+iw*0.96,h*0.12);g.stroke();
  g.fillStyle='#f6a843';g.beginPath();g.moveTo(x0+iw*0.5,h*0.05);g.quadraticCurveTo(x0+iw*0.62,h*0.28,x0+iw*0.5,h*0.36);g.quadraticCurveTo(x0+iw*0.38,h*0.28,x0+iw*0.5,h*0.05);g.fill();
  g.fillStyle='#ffffff';g.fillText(text,x0+iw+gap,h*0.04);
  if(sub){g.font=`600 ${h*0.22}px "Segoe UI",Arial,sans-serif`;g.fillStyle='#bfe3e8';g.textAlign='center';g.fillText('FUEL · FOOD · REST',0,h*0.72);}
  g.restore();
}
export function fasciaCanvas(w,h,{logos=1}={}){
  const c=mkCanvas(w,h),g=c.getContext('2d');
  const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#0f6a7a');gr.addColorStop(1,'#0a5361');
  g.fillStyle=gr;g.fillRect(0,0,w,h);
  g.fillStyle='#f6a843';g.fillRect(0,h*0.84,w,h*0.1);g.fillStyle='#e9f3f3';g.fillRect(0,h*0.80,w,h*0.035);
  g.fillStyle='rgba(255,255,255,0.08)';g.fillRect(0,0,w,h*0.06);
  for(let i=0;i<logos;i++)drawLogo(g,w*(i+0.5)/logos,h*0.42,h*0.52);
  return c;
}
export function emissiveFrom(c,dim=0.35){ // darkened copy for emissive maps: logo bright, background dim
  const e=mkCanvas(c.width,c.height),g=e.getContext('2d');g.drawImage(c,0,0);
  const id=g.getImageData(0,0,e.width,e.height),d=id.data;
  for(let i=0;i<d.length;i+=4){const l=(0.3*d[i]+0.59*d[i+1]+0.11*d[i+2])/255;const k=l>0.55?1:dim;d[i]*=k;d[i+1]*=k;d[i+2]*=k;}
  g.putImageData(id,0,0);return e;
}
export function signMat(c,{emi=1.5,dim=0.35,rough=0.4}={}){
  const m=new THREE.MeshStandardMaterial({map:tex(c,{wrap:false}),emissiveMap:tex(emissiveFrom(c,dim),{wrap:false}),emissive:0xffffff,emissiveIntensity:emi,roughness:rough});
  return m;
}
export function priceCanvas(){
  const c=mkCanvas(512,800),g=c.getContext('2d');g.fillStyle='#0d1418';g.fillRect(0,0,512,800);
  const rows=[['91','2.79','#e7473c'],['95','2.99','#f6a843'],['100','3.19','#2bb3c9'],['DSL','2.09','#3a3f44']];
  rows.forEach((r,i)=>{const y=40+i*190;
    g.fillStyle=r[2];g.fillRect(24,y,150,150);g.fillStyle='#fff';g.font='800 64px "Segoe UI",Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(r[0],99,y+78);
    g.fillStyle='#050505';g.fillRect(190,y,298,150);
    g.font='700 112px "DejaVu Sans Mono","Courier New",monospace';g.fillStyle='#ff3b2f';g.shadowColor='#ff3b2f';g.shadowBlur=18;g.fillText(r[1],339,y+80);g.shadowBlur=0;
  });
  return c;
}
export function pumpScreenCanvas(price){
  const c=mkCanvas(256,256),g=c.getContext('2d');g.fillStyle='#1c2226';g.fillRect(0,0,256,256);
  g.fillStyle='#071012';g.fillRect(14,14,228,228);
  g.font='600 22px Arial,sans-serif';g.fillStyle='#7fa9b0';g.textAlign='left';g.fillText('$',26,58);g.fillText('LITRES',26,128);g.fillText('$/L',26,198);
  g.font='700 46px "DejaVu Sans Mono","Courier New",monospace';g.fillStyle='#9ef0ff';g.textAlign='right';g.shadowColor='#5fd8ff';g.shadowBlur=10;
  g.fillText('0.00',230,72);g.fillText('0.00',230,142);g.fillStyle='#ffc46b';g.shadowColor='#ffb347';g.fillText(price,230,212);
  return c;
}
export function posterCanvas(kind){
  const c=mkCanvas(256,384),g=c.getContext('2d');
  if(kind===0){g.fillStyle='#c8361e';g.fillRect(0,0,256,384);g.fillStyle='#ffd27a';g.font='900 64px Arial';g.textAlign='center';g.fillText('PIES',128,110);g.font='800 34px Arial';g.fillStyle='#fff';g.fillText('2 for $7',128,170);g.fillStyle='#e9a24a';g.beginPath();g.ellipse(128,280,80,46,0,0,Math.PI*2);g.fill();g.fillStyle='#b7742c';g.beginPath();g.ellipse(128,268,70,30,0,0,Math.PI*2);g.fill();}
  else if(kind===1){g.fillStyle='#1b2a33';g.fillRect(0,0,256,384);g.fillStyle='#f6a843';g.font='800 46px Arial';g.textAlign='center';g.fillText('HOT',128,90);g.fillText('COFFEE',128,145);g.fillStyle='#f1e6d4';g.fillRect(88,200,80,100);g.fillStyle='#6b3f22';g.fillRect(88,200,80,16);g.strokeStyle='#f1e6d4';g.lineWidth=10;g.beginPath();g.arc(172,245,22,-1.2,1.2);g.stroke();}
  else {g.fillStyle='#f2f2ee';g.fillRect(0,0,256,384);g.fillStyle='#0c5866';g.fillRect(0,0,256,90);g.fillStyle='#fff';g.font='800 40px Arial';g.textAlign='center';g.fillText('OPEN',128,58);g.fillStyle='#0c5866';g.font='900 110px Arial';g.fillText('24',128,220);g.font='800 50px Arial';g.fillText('/ 7',128,290);}
  return c;
}
export function fridgeCanvas(seed){
  const r=mulberry32(seed);const c=mkCanvas(256,512),g=c.getContext('2d');
  const gr=g.createLinearGradient(0,0,0,512);gr.addColorStop(0,'#eaf6ff');gr.addColorStop(1,'#cfe6f5');g.fillStyle=gr;g.fillRect(0,0,256,512);
  const cols=['#d22','#15a','#fa0','#2a5','#eee','#a2c','#f60','#0aa','#222'];
  for(let s=0;s<5;s++){const y=20+s*98;g.fillStyle='#9fb3bf';g.fillRect(0,y+80,256,6);
    let x=6;const col=cols[(r()*cols.length)|0];while(x<240){const w=18+r()*10,h=50+r()*26;g.fillStyle=r()<0.7?col:cols[(r()*cols.length)|0];g.beginPath();g.roundRect(x,y+80-h,w,h,[7,7,2,2]);g.fill();g.fillStyle='rgba(255,255,255,0.35)';g.fillRect(x+3,y+80-h+8,3,h-14);x+=w+3;}}
  g.strokeStyle='#5b6870';g.lineWidth=10;g.strokeRect(5,5,246,502);g.fillStyle='#7d8a92';g.fillRect(222,180,10,150);
  return c;
}
export function speedSignCanvas(){const c=mkCanvas(256,256),g=c.getContext('2d');g.fillStyle='#e9e6dc';g.beginPath();g.arc(128,128,124,0,7);g.fill();g.strokeStyle='#b8231d';g.lineWidth=30;g.beginPath();g.arc(128,128,104,0,7);g.stroke();g.fillStyle='#151515';g.font='800 92px Arial';g.textAlign='center';g.textBaseline='middle';g.fillText('100',128,134);
  const id=g.getImageData(0,0,256,256),d=id.data;for(let y=0;y<256;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4;const n=fbm(x/40,y/40,4)+0.2*ih(x,y);if(n>0.18){const k=0.55;d[i]=d[i]*k+60;d[i+1]=d[i+1]*k+40;d[i+2]=d[i+2]*k+25;}} g.putImageData(id,0,0);return c;}

/* ---------- leaf atlas (left half: broadleaf cluster, right half: small-leaf shrub) ---------- */
export function leafAtlas(){
  const c=mkCanvas(1024,512),g=c.getContext('2d');const r=mulberry32(31);
  function leaf(x,y,len,wid,ang,col){g.save();g.translate(x,y);g.rotate(ang);g.fillStyle=col;g.beginPath();g.moveTo(0,0);g.bezierCurveTo(len*0.25,-wid,len*0.7,-wid*0.9,len,0);g.bezierCurveTo(len*0.7,wid*0.9,len*0.25,wid,0,0);g.fill();
    g.strokeStyle='rgba(190,215,140,0.22)';g.lineWidth=1.3;g.beginPath();g.moveTo(2,0);g.lineTo(len*0.92,0);g.stroke();g.restore();}
  // broadleaf
  g.strokeStyle='#3b2c1f';g.lineCap='round';
  const tw=[];for(let i=0;i<7;i++){const a=-Math.PI/2+R(-1.2,1.2);tw.push(a);g.lineWidth=4;g.beginPath();g.moveTo(256,470);g.quadraticCurveTo(256+Math.cos(a)*90,470+Math.sin(a)*120,256+Math.cos(a)*190,300+Math.sin(a)*170);g.stroke();}
  for(let i=0;i<70;i++){const t=r();const a=-Math.PI/2+(r()*2-1)*1.5;const d=60+t*170;const x=256+Math.cos(a)*d*0.95,y=300+Math.sin(a)*d*0.95;
    const L=(55+r()*40),W=(17+r()*9);const h=95+r()*30,s=35+r()*20,l=16+r()*16+(t*8);
    leaf(x,y,L,W,a+(r()-0.5)*1.4,`hsl(${h},${s}%,${l}%)`);}
  // small-leaf shrub
  for(let i=0;i<220;i++){const a=r()*Math.PI*2,d=Math.sqrt(r())*215;const x=768+Math.cos(a)*d,y=256+Math.sin(a)*d*0.92;
    const h=85+r()*35,s=30+r()*25,l=13+r()*17;leaf(x,y,22+r()*16,8+r()*5,a+(r()-0.5)*1.8,`hsl(${h},${s}%,${l}%)`);}
  const t=tex(c,{wrap:false});t.generateMipmaps=true;return t;
}

