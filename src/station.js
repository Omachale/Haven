import * as THREE from 'three';
import { CANOPY, ISLANDS, PAD, R, ROAD, SHOP, V3, box, breaks, clamp, contactShadow, cyl, emissives, fbm, ih, lightPool, lights, mesh, mix, mkCanvas, normalFromHeight, planeXZ, potholes, rng, smooth, tex, vn, vor, world } from './core.js';
import { MAT, drawLogo, fasciaCanvas, fridgeCanvas, posterCanvas, priceCanvas, pumpScreenCanvas, signMat, speedSignCanvas } from './textures.js';

/* ======================================================================
   Road (one unique 80 m x 10 m texture with cracks, potholes, breakups)
   ====================================================================== */
export let roadInfo=null;
export function buildRoad(){
  const {W,H,X0,Z0}=ROAD,SX=(ROAD.X1-X0)/W,SZ=(ROAD.Z1-Z0)/H;
  const toPx=(x,z)=>[(x-X0)/SX,(z-Z0)/SZ];
  // cracks drawn with canvas strokes
  const ck=mkCanvas(W,H),g=ck.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,W,H);g.strokeStyle='#fff';g.lineCap='round';g.lineJoin='round';
  const paths=[];
  function walk(x,z,dx,dz,len,step,jit,width,dep=0){const pts=[[x,z]];let a=Math.atan2(dz,dx);for(let s=0;s<len;s+=step){a+=R(-jit,jit);a=mix(a,Math.atan2(dz,dx),0.15);x+=Math.cos(a)*step;z+=Math.sin(a)*step;pts.push([x,z]);
      if(dep<2&&rng()<0.04){walk(x,z,Math.cos(a+R(-1.4,1.4)),Math.sin(a+R(-1.4,1.4)),R(0.5,2.5),step,jit*1.3,width*0.7,dep+1);}}
    g.lineWidth=width;g.beginPath();pts.forEach((p,i)=>{const [px,py]=toPx(p[0],p[1]);i?g.lineTo(px,py):g.moveTo(px,py);});g.stroke();paths.push(pts);}
  for(let k=0;k<7;k++){let x=X0;const z=R(13.4,20.6);while(x<ROAD.X1){const L=R(4,18);walk(x,z+R(-0.4,0.4),1,R(-0.05,0.05),L,0.12,0.22,R(1.3,2.8));x+=L+R(1,9);}}
  for(let x=X0+R(1,4);x<ROAD.X1;x+=R(3,9)){walk(x,R(12.9,14),R(-0.1,0.1),1,R(2,8.5),0.1,0.3,R(1.2,2.4));}
  for(const e of [13.15,20.85])for(let x=X0;x<ROAD.X1;x+=R(1,3)){walk(x,e+R(-0.15,0.15),1,R(-0.2,0.2),R(1,4),0.08,0.45,R(1.2,2.2));}
  potholes.forEach(p=>{for(let i=0;i<5;i++){const a=R(0,Math.PI*2);walk(p.x+Math.cos(a)*p.r,p.z+Math.sin(a)*p.r,Math.cos(a),Math.sin(a),R(0.6,2.4),0.08,0.5,R(1.4,2.4));}});
  const crackSharp=g.getImageData(0,0,W,H).data;
  const hc=mkCanvas(W,H),hg=hc.getContext('2d');hg.filter='blur(5px)';hg.drawImage(ck,0,0);const crackHalo=hg.getImageData(0,0,W,H).data;

  const cc=mkCanvas(W,H),gc=cc.getContext('2d'),ic=gc.createImageData(W,H),dc=ic.data;
  const rc=mkCanvas(W,H),gr=rc.getContext('2d'),ir=gr.createImageData(W,H),dr=ir.data;
  const hm=new Float32Array(W*H);
  const surf=new Uint8Array(W*H); // 0=none(ground) 1=gravel shoulder 2=asphalt 3=pothole 4=crack
  const edgeA=new Float32Array(W),edgeB=new Float32Array(W),outA=new Float32Array(W),outB=new Float32Array(W);
  for(let x=0;x<W;x++){const wx=X0+(x+.5)*SX;edgeA[x]=13.05+0.28*fbm(wx*0.5,3.1,3)+0.06*vn(wx*6,1.7);edgeB[x]=20.95-0.28*fbm(wx*0.5,9.7,3)-0.06*vn(wx*6,5.2);outA[x]=12.3+0.22*fbm(wx*1.1,1.1,3);outB[x]=21.7-0.22*fbm(wx*1.1,6.3,3);}
  for(let y=0;y<H;y++){const wz=Z0+(y+.5)*SZ;for(let x=0;x<W;x++){
    const wx=X0+(x+.5)*SX,i=y*W+x,i4=i*4;
    let r,gg,b,h=0,ro=0.9,a=1,s=2;
    if(wz<outA[x]||wz>outB[x]){a=0;s=0;}
    const large=fbm(wx*0.12,wz*0.12,4),med=fbm(wx*0.8,wz*0.8,3),fine=vn(wx*28,wz*28),sp=ih(x,y);
    // asphalt missing (breakups)
    let brk=9;for(const q of breaks){const d=Math.hypot(wx-q.x,wz-q.z)/(q.r*(1+0.38*fbm(wx*1.4+q.x,wz*1.4,3)));if(d<brk)brk=d;}
    const isAsph=wz>edgeA[x]&&wz<edgeB[x]&&brk>1;
    if(a>0&&!isAsph){
      if(brk<1.0){a=0;s=0;}
      else{s=1;const gv=0.2+med*0.05+(sp>0.8?0.08:sp<0.2?-0.05:0);r=gv*1.05;gg=gv*0.95;b=gv*0.8;h=fine*0.6+sp*0.5;ro=0.95;
        const dirt=smooth(-0.2,0.4,large);r=mix(r,0.17,dirt*0.6);gg=mix(gg,0.14,dirt*0.6);b=mix(b,0.09,dirt*0.6);}
    }
    if(a>0&&isAsph){
      let c=0.19+large*0.05+med*0.025+fine*0.012;
      if(sp>0.9)c+=0.07;else if(sp<0.08)c-=0.05;
      r=c;gg=c;b=c*1.03;h=fine*0.35+(sp>0.9?0.3:0);ro=0.86+fine*0.05;
      // markings (worn)
      const wear=fbm(wx*1.6,wz*1.6,3)+(sp-0.5)*0.5;
      let paint=0;
      if(Math.abs(wz-17)<0.055&&((wx+1000)%10)<3)paint=1;
      if(Math.abs(wz-13.55)<0.06||Math.abs(wz-20.45)<0.06)paint=1;
      if(paint&&wear>-0.12){const k=smooth(-0.12,0.25,wear)*0.75;r=mix(r,0.72,k);gg=mix(gg,0.71,k);b=mix(b,0.66,k);h+=0.25*k;ro=mix(ro,0.7,k);}
      // alligator cracking zones
      const az=smooth(0.22,0.45,fbm(wx*0.09+5,wz*0.22,3));
      if(az>0){const v=vor(wx*2.6,wz*2.6);if(v<0.07*az){r*=0.35;gg*=0.35;b*=0.35;h-=1.2;s=4;}else{const pl=ih(Math.floor(wx*2.6),Math.floor(wz*2.6));h+=pl*0.25*az;}}
      // edge dirt / moss drift
      const de=Math.min(wz-edgeA[x],edgeB[x]-wz);const drift=smooth(0.7,0.0,de)*smooth(-0.4,0.2,large);
      r=mix(r,0.16,drift*0.7);gg=mix(gg,0.15,drift*0.7);b=mix(b,0.09,drift*0.7);
      // broken rim around breakups
      if(brk<1.25){const k=smooth(1.25,1.0,brk);c=0.26;r=mix(r,c,k*0.4);gg=mix(gg,c,k*0.4);b=mix(b,c,k*0.4);h+=k*0.5;}
    }
    if(a>0){
      // cracks
      const cs=crackSharp[i4]/255,hl=crackHalo[i4]/255;
      if(s===2||s===4){
        if(cs>0.35){r*=0.28;gg*=0.3;b*=0.27;h-=1.6*cs;s=4;}
        const moss=hl*smooth(-0.3,0.3,med);r=mix(r,0.09,moss*0.75);gg=mix(gg,0.12,moss*0.75);b=mix(b,0.06,moss*0.75);r*=1-hl*0.25;gg*=1-hl*0.25;b*=1-hl*0.25;
      }
      // potholes
      for(const q of potholes){const d=Math.hypot(wx-q.x,wz-q.z)/(q.r*(1+0.3*fbm(wx*2+q.x,wz*2,3)));
        if(d<1){const depth=1-d*d;const wet=d<0.78;r=wet?0.02:0.11+fine*0.03;gg=wet?0.022:0.1;b=wet?0.025:0.085;h=-3*depth+(wet?0:fine*0.4);ro=wet?0.1:0.95;s=3;}
        else if(d<1.18&&s!==0){const k=smooth(1.18,1.0,d);h+=k*0.6;}}
    }
    if(a===0){r=gg=b=0;}
    dc[i4]=clamp(r,0,1)*255;dc[i4+1]=clamp(gg,0,1)*255;dc[i4+2]=clamp(b,0,1)*255;dc[i4+3]=a*255;
    const rv=clamp(ro,0,1)*255;dr[i4]=rv;dr[i4+1]=rv;dr[i4+2]=rv;dr[i4+3]=255;hm[i]=h;surf[i]=s;
  }}
  gc.putImageData(ic,0,0);gr.putImageData(ir,0,0);
  const nm=normalFromHeight(hm,W,H,3.5,false);
  const mat=new THREE.MeshStandardMaterial({map:tex(cc,{wrap:false}),normalMap:tex(nm,{srgb:false,wrap:false}),roughnessMap:tex(rc,{srgb:false,wrap:false}),alphaTest:0.5,normalScale:new THREE.Vector2(1,1)});
  MAT.asphalt=mat;mat.envMapIntensity=0.3;
  const geo=new THREE.PlaneGeometry(ROAD.X1-X0,ROAD.Z1-Z0);geo.rotateX(-Math.PI/2);geo.translate((X0+ROAD.X1)/2,0.03,(Z0+ROAD.Z1)/2);
  // plane UV v=1 at -z side after rotation; canvas row 0 = Z0 → flipY maps row0 to v=1 (top). PlaneGeometry top edge (v=1) is at -z after rotateX(-90). good.
  const m=mesh(geo,mat,{cast:false});
  roadInfo={surf,crackHalo,paths,W,H,SX,SZ,
    at(x,z){const px=Math.floor((x-X0)/SX),py=Math.floor((z-Z0)/SZ);if(px<0||py<0||px>=W||py>=H)return -1;return surf[py*W+px];},
    halo(x,z){const px=Math.floor((x-X0)/SX),py=Math.floor((z-Z0)/SZ);if(px<0||py<0||px>=W||py>=H)return 0;return crackHalo[(py*W+px)*4]/255;}};
  // heaved asphalt slabs around the big breakup (a young tree is growing through it)
  const slabMat=new THREE.MeshStandardMaterial({color:0x5a5a5c,roughness:0.9,map:MAT.concrete.map,normalMap:MAT.concrete.normalMap});
  for(const q of [breaks[0],breaks[2]]){
    for(let i=0;i<7;i++){const a=R(0,Math.PI*2),d=q.r*R(0.75,1.05);
      const sh=new THREE.Shape();const n=R(5,7)|0;for(let k=0;k<n;k++){const aa=k/n*Math.PI*2,rr=R(0.25,0.55);k?sh.lineTo(Math.cos(aa)*rr,Math.sin(aa)*rr):sh.moveTo(Math.cos(aa)*rr,Math.sin(aa)*rr);}
      const gg=new THREE.ExtrudeGeometry(sh,{depth:0.07,bevelEnabled:false});gg.rotateX(-Math.PI/2);
      const s=mesh(gg,MAT.asphaltChunk||(MAT.asphaltChunk=new THREE.MeshStandardMaterial({color:0x3b3b3d,roughness:0.92,normalMap:MAT.concrete.normalMap})));
      s.position.set(q.x+Math.cos(a)*d,0.02,q.z+Math.sin(a)*d);s.rotation.set(R(-0.35,0.35),R(0,6),R(-0.35,0.35));}
  }
}

/* ======================================================================
   Ground, forecourt pad, kerbs, markings
   ====================================================================== */
export function buildGround(){
  // near ground: a disc that dissolves into the far terrain (drawn in its own pass) between 110 and 160 m
  const g=new THREE.CircleGeometry(160,128);g.rotateX(-Math.PI/2);
  {const c=mkCanvas(256,256),cg=c.getContext('2d');const gr=cg.createRadialGradient(128,128,0,128,128,128);gr.addColorStop(0,'#fff');gr.addColorStop(110/160,'#fff');gr.addColorStop(1,'#000');cg.fillStyle=gr;cg.fillRect(0,0,256,256);
   MAT.ground.alphaMap=new THREE.CanvasTexture(c);MAT.ground.alphaHash=true;}
  mesh(g,MAT.ground,{cast:false});
  // pad (slab with visible thickness)
  const padW=PAD.x1-PAD.x0,padD=PAD.z1-PAD.z0;
  const side=box(padW,0.16,padD,MAT.kerb,(PAD.x0+PAD.x1)/2,PAD.y-0.08-0.002,(PAD.z0+PAD.z1)/2,{cast:false});side.castShadow=false;
  planeXZ(PAD.x0,PAD.x1,PAD.z0,PAD.z1,PAD.y,MAT.concrete,4);
  // driveway aprons out to the broken road edge
  for(const [a,b] of [[-11.6,-5.4],[5.4,11.6]]){planeXZ(a,b,PAD.z1-0.01,13.35,0.062,MAT.concrete,4);box(b-a,0.07,1.25,MAT.kerb,(a+b)/2,0.03,12.72,{cast:false});}
  // kerbs (front segments, sides, back)
  const kh=0.16,kw=0.18,ky=PAD.y+kh/2;
  const K=(x0,x1,z0,z1)=>box(Math.max(x1-x0,kw),kh,Math.max(z1-z0,kw),MAT.kerb,(x0+x1)/2,ky,(z0+z1)/2);
  K(PAD.x0,-11.6,PAD.z1-kw,PAD.z1);K(-5.4,5.4,PAD.z1-kw,PAD.z1);K(11.6,PAD.x1,PAD.z1-kw,PAD.z1);
  K(PAD.x0,PAD.x0+kw,PAD.z0,PAD.z1);K(PAD.x1-kw,PAD.x1,PAD.z0,PAD.z1);K(PAD.x0,PAD.x1,PAD.z0,PAD.z0+kw);
  // front planter between driveways: neat, clipped (well kept, unlike the world outside)
  const pl=box(10.4,0.05,0.9,new THREE.MeshStandardMaterial({color:0x2a2118,roughness:1}),0,PAD.y+0.02,11.4,{cast:false});
  K(-5.2,5.2,10.88,10.95+0.1);K(-5.4,-5.2,10.9,PAD.z1);K(5.2,5.4,10.9,PAD.z1);
  const hedgeMat=new THREE.MeshStandardMaterial({color:0x22381b,roughness:0.95});
  const hg=new THREE.BoxGeometry(9.9,0.55,0.62,40,4,4);{const p=hg.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i);const n=fbm(x*3,y*3+z*3,3)*0.05;p.setXYZ(i,x,y+n,z+n);}hg.computeVertexNormals();}
  const hedge=mesh(hg,hedgeMat);hedge.position.set(0,PAD.y+0.3,11.42);
  // line markings: parking bays in front of shop, arrows
  for(let i=0;i<=6;i++){const x=-9+i*3;box(0.1,0.006,4.2,MAT.paintWhite,x,PAD.y+0.003,-8.0,{cast:false});}
  box(0.1,0.006,4.2,MAT.paintWhite,-12.8,PAD.y+0.003,-8.0,{cast:false});
  function arrow(x,z,rot){const s=new THREE.Shape();s.moveTo(-0.12,-1.4);s.lineTo(0.12,-1.4);s.lineTo(0.12,0.3);s.lineTo(0.4,0.3);s.lineTo(0,1.0);s.lineTo(-0.4,0.3);s.lineTo(-0.12,0.3);s.closePath();
    const g=new THREE.ShapeGeometry(s);g.rotateX(-Math.PI/2);const m=mesh(g,MAT.paintWhite,{cast:false});m.position.set(x,PAD.y+0.004,z);m.rotation.y=rot;}
  arrow(-8.5,8.6,0);arrow(8.5,8.6,Math.PI);arrow(0,-3.0,Math.PI/2);arrow(0,3.0,Math.PI/2);
  // yellow hatched no-park zone by the air/water
  for(let i=0;i<6;i++){const m=box(0.12,0.006,1.6,MAT.paintYellowDecal,11.0+i*0.32-0.8,PAD.y+0.003,-1.5,{cast:false});m.rotation.y=0.7;}
}

/* ======================================================================
   Canopy, pump islands & dispensers
   ====================================================================== */
export function buildCanopy(){
  const {x0,x1,z0,z1,y}=CANOPY,w=x1-x0,d=z1-z0;
  // soffit & deck
  const sg=new THREE.PlaneGeometry(w,d);sg.rotateX(Math.PI/2);sg.translate(0,y,0);
  {const uv=sg.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*1,uv.getY(i)*1);}
  const sof=mesh(sg,MAT.soffit,{cast:false});
  mesh(new THREE.BoxGeometry(w,0.4,d),[MAT.cladDark,MAT.cladDark,MAT.deck,MAT.cladDark,MAT.cladDark,MAT.cladDark],{receive:false}).position.set(0,y+0.45,0);
  for(const xx of [-6.5,0,6.5])box(0.5,0.25,0.5,MAT.aluDark,xx,y+0.78,0);
  // fascia with backlit brand
  const fc=fasciaCanvas(2048,106,{logos:2}),fcs=fasciaCanvas(1024,96,{logos:1});
  const fm=signMat(fc,{emi:1.3,dim:0.28}),fms=signMat(fcs,{emi:1.3,dim:0.28});
  const fasciaMats=(m)=>[MAT.tealDark,MAT.tealDark,MAT.tealDark,MAT.tealDark,m,m];
  const front=mesh(new THREE.BoxGeometry(w+0.3,1.05,0.15),fasciaMats(fm));front.position.set(0,y+0.5,z1+0.07);
  const back=mesh(new THREE.BoxGeometry(w+0.3,1.05,0.15),fasciaMats(fm));back.position.set(0,y+0.5,z0-0.07);
  const sideMats=(m)=>[m,m,MAT.tealDark,MAT.tealDark,MAT.tealDark,MAT.tealDark];
  const l=mesh(new THREE.BoxGeometry(0.15,1.05,d+0.3),sideMats(fms));l.position.set(x0-0.07,y+0.5,0);
  const r=mesh(new THREE.BoxGeometry(0.15,1.05,d+0.3),sideMats(fms));r.position.set(x1+0.07,y+0.5,0);
  emissives.canopy.push(fm,fms);
  // edge trim light line under fascia
  const trim=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff4e0,emissiveIntensity:2.2});emissives.canopy.push(trim);
  box(w+0.3,0.04,0.04,trim,0,y-0.03,z1+0.12,{cast:false});box(w+0.3,0.04,0.04,trim,0,y-0.03,z0-0.12,{cast:false});
  // LED floodlight panels (recessed)
  const ledMat=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xf3f6ff,emissiveIntensity:6,roughness:0.3});emissives.canopy.push(ledMat);
  const housing=MAT.aluDark;
  const xs=[-8.4,-6.3,-2.3,0,2.3,6.3,8.4], zs=[-3.6,-1.2,1.2,3.6];
  for(const x of xs)for(const z of zs){box(0.78,0.06,0.78,housing,x,y-0.03,z,{cast:false});box(0.62,0.02,0.62,ledMat,x,y-0.07,z,{cast:false,receive:false});}
  // spotlights (physical intensities, candela) with baked shadows
  const spotPos=[[-4.3,0],[4.3,0]];
  spotPos.forEach(([x,z],i)=>{
    const s=new THREE.SpotLight(0xf1f4ff,260,0,1.4,0.75,2);s.position.set(x,y-0.12,z);s.target.position.set(x*1.05,0,0);
    s.castShadow=true;if(s.castShadow){s.shadow.mapSize.set(1024,1024);s.shadow.bias=-0.0004;s.shadow.normalBias=0.03;s.shadow.camera.near=0.3;s.shadow.camera.far=30;s.shadow.radius=3;}
    world.add(s,s.target);lights.canopy.push(s);});
  // columns
  for(const ix of ISLANDS)for(const cz of [-2.95,2.95]){
    box(0.5,1.25,0.5,MAT.steel,ix,PAD.y+0.18+0.62,cz);
    box(0.46,y-1.43,0.46,MAT.teal,ix,PAD.y+0.18+1.25+(y-1.43)/2,cz);
    box(0.47,0.08,0.47,MAT.amber,ix,PAD.y+0.18+1.29,cz);
  }
}
export function buildPumps(){
  const islandTopY=PAD.y+0.18;
  const priceSets=[['2.79','2.99'],['2.99','2.09'],['2.79','3.19'],['2.09','2.99']];
  let pi=0;
  const grips=[0xd8392b,0xf0b81e,0x1d8fa3,0x111111];
  const hoseMat=MAT.rubber;
  for(const ix of ISLANDS){
    // island kerb (yellow nosing)
    mesh(new THREE.BoxGeometry(1.35,0.18,7.6),[MAT.paintYellow,MAT.paintYellow,MAT.kerb,MAT.kerb,MAT.paintYellow,MAT.paintYellow]).position.set(ix,PAD.y+0.09,0);
    // bollards
    for(const bz of [-4.15,4.15]){const b=cyl(0.1,0.1,1.0,MAT.paintYellow,ix,PAD.y+0.5,bz,16);
      for(let k=0;k<2;k++)cyl(0.103,0.103,0.08,MAT.rubber,ix,PAD.y+0.62+k*0.2,bz,16,{cast:false});}
    for(const pz of [-1.25,1.25]){
      const grp=new THREE.Group();grp.position.set(ix,islandTopY,pz);world.add(grp);
      const add=(geo,mat,x,y,z,opt={})=>{const m=mesh(geo,mat,{parent:grp,...opt});m.position.set(x,y,z);return m;};
      add(new THREE.BoxGeometry(0.56,0.18,1.22),MAT.cladDark,0,0.09,0);
      add(new THREE.BoxGeometry(0.52,1.32,1.16),MAT.steel,0,0.84,0);
      add(new THREE.BoxGeometry(0.54,0.42,1.18),MAT.teal,0,1.71,0);
      // lit header
      const hc=mkCanvas(512,160),hg=hc.getContext('2d');hg.fillStyle='#0f6a7a';hg.fillRect(0,0,512,160);hg.fillStyle='#f6a843';hg.fillRect(0,132,512,14);drawLogo(hg,256,70,76);
      const hm=signMat(hc,{emi:1.4,dim:0.25});emissives.canopy.push(hm);
      add(new THREE.BoxGeometry(0.6,0.36,1.3),[hm,hm,MAT.tealDark,MAT.tealDark,MAT.tealDark,MAT.tealDark],0,2.12,0);
      // screens and nozzles on both faces
      for(const sx of [-1,1]){
        const sc=signMat(pumpScreenCanvas(priceSets[pi%4][sx<0?0:1]),{emi:1.2,dim:0.6,rough:0.15});emissives.canopy.push(sc);
        const scr=add(new THREE.PlaneGeometry(0.42,0.4),sc,sx*0.262,1.62-0.04,0.18,{cast:false});scr.rotation.y=sx*Math.PI/2;
        const kp=add(new THREE.BoxGeometry(0.02,0.28,0.26),MAT.blackGloss,sx*0.265,1.2,-0.28,{cast:false});
        const kps=new THREE.MeshStandardMaterial({color:0x0,emissive:0x6fd3ff,emissiveIntensity:0.6});emissives.canopy.push(kps);
        add(new THREE.PlaneGeometry(0.16,0.09),kps,sx*0.277,1.28,-0.28,{cast:false}).rotation.y=sx*Math.PI/2;
        // nozzle holsters + nozzles + hoses
        for(let k=0;k<3;k++){
          const nz=-0.38+k*0.38;
          add(new THREE.BoxGeometry(0.08,0.16,0.14),MAT.cladDark,sx*0.29,0.98,nz);
          const grip=new THREE.MeshStandardMaterial({color:grips[(k+pi)%4],roughness:0.45});
          add(new THREE.BoxGeometry(0.1,0.2,0.07),grip,sx*0.34,0.95,nz);
          const sp=add(new THREE.CylinderGeometry(0.012,0.012,0.22,8),MAT.alu,sx*0.4,1.03,nz);sp.rotation.z=sx*1.1;
          // hose: from nozzle base down in a loop and back into the pump
          const pts=[new V3(sx*0.33,0.84,nz),new V3(sx*0.46,0.45,nz+0.05),new V3(sx*0.5,0.12,nz+0.1),new V3(sx*0.42,0.2,nz+0.22),new V3(sx*0.3,0.7,nz+0.18),new V3(sx*0.265,1.05,nz+0.12)];
          const curve=new THREE.CatmullRomCurve3(pts);add(new THREE.TubeGeometry(curve,24,0.017,6),hoseMat,0,0,0);
        }
      }
      contactShadow(ix,pz,1.3,2.0,0.55);
      pi++;
    }
    // island extras: bin, squeegee bucket, towel dispenser
    cyl(0.22,0.2,0.85,MAT.tealDark,ix,islandTopY+0.43,3.55,16);cyl(0.235,0.235,0.06,MAT.alu,ix,islandTopY+0.88,3.55,16);
    cyl(0.16,0.13,0.4,MAT.green,ix,islandTopY+0.2,-3.55,14);
    box(0.25,0.35,0.14,MAT.white,ix+0.32,PAD.y+1.6,2.95);
    cyl(0.07,0.07,0.5,MAT.red,ix-0.3,islandTopY+0.25,-2.95,12);
  }
}

/* ======================================================================
   Shop building (lit interior visible through glazing)
   ====================================================================== */
export function buildShop(){
  const {x0,x1,z0,z1,h}=SHOP,w=x1-x0,d=z1-z0,fy=PAD.y;
  box(w,h,0.25,MAT.render,0,fy+h/2,z0+0.125);
  box(0.25,h,d,MAT.render,x0+0.125,fy+h/2,(z0+z1)/2);box(0.25,h,d,MAT.render,x1-0.125,fy+h/2,(z0+z1)/2);
  box(w,0.6,0.27,MAT.cladDark,0,fy+0.3,z0+0.12,{cast:false});
  box(0.27,0.6,d,MAT.cladDark,x0+0.12,fy+0.3,(z0+z1)/2,{cast:false});box(0.27,0.6,d,MAT.cladDark,x1-0.12,fy+0.3,(z0+z1)/2,{cast:false});
  box(w-0.3,0.25,d,MAT.cladDark,0,fy+3.25+0.12,(z0+z1)/2); // ceiling slab
  mesh(new THREE.BoxGeometry(w-0.4,0.18,d-0.4),[MAT.cladDark,MAT.cladDark,MAT.roof,MAT.cladDark,MAT.cladDark,MAT.cladDark]).position.set(0,fy+h-0.3,(z0+z1)/2); // roof
  for(const [cx,cz,cw,cd] of [[0,z0+0.06,w,0.12],[0,z1-0.06,w,0.12],[x0+0.06,(z0+z1)/2,0.12,d],[x1-0.06,(z0+z1)/2,0.12,d]])box(cw+0.04,0.06,cd+0.04,MAT.alu,cx,fy+h+0.03,cz,{cast:false});
  // side wall details: toilets door, downpipes, meter box, hose reel
  box(0.06,2.1,1.0,MAT.tealDark,x0-0.03,fy+1.05,-14.2);box(0.06,2.1,1.0,MAT.tealDark,x0-0.03,fy+1.05,-16.6);
  {const tc=mkCanvas(256,256),g=tc.getContext('2d');g.fillStyle='#0f6a7a';g.fillRect(0,0,256,256);g.fillStyle='#fff';g.font='700 46px Arial';g.textAlign='center';g.fillText('TOILETS',128,232);
    g.beginPath();g.arc(80,50,18,0,7);g.arc(176,50,18,0,7);g.fill();g.fillRect(66,76,28,80);g.beginPath();g.moveTo(176,76);g.lineTo(200,160);g.lineTo(152,160);g.fill();g.fillRect(126,40,4,140);
    const tm=signMat(tc,{emi:0.8,dim:0.5});emissives.shop.push(tm);const p=mesh(new THREE.PlaneGeometry(0.5,0.5),tm,{cast:false});p.position.set(x0-0.07,fy+2.5,-15.4);p.rotation.y=-Math.PI/2;
    const wl=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff0d8,emissiveIntensity:5});emissives.shop.push(wl);box(0.1,0.12,0.3,wl,x0-0.08,fy+2.9,-15.4,{cast:false});
    lightPool(x0-1.6,fy+0.004,-15.4,3.6,4.2,0xffe2bd,0.3);}
  for(const [px,pz] of [[x0-0.08,z0+0.1],[x1+0.08,z0+0.1],[x0-0.08,z1-0.2],[x1+0.08,z1-0.2]])cyl(0.05,0.05,h,MAT.alu,px,fy+h/2,pz,10);
  box(0.25,0.7,0.5,MAT.white,x1+0.13,fy+1.5,-17.5);cyl(0.22,0.22,0.12,MAT.green,x1+0.1,fy+1.0,-13.6,16).rotation.z=Math.PI/2;
  // rooftop plant
  for(const [x,z] of [[-5,-16.5],[-2.8,-16.8],[4.5,-17]]){box(1.3,0.8,0.9,MAT.alu,x,fy+h-0.2+0.4,z);cyl(0.32,0.32,0.05,MAT.aluDark,x,fy+h+0.61,z,16);}
  // front: kickplate, mullions, transom, glazing
  const fz=z1;
  box(w-0.5,0.32,0.18,MAT.cladDark,0,fy+0.16,fz-0.1);
  box(w,0.45,0.25,MAT.cladDark,0,fy+3.25,fz-0.12);
  const glassMat=new THREE.MeshStandardMaterial({color:0x9fb4b8,metalness:0.0,roughness:0.03,transparent:true,opacity:0.14,depthWrite:false,envMapIntensity:1.6});
  const gl=mesh(new THREE.PlaneGeometry(w-0.5,2.72),glassMat,{cast:false,receive:false});gl.position.set(0,fy+0.32+1.36,fz-0.1);
  for(let i=0;i<=10;i++){const x=x0+0.25+i*(w-0.5)/10;box(0.07,2.72,0.14,MAT.aluDark,x,fy+0.32+1.36,fz-0.1);}
  box(w-0.5,0.06,0.14,MAT.aluDark,0,fy+2.42,fz-0.1);
  // sliding doors (frames)
  for(const dx of [-0.55,0.55]){box(1.08,0.06,0.08,MAT.aluDark,dx,fy+2.36,fz-0.02);box(0.05,2.28,0.08,MAT.aluDark,dx-0.53,fy+1.22,fz-0.02);box(0.05,2.28,0.08,MAT.aluDark,dx+0.53,fy+1.22,fz-0.02);}
  box(0.06,2.4,0.3,MAT.cladDark,-1.6,fy+1.2,fz-0.1);box(0.06,2.4,0.3,MAT.cladDark,1.6,fy+1.2,fz-0.1);
  // fascia sign
  const sc=mkCanvas(2048,128),sg=sc.getContext('2d');{const gr=sg.createLinearGradient(0,0,0,128);gr.addColorStop(0,'#0f6a7a');gr.addColorStop(1,'#0a5361');sg.fillStyle=gr;sg.fillRect(0,0,2048,128);sg.fillStyle='#f6a843';sg.fillRect(0,112,2048,10);
    drawLogo(sg,560,58,72);sg.font='700 44px "Segoe UI",Arial,sans-serif';sg.fillStyle='#ffffff';sg.textAlign='center';sg.textBaseline='middle';try{sg.letterSpacing='6px';}catch(e){}sg.fillText('FOOD  ·  COFFEE  ·  OPEN 24/7',1420,62);}
  const sm=signMat(sc,{emi:1.4,dim:0.25});emissives.shop.push(sm);
  mesh(new THREE.BoxGeometry(w+0.4,1.05,0.3),[MAT.tealDark,MAT.tealDark,MAT.tealDark,MAT.tealDark,sm,MAT.tealDark]).position.set(0,fy+h-0.52,fz+0.02);
  // awning over footpath
  box(w+0.6,0.16,1.9,MAT.cladDark,0,fy+3.42,fz+0.95);
  const dl=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff1dc,emissiveIntensity:10});emissives.shop.push(dl);
  for(let i=0;i<6;i++){const x=-7.5+i*3;cyl(0.09,0.09,0.02,dl,x,fy+3.33,fz+1.0,16,{cast:false,receive:false});
    lightPool(x,fy+0.145,fz+1.1,3.2,2.6,0xffe2bd,0.22);}
  // footpath
  box(w+0.6,0.14,1.9,MAT.kerb,0,fy+0.07,fz+0.95,{cast:false});
  planeXZ(x0-0.3,x1+0.3,fz,fz+1.9,fy+0.141,MAT.concrete,4);
  // posters inside glass
  [[-6.6,0],[-4.9,1],[3.6,2],[6.8,0]].forEach(([x,k])=>{const m=signMat(posterCanvas(k),{emi:0.5,dim:0.9,rough:0.6});emissives.shop.push(m);const p=mesh(new THREE.PlaneGeometry(0.62,0.93),m,{cast:false});p.position.set(x,fy+1.35,fz-0.16);});
  // OPEN neon
  const neon=new THREE.MeshStandardMaterial({color:0xff4040,emissive:0xff2a2a,emissiveIntensity:6});emissives.shop.push(neon);
  {const c=mkCanvas(256,96),g=c.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,256,96);g.strokeStyle='#fff';g.lineWidth=7;g.font='700 64px Arial';g.textAlign='center';g.textBaseline='middle';g.strokeText('OPEN',128,50);
    const m=new THREE.MeshBasicMaterial({map:tex(c,{wrap:false}),color:new THREE.Color(5,0.9,0.7),blending:THREE.AdditiveBlending,transparent:true,depthWrite:false});const p=mesh(new THREE.PlaneGeometry(0.9,0.34),m,{cast:false,receive:false});p.position.set(-3.1,fy+2.05,fz-0.2);}
  // --- interior
  planeXZ(x0+0.25,x1-0.25,z0+0.25,fz-0.1,fy+0.005,MAT.tiles,1);
  const ceil=new THREE.PlaneGeometry(w-0.5,d-0.3);ceil.rotateX(Math.PI/2);ceil.translate(0,fy+3.12,(z0+fz)/2);mesh(ceil,MAT.white,{cast:false});
  const intWall=new THREE.MeshStandardMaterial({color:0xe6e2da,roughness:0.85});
  box(w-0.5,3.1,0.02,intWall,0,fy+1.55,z0+0.26,{cast:false});
  const panel=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff6e8,emissiveIntensity:2.5});emissives.shop.push(panel);
  for(const x of [-6,-2,2,6])for(const z of [-17.4,-15.3,-13.3])box(1.2,0.02,0.6,panel,x,fy+3.1,z,{cast:false,receive:false});
  // fridges along back wall
  for(let i=0;i<6;i++){const x=-0.2+i*1.45;box(1.42,2.35,0.75,MAT.cladDark,x,fy+1.175,z0+0.65);
    const fm=new THREE.MeshStandardMaterial({map:tex(fridgeCanvas(40+i),{wrap:false}),emissiveMap:tex(fridgeCanvas(40+i),{wrap:false}),emissive:0xffffff,emissiveIntensity:1.6,roughness:0.15});emissives.shop.push(fm);
    const p=mesh(new THREE.PlaneGeometry(1.3,2.1),fm,{cast:false});p.position.set(x,fy+1.15,z0+1.03);}
  box(8.8,0.35,0.8,new THREE.MeshStandardMaterial({color:0x0c5866,emissive:0x0c5866,emissiveIntensity:0.4}),3.4,fy+2.55,z0+0.65);
  // gondola shelving with products (instanced)
  const prodGeo=new THREE.BoxGeometry(1,1,1);const prodMat=new THREE.MeshStandardMaterial({roughness:0.5});
  const prods=new THREE.InstancedMesh(prodGeo,prodMat,1600);prods.castShadow=true;prods.receiveShadow=true;world.add(prods);let pc=0;
  const pal=[0xd23a2a,0xf2b230,0x2c6fb7,0x2a9a5a,0xf0efe8,0x8a3fb0,0xe8742a,0x1aa3a3,0x3a2a22,0xc9c0a2];const mtx=new THREE.Matrix4(),col=new THREE.Color();
  const gondShelfY=[0.25,0.7,1.15,1.6];
  function gondola(cx,cz,len){box(len,0.15,0.95,MAT.cladDark,cx,fy+0.075,cz);box(len,1.75,0.05,MAT.white,cx,fy+0.95,cz);
    for(const side of [-1,1])for(const sy of gondShelfY){box(len,0.025,0.42,MAT.white,cx,fy+sy,cz+side*0.24,{cast:false});
      let x=cx-len/2+0.05;const fam=pal[(rng()*pal.length)|0];while(x<cx+len/2-0.12&&pc<1600){const sw=R(0.07,0.2),sh=R(0.1,0.32),sd=R(0.12,0.3);
        mtx.makeScale(sw,sh,sd);mtx.setPosition(x+sw/2,fy+sy+0.0125+sh/2,cz+side*(0.08+sd/2));prods.setMatrixAt(pc,mtx);col.setHex(rng()<0.6?fam:pal[(rng()*pal.length)|0]).multiplyScalar(R(0.7,1.05));prods.setColorAt(pc,col);pc++;x+=sw+R(0.005,0.03);}}}
  gondola(3.4,-15.9,4.2);gondola(3.4,-14.1,4.2);gondola(-1.2,-15.0,2.6);
  // wall shelving on right
  for(const sy of [0.4,0.9,1.4,1.9])box(0.4,0.03,5,MAT.white,x1-0.5,fy+sy,-15.5,{cast:false});
  for(const sy of [0.4,0.9,1.4,1.9]){let z=-18;while(z<-13.1&&pc<1600){const sw=R(0.1,0.25),sh=R(0.12,0.38);mtx.makeScale(0.28,sh,sw);mtx.setPosition(x1-0.5,fy+sy+0.015+sh/2,z+sw/2);prods.setMatrixAt(pc,mtx);col.setHex(pal[(rng()*pal.length)|0]).multiplyScalar(R(0.7,1));prods.setColorAt(pc,col);pc++;z+=sw+0.02;}}
  prods.count=pc;prods.instanceMatrix.needsUpdate=true;prods.instanceColor.needsUpdate=true;
  // counter, till, pie warmer, coffee machine
  box(4.2,1.0,0.75,MAT.tealDark,-6.2,fy+0.5,-14.2);box(4.3,0.05,0.85,MAT.white,-6.2,fy+1.02,-14.2);
  box(0.8,1.0,2.6,MAT.tealDark,-8.0,fy+0.5,-15.5);
  box(0.35,0.28,0.04,MAT.blackGloss,-6.8,fy+1.3,-14.2);{const t=new THREE.MeshStandardMaterial({color:0,emissive:0x8fd8ff,emissiveIntensity:1.2});emissives.shop.push(t);const s=mesh(new THREE.PlaneGeometry(0.3,0.22),t,{cast:false});s.position.set(-6.8,fy+1.3,-14.175);}
  const warm=new THREE.MeshStandardMaterial({color:0xffb060,emissive:0xff9a40,emissiveIntensity:2.2,roughness:0.2});emissives.shop.push(warm);
  box(1.0,0.55,0.5,MAT.alu,-4.7,fy+1.32,-14.2);box(0.9,0.42,0.02,warm,-4.7,fy+1.33,-13.94,{cast:false});
  box(0.45,0.6,0.45,MAT.blackGloss,-7.9,fy+1.33,-15.2);
  box(4.8,2.2,0.4,MAT.cladDark,-5.8,fy+1.1,z0+0.5);
  // interior lights: warm-neutral point lights + one shadowed spot throwing the window light out onto the footpath
  {const p=new THREE.PointLight(0xfff0dc,13,13,1.6);p.position.set(0,fy+2.9,-15.6);world.add(p);lights.shop.push(p);}
  const spill=new THREE.SpotLight(0xfff0dc,70,0,0.95,0.9,2);spill.position.set(0,fy+3.0,-17.6);spill.target.position.set(0,0,-8.5);spill.castShadow=true;spill.shadow.mapSize.set(1024,1024);spill.shadow.bias=-0.0004;spill.shadow.normalBias=0.03;spill.shadow.camera.near=0.5;spill.shadow.camera.far=30;world.add(spill,spill.target);lights.shop.push(spill);
  // rear bulkhead light + door, bins and gas cage
  box(1.0,2.1,0.06,MAT.cladDark,4,fy+1.05,z0-0.03);
  const bh=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff0d8,emissiveIntensity:6});emissives.shop.push(bh);
  box(0.3,0.15,0.1,bh,4,fy+2.45,z0-0.07,{cast:false});
  lightPool(4,fy+0.004,z0-1.6,4.5,3.6,0xffe2bd,0.35);
  for(const x of [6.4,7.4]){box(0.6,1.05,0.75,MAT.green,x,fy+0.53,z0-0.7);box(0.64,0.06,0.8,MAT.green,x,fy+1.08,z0-0.68);}
  box(1.6,1.4,0.7,MAT.aluDark,-6,fy+0.7,z0-0.6);
  // ice freezer & LPG cage by shop front
  box(1.2,1.0,0.7,MAT.white,-11.2,fy+0.5,-11.2);{const ic=mkCanvas(256,128),g=ic.getContext('2d');g.fillStyle='#e9f2f7';g.fillRect(0,0,256,128);g.fillStyle='#1d6fb8';g.font='900 72px Arial';g.textAlign='center';g.textBaseline='middle';g.fillText('ICE',128,66);const m=signMat(ic,{emi:0.4,dim:0.8});const p=mesh(new THREE.PlaneGeometry(1.0,0.5),m,{cast:false});p.position.set(-11.2,fy+0.55,-10.84);}
  const cage=new THREE.MeshStandardMaterial({color:0x707a80,metalness:0.8,roughness:0.4,wireframe:true});
  box(1.4,1.5,0.8,cage,-11.2,fy+0.75,-13.6,{cast:false});for(let i=0;i<4;i++)cyl(0.15,0.15,0.9,MAT.red,-11.6+i*0.28,fy+0.45,-13.6,14);
  contactShadow(-11.2,-11.2,1.6,1.1,0.6);contactShadow(-11.2,-13.6,1.8,1.2,0.5);
}

/* ======================================================================
   Pylon price sign, air & water, light poles
   ====================================================================== */
export function buildSigns(){
  const px=11.9,pz=9.6,fy=PAD.y;
  box(1.9,0.5,0.9,MAT.kerb,px,fy+0.25,pz);
  box(0.25,7.2,0.25,MAT.cladDark,px-0.65,fy+3.6,pz);box(0.25,7.2,0.25,MAT.cladDark,px+0.65,fy+3.6,pz);
  const lc=mkCanvas(512,512),lg=lc.getContext('2d');{const gr=lg.createLinearGradient(0,0,0,512);gr.addColorStop(0,'#10707f');gr.addColorStop(1,'#0a5361');lg.fillStyle=gr;lg.fillRect(0,0,512,512);lg.fillStyle='#f6a843';lg.fillRect(0,470,512,24);drawLogo(lg,256,230,110,{sub:true});}
  const lm=signMat(lc,{emi:1.6,dim:0.32});emissives.canopy.push(lm);
  mesh(new THREE.BoxGeometry(1.7,1.7,0.45),[MAT.tealDark,MAT.tealDark,MAT.tealDark,MAT.tealDark,lm,lm]).position.set(px,fy+6.4,pz);
  const pm=signMat(priceCanvas(),{emi:1.5,dim:0.18,rough:0.2});emissives.canopy.push(pm);
  mesh(new THREE.BoxGeometry(1.5,2.35,0.35),[MAT.cladDark,MAT.cladDark,MAT.cladDark,MAT.cladDark,pm,pm]).position.set(px,fy+4.25,pz);
  box(1.75,0.12,0.5,MAT.amber,px,fy+5.5,pz);
  lightPool(px,fy+0.004,pz+1.0,5,4,0x7fd0dc,0.12);
  contactShadow(px,pz,2.6,1.6,0.6);
  // air & water
  const ax=12.3,az=-3.4;box(0.45,1.3,0.35,MAT.teal,ax,fy+0.65,az);box(0.47,0.18,0.37,MAT.amber,ax,fy+1.38,az);
  const aw=mkCanvas(256,128),ag=aw.getContext('2d');ag.fillStyle='#0f6a7a';ag.fillRect(0,0,256,128);ag.fillStyle='#fff';ag.font='800 40px Arial';ag.textAlign='center';ag.fillText('AIR',128,52);ag.fillText('WATER',128,104);
  const am=signMat(aw,{emi:0.9,dim:0.4});emissives.canopy.push(am);const ap=mesh(new THREE.PlaneGeometry(0.42,0.21),am,{cast:false});ap.position.set(ax-0.18,fy+1.05,az);ap.rotation.y=-Math.PI/2;
  const hose=new THREE.CatmullRomCurve3([new V3(ax-0.18,fy+0.8,az+0.1),new V3(ax-0.5,fy+0.3,az+0.3),new V3(ax-0.3,fy+0.05,az+0.6),new V3(ax-0.18,fy+0.5,az-0.1)]);mesh(new THREE.TubeGeometry(hose,30,0.012,6),MAT.rubber);
  contactShadow(ax,az,0.9,0.8,0.55);
  // light poles at forecourt corners (they reach out onto the wild edges)
  [[-12.9,11.4,-0.45],[12.9,-21.1,-2.4],[-12.9,-21.1,2.4]].forEach(([x,z,ang],pi)=>{
    cyl(0.09,0.13,7.4,MAT.aluDark,x,fy+3.7,z,12);box(0.4,0.5,0.4,MAT.kerb,x,fy+0.25,z);
    const ax2=x+Math.sin(ang)*1.1,az2=z+Math.cos(ang)*1.1;
    const arm=mesh(new THREE.CylinderGeometry(0.05,0.05,1.2,8),MAT.aluDark);arm.position.set((x+ax2)/2,fy+7.3,(z+az2)/2);arm.rotation.set(Math.PI/2,0,0);arm.rotation.y=ang;arm.rotateX(0);
    arm.lookAt(ax2,fy+7.3,az2);arm.rotateX(Math.PI/2);
    const head=box(0.65,0.12,0.36,MAT.aluDark,ax2,fy+7.32,az2);head.rotation.y=ang;
    const led=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xeef2ff,emissiveIntensity:16});emissives.canopy.push(led);
    const lp=box(0.5,0.02,0.26,led,ax2,fy+7.25,az2,{cast:false,receive:false});lp.rotation.y=ang;
    if(pi===2){lightPool(ax2+Math.sin(ang)*2,0.1,az2+Math.cos(ang)*2,11,11,0xe8eeff,0.16);return;}
    const s=new THREE.SpotLight(0xe8eeff,320,0,0.95,0.8,2);s.position.set(ax2,fy+7.18,az2);s.target.position.set(ax2+Math.sin(ang)*4.5,0,az2+Math.cos(ang)*4.5);
    s.castShadow=true;s.shadow.mapSize.set(1024,1024);s.shadow.bias=-0.0005;s.shadow.normalBias=0.04;s.shadow.camera.near=0.5;s.shadow.camera.far=40;world.add(s,s.target);lights.poles.push(s);
  });
}

/* ======================================================================
   Abandoned things beyond the kerb: car, dead streetlights, fence, sign
   ====================================================================== */
export function buildDerelict(){
  // rusted sedan, nosed off the road into the verge
  const car=new THREE.Group();car.position.set(-18.2,-0.06,19.9);car.rotation.set(0.04,0.42,-0.05);world.add(car);
  const s=new THREE.Shape();
  s.moveTo(0,0.32);s.lineTo(0,0.72);s.quadraticCurveTo(0.05,0.86,0.35,0.9);s.lineTo(1.25,0.96);s.lineTo(1.85,1.37);s.lineTo(3.05,1.39);s.lineTo(3.65,1.0);s.lineTo(4.35,0.93);s.quadraticCurveTo(4.55,0.86,4.55,0.66);s.lineTo(4.55,0.32);
  s.lineTo(4.05,0.32);s.absarc(3.6,0.32,0.4,0,Math.PI,true);s.lineTo(1.35,0.32);s.absarc(0.9,0.32,0.4,0,Math.PI,true);s.lineTo(0,0.32);
  const eg=new THREE.ExtrudeGeometry(s,{depth:1.62,bevelEnabled:true,bevelThickness:0.06,bevelSize:0.05,bevelSegments:2,curveSegments:10});eg.translate(-2.27,0,-0.81);
  mesh(eg,MAT.rust,{parent:car});
  const winM=new THREE.MeshStandardMaterial({color:0x0a0c0d,roughness:0.15,metalness:0.4,side:THREE.DoubleSide});
  const ws=new THREE.Shape();ws.moveTo(1.35,0.99);ws.lineTo(1.88,1.33);ws.lineTo(3.0,1.35);ws.lineTo(3.52,1.0);ws.closePath();
  for(const zz of [-0.88,0.88]){const g=new THREE.ShapeGeometry(ws);g.translate(-2.27,0,zz);const m=mesh(g,winM,{parent:car,cast:false});if(zz<0)m.rotation.y=0;}
  const wsc=box(0.02,0.72,1.45,winM,1.6-2.27+0.12,1.18,0,{parent:car,cast:false});wsc.rotation.z=-0.98;
  const rw=box(0.02,0.7,1.42,winM,1.1,1.21,0,{parent:car,cast:false});rw.rotation.z=0.99;
  const bump=new THREE.MeshStandardMaterial({color:0x2a2622,roughness:0.7,metalness:0.6});
  box(0.14,0.16,1.78,bump,2.33,0.48,0,{parent:car});box(0.14,0.16,1.78,bump,-2.33,0.48,0,{parent:car});
  const tl=new THREE.MeshStandardMaterial({color:0x4a0a08,roughness:0.25,metalness:0.2});
  for(const z of [-0.62,0.62]){box(0.04,0.16,0.36,tl,2.33,0.74,z,{parent:car,cast:false});box(0.04,0.14,0.3,MAT.glassDark,-2.33,0.72,z,{parent:car,cast:false});}
  box(0.02,0.18,0.42,new THREE.MeshStandardMaterial({color:0x8a8a80,roughness:0.6}),2.34,0.6,0,{parent:car,cast:false});
  for(const [x,z] of [[0.9,-0.82],[0.9,0.82],[3.6,-0.82],[3.6,0.82]]){const w=mesh(new THREE.CylinderGeometry(0.33,0.33,0.2,20),MAT.rubber,{parent:car});w.rotation.x=Math.PI/2;w.position.set(x-2.27,0.26,z);w.scale.set(1,1,0.92);
    const hb=mesh(new THREE.CylinderGeometry(0.17,0.17,0.21,14),MAT.rustWheel,{parent:car});hb.rotation.x=Math.PI/2;hb.position.set(x-2.27,0.26,z);}
  // dead streetlights along the far verge
  for(const [x,z,lean] of [[-29,22.7,0.04],[8,22.8,0.13],[33,22.7,-0.03]]){
    const g=new THREE.Group();g.position.set(x,0,z);g.rotation.set(lean,0,lean*0.6);world.add(g);
    const p=mesh(new THREE.CylinderGeometry(0.08,0.12,8,10),MAT.aluDark,{parent:g});p.position.y=4;
    const a=mesh(new THREE.CylinderGeometry(0.045,0.045,2.2,8),MAT.aluDark,{parent:g});a.position.set(0,7.9,-1.05);a.rotation.x=Math.PI/2-0.12;
    const hd=mesh(new THREE.BoxGeometry(0.3,0.16,0.7),MAT.aluDark,{parent:g});hd.position.set(0,7.98,-2.1);hd.rotation.x=-0.12;
    const lens=mesh(new THREE.PlaneGeometry(0.24,0.6),new THREE.MeshStandardMaterial({color:0x22241f,roughness:0.3}),{parent:g,cast:false});lens.rotation.x=Math.PI/2-0.12;lens.position.set(0,7.89,-2.1);
  }
  // farm fence (post & wire), sagging and broken
  const posts=[];for(let x=-36;x<=36;x+=R(2.6,3.4)){if(rng()<0.12)continue;const z=23.6+R(-0.15,0.15);const lean=[R(-0.15,0.15),R(-0.2,0.2)];
    const p=mesh(new THREE.CylinderGeometry(0.055,0.07,1.25,7),MAT.wood);p.position.set(x,0.55,z);p.rotation.set(lean[0],R(0,3),lean[1]);posts.push(p);}
  const wireMat=new THREE.LineBasicMaterial({color:0x2a2a28});
  for(const hgt of [0.45,0.75,1.05])for(let i=0;i<posts.length-1;i++){if(rng()<0.1)continue;const a=posts[i].position,b=posts[i+1].position;const pts=[];for(let t=0;t<=8;t++){const f=t/8;pts.push(new V3(mix(a.x,b.x,f),hgt+(a.y-0.55)-Math.sin(f*Math.PI)*R(0.05,0.12)*(1+(hgt<0.5?1:0)),mix(a.z,b.z,f)));}
    const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),wireMat);world.add(l);}
  // speed sign, rusted and leaning
  const sg=new THREE.Group();sg.position.set(24,0,22.9);sg.rotation.set(-0.08,0.25,0.12);world.add(sg);
  const pole=mesh(new THREE.CylinderGeometry(0.035,0.035,2.6,8),MAT.aluDark,{parent:sg});pole.position.y=1.3;
  const sp=mesh(new THREE.CircleGeometry(0.38,32),new THREE.MeshStandardMaterial({map:tex(speedSignCanvas(),{wrap:false}),roughness:0.6,metalness:0.2,side:THREE.DoubleSide}),{parent:sg});sp.position.set(0,2.35,0.04);sp.rotation.y=Math.PI;
}

