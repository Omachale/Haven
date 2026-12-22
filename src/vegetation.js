import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GeoBuf, PAD, R, ROAD, V3, addWind, bufToGeo, clamp, cylBetween, fbm, mesh, mix, mulberry32, potholes, rng, smooth, world } from './core.js';
import { roadInfo } from './station.js';
import { MAT, leafAtlas } from './textures.js';

/* ======================================================================
   Vegetation: trees, cabbage trees, harakeke (flax), shrubs, grass
   ====================================================================== */
export const LEAF={buf:GeoBuf(),idx:0};
export function addLeafCard(c,p,size,atlas,tint,flex){
  const b=LEAF.buf;const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(R(0,6.28),R(0,6.28),R(0,6.28)));
  const ax=new V3(1,0,0).applyQuaternion(q).multiplyScalar(size/2),ay=new V3(0,1,0).applyQuaternion(q).multiplyScalar(size/2);
  const cn=new V3(0,0,1).applyQuaternion(q);const out=new V3().subVectors(p,c);out.y+=0.25*size;out.normalize();
  const n=new V3().copy(cn).multiplyScalar(cn.dot(out)>=0?0.25:-0.25).add(out).normalize();
  const u0=atlas*0.5,u1=u0+0.5;const base=b.pos.length/3;
  const corners=[[-1,-1,u0,0],[1,-1,u1,0],[1,1,u1,1],[-1,1,u0,1]];
  for(const [sx,sy,u,v] of corners){const v3=new V3().copy(p).addScaledVector(ax,sx).addScaledVector(ay,sy);b.pos.push(v3.x,v3.y,v3.z);b.nor.push(n.x,n.y,n.z);b.uv.push(u,v);
    const shade=0.55+0.45*clamp((v3.y-c.y)/2+0.5,0,1);b.col.push(tint.r*shade,tint.g*shade,tint.b*shade);b.flex.push(flex+(sy>0?0.12:0));}
  b.idx.push(base,base+1,base+2,base,base+2,base+3);
}
export const BARK=[];
export function broadleafTree(x,z,height,{lean=0.08}={}){
  const geos=[],clusters=[];const tint=new THREE.Color().setHSL(R(0.22,0.3),R(0.35,0.55),R(0.38,0.55));
  function branch(p,dir,len,r,depth){let cur=p.clone(),d=dir.clone();const segs=depth===0?4:3;
    for(let s=0;s<segs;s++){d.add(new V3(R(-.18,.18),R(-.04,.12),R(-.18,.18))).normalize();const nxt=cur.clone().addScaledVector(d,len/segs);
      const r0=r*(1-s/segs*0.35),r1=r*(1-(s+1)/segs*0.35);geos.push(cylBetween(cur,nxt,r0,r1,depth===0?9:depth===1?7:5));cur=nxt;
      if(depth>=2&&s>0)clusters.push(cur.clone());}
    if(depth>=3||r<0.025){clusters.push(cur.clone());return;}
    const n=depth===0?(R(3,5)|0):(R(2,4)|0);
    for(let i=0;i<n;i++){const axis=new V3(R(-1,1),0,R(-1,1)).normalize();const cd=d.clone().applyAxisAngle(axis,R(0.45,0.95));cd.y+=0.25;cd.normalize();
      const start=i===0||depth>0?cur:p.clone().lerp(cur,R(0.6,0.9));branch(start,cd,len*R(0.62,0.8),r*0.62,depth+1);}
  }
  const dir=new V3(R(-lean,lean),1,R(-lean,lean)).normalize();
  branch(new V3(x,-0.1,z),dir,height*0.42,height*0.032,0);
  const merged=mergeGeometries(geos);BARK.push(merged);
  for(const c of clusters){const cnt=R(9,14)|0;for(let i=0;i<cnt;i++){const p=new V3(R(-1,1),R(-0.7,1),R(-1,1)).normalize().multiplyScalar(R(0.2,1.15)).add(c);
    addLeafCard(c,p,R(0.9,1.35),0,tint,clamp((p.y)/height,0.2,1));}}
}
export const STRAPS=GeoBuf();
export function addStrap(root,dir,len,wid,droop,c0,c1,flex0,segs=6,tipW=0.15){
  const b=STRAPS;const side=new V3().crossVectors(dir,new V3(0,1,0));if(side.lengthSq()<1e-4)side.set(1,0,0);side.normalize();
  const base=b.pos.length/3;let prev=root.clone();
  for(let i=0;i<=segs;i++){const t=i/segs;const p=new V3().copy(root).addScaledVector(dir,len*t);p.y-=droop*len*t*t;
    const tg=i<segs?null:null;const w=wid*(1-(1-tipW)*Math.pow(t,1.6))/2;
    const nx=new V3().crossVectors(side,new V3().subVectors(p,prev).lengthSq()>0?new V3().subVectors(p,prev).normalize():dir).normalize();if(nx.y<0)nx.negate();nx.lerp(new V3(0,1,0),0.35).normalize();
    for(const s of [-1,1]){const v=new V3().copy(p).addScaledVector(side,s*w);b.pos.push(v.x,v.y,v.z);b.nor.push(nx.x,nx.y,nx.z);b.uv.push((s+1)/2,t);
      b.col.push(mix(c0.r,c1.r,t),mix(c0.g,c1.g,t),mix(c0.b,c1.b,t));b.flex.push(flex0+t*t*(1-flex0));}
    if(i>0){const a=base+(i-1)*2;b.idx.push(a,a+1,a+3,a,a+3,a+2);}prev=p;}
}
export function cabbageTree(x,z,height){
  const geos=[];const trunkTop=new V3(x+R(-0.3,0.3),height*R(0.55,0.68),z+R(-0.3,0.3));
  geos.push(cylBetween(new V3(x,-0.1,z),trunkTop,height*0.035,height*0.025,8));
  const heads=R(1,4)|0;const tips=[];
  for(let i=0;i<heads;i++){const d=new V3(R(-0.7,0.7),1,R(-0.7,0.7)).normalize();const L=height*R(0.28,0.42);const tip=trunkTop.clone().addScaledVector(d,L);geos.push(cylBetween(trunkTop,tip,height*0.022,height*0.016,6));tips.push(tip);}
  BARK.push(mergeGeometries(geos));
  const g0=new THREE.Color(0.11,0.14,0.05),g1=new THREE.Color(0.32,0.36,0.14),d0=new THREE.Color(0.22,0.17,0.1),d1=new THREE.Color(0.4,0.33,0.2);
  for(const t of tips){for(let i=0;i<90;i++){const el=Math.acos(R(-0.45,1));const az=R(0,6.28);const dir=new V3(Math.sin(el)*Math.cos(az),Math.cos(el),Math.sin(el)*Math.sin(az));
      addStrap(t,dir,R(0.55,0.85),R(0.035,0.05),R(0.05,0.35)+(dir.y<0.3?0.4:0),g0,g1,0.25,4,0.1);}
    for(let i=0;i<34;i++){const az=R(0,6.28);const dir=new V3(Math.cos(az)*0.35,-1,Math.sin(az)*0.35).normalize();addStrap(t.clone().add(new V3(0,-0.05,0)),dir,R(0.5,0.75),0.035,0.0,d0,d1,0.1,3,0.3);}}
}
export function flax(x,z,size){
  const g0=new THREE.Color(0.06,0.09,0.035),g1=new THREE.Color(0.17,0.2,0.08),r1=new THREE.Color(0.24,0.12,0.06);
  const fans=R(4,7)|0;
  for(let f=0;f<fans;f++){const az=R(0,6.28),ox=Math.cos(az)*R(0,0.25)*size,oz=Math.sin(az)*R(0,0.25)*size;const n=R(5,8)|0;
    for(let i=0;i<n;i++){const spread=(i/(n-1)-0.5)*R(0.6,1.1);const el=Math.abs(spread)*0.9+R(0.05,0.2);const a=az+R(-0.15,0.15);
      const dir=new V3(Math.sin(el)*Math.cos(a)+spread*0.25*Math.sin(a),Math.cos(el),Math.sin(el)*Math.sin(a)-spread*0.25*Math.cos(a)).normalize();
      addStrap(new V3(x+ox,0,z+oz),dir,size*R(1.0,1.9),R(0.06,0.09),R(0.12,0.4),g0,rng()<0.3?r1:g1,0.0,7,0.08);}}
  // flower stalks
  const stalks=R(0,3)|0;for(let i=0;i<stalks;i++){const top=new V3(x+R(-0.5,0.5),size*R(1.9,2.7),z+R(-0.5,0.5));BARK.push(cylBetween(new V3(x,0,z),top,0.025,0.012,5));
    for(let k=0;k<5;k++){const p=new V3(x,0,z).lerp(top,0.6+k*0.08);const d=new V3(R(-1,1),R(0.2,0.8),R(-1,1)).normalize();BARK.push(cylBetween(p,p.clone().addScaledVector(d,0.25),0.012,0.006,4));}}
}
export function shrub(x,z,radius,{small=true}={}){
  const tint=new THREE.Color().setHSL(R(0.2,0.3),R(0.3,0.5),R(0.35,0.55));const c=new V3(x,radius*0.55,z);
  const cnt=(radius*radius*55)|0;
  for(let i=0;i<cnt;i++){const d=new V3(R(-1,1),R(-0.3,1),R(-1,1)).normalize().multiplyScalar(Math.pow(R(0.2,1),0.6)*radius);d.y*=0.8;const p=c.clone().add(d);if(p.y<0.08)p.y=0.08+R(0,0.1);
    addLeafCard(c,p,R(0.5,0.85),small?1:0,tint,clamp(p.y/radius,0,1)*0.5);}
}
export let grassMesh=null;
export function buildVegetation(){
  // keep-out tests
  const onPad=(x,z,m=0)=>x>PAD.x0-m&&x<PAD.x1+m&&z>PAD.z0-m&&z<PAD.z1+m;
  const onRoadSolid=(x,z)=>{const s=roadInfo.at(x,z);return s===2||s===4||s===3;};
  const onAprons=(x,z)=>z<13.5&&z>PAD.z1-0.1&&((x>-11.8&&x<-5.2)||(x>5.2&&x<11.8));
  const clear=(x,z,m=0.3)=>!onPad(x,z,m)&&!onRoadSolid(x,z)&&!onAprons(x,z);
  // trees
  const treeSpots=[[-19,-27,10],[-8,-29,11],[4,-27.5,9],[16,-29,10.5],[24,-23,8.5],[-26,-16,10],[-21,-6,8],[22,-12,9],[-27,3,9],[19,-3.5,7],[-33,-28,11],[30,-31,10],[-17,30,9],[-33,28,8]];
  treeSpots.forEach(([x,z,h])=>broadleafTree(x+R(-1,1),z+R(-1,1),h*R(0.9,1.1)));
  broadleafTree(-4.3,20.0,3.6,{lean:0.15}); // sapling through the broken road
  [[-16.5,-11],[17,7],[-18,16],[21,-20],[-24,-22],[10,29],[28,26],[-9.5,26.5]].forEach(([x,z])=>cabbageTree(x,z,R(4,6.2)));
  // flax clumps hugging the station kerb line & across the road
  [[-14.6,-2],[-14.5,6],[-14.8,-15],[14.6,-8],[14.7,2.5],[14.5,10.2],[-6.5,-22.8],[2,-22.6],[10,-23],[-13.6,12.9],[14,13.1],[-7.5,24.4],[3,24.6],[15,24.2],[-24,23],[27,24.8],[-30,13],[-17,13.2]].forEach(([x,z])=>flax(x+R(-0.3,0.3),z+R(-0.3,0.3),R(0.75,1.1)));
  // shrubs
  for(let i=0;i<70;i++){let x,z,t=0;do{const a=R(0,6.28),d=R(14.5,40);x=Math.cos(a)*d;z=Math.sin(a)*d-4;t++;}while(!clear(x,z,1.2)&&t<50);
    if(t>=50)continue;if(x>12&&z>14&&rng()<0.6)continue;shrub(x,z,R(0.6,1.6),{small:rng()<0.6});}
  for(let i=0;i<10;i++){const x=R(-13,13),z=R(-23.5,-22.2);shrub(x,z,R(0.6,1.1));}
  // build meshes
  const leafTex=leafAtlas();
  const leafMat=addWind(new THREE.MeshLambertMaterial({map:leafTex,alphaTest:0.45,alphaToCoverage:true,side:THREE.DoubleSide,vertexColors:true}),{amp:0.07,freq:0.9,flutter:0.025});
  leafMat.color.setScalar(1.35);const leaves=mesh(bufToGeo(LEAF.buf),leafMat);leaves.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:leafTex,alphaTest:0.45});
  const strapMat=addWind(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}),{amp:0.12,freq:1.1,flutter:0.01});
  strapMat.color.setScalar(1.35);mesh(bufToGeo(STRAPS),strapMat);
  const barkGeo=mergeGeometries(BARK.map(g=>{g.deleteAttribute&&0;return g;}));mesh(barkGeo,MAT.bark);
  // grass tufts (instanced)
  const tuft=GeoBuf();const tr=mulberry32(5);
  for(let bl=0;bl<6;bl++){const a=tr()*6.28,lean=0.15+tr()*0.45,rad=tr()*0.08;const ox=Math.cos(a)*rad,oz=Math.sin(a)*rad;const dir=new V3(Math.cos(a)*lean,1,Math.sin(a)*lean);
    const h=0.6+tr()*0.4,w=0.022+tr()*0.012;const side=new V3(-Math.sin(a),0,Math.cos(a));const base=tuft.pos.length/3;const S=3;
    for(let i=0;i<=S;i++){const t=i/S;const p=new V3(ox+dir.x*t*h*0.5,t*h,oz+dir.z*t*h*0.5);p.x+=dir.x*t*t*h*0.6;p.z+=dir.z*t*t*h*0.6;p.y-=t*t*h*lean*0.4;
      const ww=w*(1-t*0.92);for(const s of [-1,1]){tuft.pos.push(p.x+side.x*ww*s,p.y,p.z+side.z*ww*s);tuft.nor.push(dir.x*0.3,1,dir.z*0.3);tuft.uv.push((s+1)/2,t);
        const k=0.25+0.75*t;tuft.col.push(0.16*k+0.03,0.2*k+0.03,0.08*k+0.02);tuft.flex.push(t*t);}
      if(i>0){const q=base+(i-1)*2;tuft.idx.push(q,q+1,q+3,q,q+3,q+2);}}}
  const tg=bufToGeo(tuft);
  const grassMat=addWind(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}),{amp:0.14,freq:1.3,flutter:0.01});
  grassMat.color.setScalar(1.3);const MAXG=17000;const buckets=new Map();
  const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),sc=new V3(),pos=new V3(),col=new THREE.Color();let n=0;
  const place=(x,z,hs,ws,dry)=>{if(n>=MAXG)return;q.setFromAxisAngle(new V3(0,1,0),R(0,6.28));sc.set(ws,hs,ws);pos.set(x,0,z);m4.compose(pos,q,sc);
    col.setRGB(mix(1,1.6,dry),mix(1,1.3,dry),mix(1,1.05,dry)).multiplyScalar(R(0.6,0.95));
    const key=Math.floor(x/9)+','+Math.floor(z/9);let b=buckets.get(key);if(!b){b={m:[],c:[]};buckets.set(key,b);}b.m.push(m4.clone());b.c.push(col.clone());n++;};
  // wild field
  let tries=0;while(n<13500&&tries<200000){tries++;const a=R(0,6.28),d=Math.sqrt(R(0,1))*36;const x=Math.cos(a)*d,z=Math.sin(a)*d-2;
    if(!clear(x,z,0.05))continue;const dens=0.35+0.65*smooth(-0.35,0.25,fbm(x*0.12,z*0.12,3));if(rng()>dens)continue;
    const near=smooth(36,26,d);if(rng()>0.35+near)continue;
    const dry=smooth(0.1,0.5,fbm(x*0.08+9,z*0.08,3));place(x,z,R(0.35,0.95)*(0.7+dens*0.5),R(0.8,1.5),dry);}
  // hugging the station kerb (contrast line)
  for(let i=0;i<1000;i++){const side=(rng()*4)|0;let x,z;if(side===0){x=PAD.x0-R(0.05,0.6);z=R(PAD.z0,PAD.z1);}else if(side===1){x=PAD.x1+R(0.05,0.6);z=R(PAD.z0,PAD.z1);}else if(side===2){x=R(PAD.x0,PAD.x1);z=PAD.z0-R(0.05,0.6);}else{x=R(PAD.x0,PAD.x1);z=R(12.15,12.5);}
    if(!clear(x,z,0.02))continue;place(x,z,R(0.3,0.8),R(0.8,1.3),R(0,0.4));}
  // weeds in road cracks, potholes and breakups
  let ct=0;while(ct<70000&&n<MAXG){ct++;const x=R(ROAD.X0,ROAD.X1),z=R(12,22);const s=roadInfo.at(x,z);
    if(s===0||s===1){if(rng()<0.25)place(x,z,R(0.3,0.75),R(0.8,1.3),R(0,0.6));continue;}
    if(onAprons(x,z))continue;
    if(s===4||(s===2&&roadInfo.halo(x,z)>0.55)){if(rng()<0.12)place(x,z,R(0.12,0.4),R(0.5,1.0),R(0.1,0.7));}}
  for(const b of buckets.values()){const im=new THREE.InstancedMesh(tg,grassMat,b.m.length);im.receiveShadow=true;im.castShadow=false;
    b.m.forEach((mm,i)=>{im.setMatrixAt(i,mm);im.setColorAt(i,b.c[i]);});im.computeBoundingSphere();im.boundingSphere.radius+=1;world.add(im);}
}

