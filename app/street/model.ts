// Geometry is drawn in metres on an orthographic architectural model.
import { sheetUrl, spriteUrl } from "../../workspace/office-art";
import * as THREE from "three";
import { countStaff,floorDisplayName,type DistrictBuilding,type PublicRoom, type BuildingId, type DistrictPick } from "./district";

const ink = 0x14203a, wood = 0xaa7954, stone = 0xe2caa4, cream = 0xf7f1df;
const red = 0xd53928, road = 0x565964, olive = 0x949669;
type Block = [number, number, number, number, number, number, number];

export function mountDistrict(host: HTMLElement, selected: BuildingId | null, district:DistrictBuilding[], pick: (p: DistrictPick) => void) {
  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: "low-power"});

  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera();
  const meshShape = new THREE.BoxGeometry();
  const material = new THREE.MeshLambertMaterial();
  const batches = new Map<THREE.Group, Block[]>();
  const hitTargets: THREE.Object3D[] = [];
  const textures: THREE.Texture[] = [];
  const extraMaterials: THREE.Material[] = [];
  const flatShape = new THREE.PlaneGeometry();
  const root = new THREE.Group();
  scene.add(root);
  function group(parent: THREE.Group, x=0, y=0, z=0) {
    const g = new THREE.Group();
    g.position.set(x,y,z);
    parent.add(g);
    return g;
  }
  function box(g: THREE.Group, x:number,y:number,z:number,w:number,h:number,d:number,color:number) {
    let blocks = batches.get(g);
    if (!blocks) { blocks=[]; batches.set(g,blocks); }
    blocks.push([x,y,z,w,h,d,color]);
  }
  function panel(g: THREE.Group, texture: THREE.Texture, x:number,y:number,z:number,w:number,h:number,transparent=false) {
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    textures.push(texture);
    const m = new THREE.MeshBasicMaterial({map:texture,transparent});
    extraMaterials.push(m);
    const plane = new THREE.Mesh(flatShape,m);
    plane.position.set(x,y,z);plane.scale.set(w,h,1);g.add(plane);
  }
  function bench(g:THREE.Group,x:number,z:number) {
    box(g,x,.40,z,1.22,.13,.44,wood);box(g,x,.68,z-.18,1.22,.33,.08,wood);
    for(const leg of [-.43,.43])box(g,x+leg,.20,z,.10,.37,.35,ink);
  }
  function tree(g:THREE.Group,x:number,z:number) {
    box(g,x,.15,z,1,.3,1,stone);box(g,x,.83,z,.21,1.4,.21,wood);
    box(g,x,1.65,z,1.08,.86,1.04,olive);box(g,x-.12,2.17,z,.72,.35,.76,0xb5ac77);
  }
  let disposed=false;
  const sprites=new Map<string,THREE.MeshBasicMaterial>();
  function sprite(g:THREE.Group,url:string,x:number,y:number,z:number,w:number,h:number,agent=false){
    let m=sprites.get(url);
    if(!m){
      const texture=new THREE.TextureLoader().load(url,()=>{if(!disposed)draw();});
      texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.NearestFilter;
      if(agent){texture.repeat.set(.25,1/6);texture.offset.set(0,5/6);}
      textures.push(texture);
      m=new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.35,side:THREE.DoubleSide});
      sprites.set(url,m);extraMaterials.push(m);
    }
    const plane=new THREE.Mesh(flatShape,m);plane.position.set(x,y+h/2,z);plane.scale.set(w,h,1);
    plane.rotation.y=-.35;g.add(plane);
  }
  function person(g:THREE.Group,x:number,y:number,z:number,look:number){
    sprite(g,sheetUrl(look),x,y,z,1.35,1.48,true);
  }
  const levelHeight = 2.48;
  const shown=selected?district.filter(b=>b.id===selected):district;
  const hitMaterial = new THREE.MeshBasicMaterial({colorWrite:false, depthWrite:false, transparent:true, opacity:0});
  extraMaterials.push(hitMaterial);
  function hitArea(parent: THREE.Group, y:number, z:number, w:number, h:number, d:number) {
    const hit=new THREE.Mesh(meshShape,hitMaterial);
    hit.scale.set(w,h,d);hit.position.set(0,y,z);parent.add(hit);hitTargets.push(hit);
  }

  // Furniture uses the floor editor's grid, room types and current desk roster.
  function furnish(f:THREE.Group, rooms:PublicRoom[]) {
    const visible = rooms.filter(room=>!room.hidden);
    const rows = Math.max(1,...visible.map(room=>room.y+room.h));
    for(const room of visible) {
      const width=room.w*8.6/12, depth=room.h*4.6/rows;
      const r=group(f,-4.3+(room.x+room.w/2)*8.6/12,.19,-2.3+(room.y+room.h/2)*4.6/rows);
      const tone=new THREE.Color(room.floor);
      box(r,0,.03,0,width*.95,.06,depth*.94,tone.getHex());
      box(r,-width*.475,.14,0,.055,.23,depth*.93,stone);
      box(r,0,.18,-depth*.46,width*.96,.33,.055,cream);
      const furniture=group(r);
      furniture.scale.set(Math.min(width/2,1),Math.min(1,depth/1.2),Math.min(1,depth/1.35));
      if(room.kind==="conference"){
        const w=width*.58;
        box(furniture,0,.41,0,w,.11,.53,wood);
        for(const side of [-1,1]) {
          box(furniture,side*w*.38,.23,0,.10,.31,.4,ink);
          for(const seat of [-1,0,1]) box(furniture,seat*w*.32,.22,side*.43,.23,.22,.24,ink);
        }
      } else if(room.kind==="lounge") {
        box(furniture,-.25,.27,0,.95,.31,.38,0xa45b4c);
        box(furniture,-.25,.47,-.18,.98,.39,.12,0x914c42);
        box(furniture,.46,.26,.25,.39,.2,.36,wood);
      } else if(room.kind==="shared") {
        box(furniture,-.25,.25,-.12,.45,.28,.42,0xb7a486);
        box(furniture,.34,.24,.13,.43,.24,.33,wood);
      } else {
        const staff=room.agents;
        const count=room.kind==="meeting"?1:staff.length;
        const columns=Math.max(1,Math.ceil(Math.sqrt(count*width/depth)));
        const across=Math.min(count,columns);
        for(let seat=0;seat<count;seat++){
          const rowCount=Math.ceil(count/columns);
          const x=((seat%columns+.5)/across-.5)*width*.88, z=((Math.floor(seat/columns)+.5)/rowCount-.5)*depth*.85;
          const desk=group(r,x,.07,z);
          const scale=Math.min(.95,width/(Math.max(1,across)*1.25),depth/(rowCount*1.15));
          desk.scale.setScalar(scale);
          box(desk,0,.37,0,.87,.10,.45,wood);
          for(const side of [-1,1]) box(desk,side*.34,.19,0,.08,.34,.34,ink);
          box(desk,0,.48,-.04,.10,.17,.08,ink);
          box(desk,0,.62,-.04,.43,.27,.06,ink);box(desk,0,.62,.0,.35,.19,.02,0x8dabb0);
          box(desk,0,.21,-.41,.34,.19,.24,ink);
          if(room.kind==="meeting" || staff[seat]?.status==="run" || staff[seat]?.status==="setup"){
            const figure=group(desk,0,.11,-.42);figure.scale.setScalar(1.14);
            person(figure,0,0,0,staff[seat]?.look??1);
          }
        }
      }
    }
  }
  const masks=new Map<string,THREE.Mesh>();
  const maskMaterial=new THREE.MeshBasicMaterial({color:0xff1200,transparent:true,opacity:.22,depthWrite:false});
  extraMaterials.push(maskMaterial);
  let activeMask:THREE.Mesh|undefined;
  function highlight(id?:string){
    const next=id?masks.get(id):undefined;
    if(next===activeMask)return;
    if(activeMask)activeMask.visible=false;
    activeMask=next;
    if(next)next.visible=true;
    draw();
  }
  shown.forEach((building,index)=>{
  const g=group(root,(index-(shown.length-1)/2)*11.6);
  const trim=new THREE.Color(building.color).getHex();
  g.userData.pick={building:building.id};
  g.scale.set(.76,1,.88);
  box(g,0,-.03,0,9.65,.32,5.8,stone);
  building.floors.forEach((floor,i)=>{
    const f=group(g,0,.15+i*levelHeight,0);
    f.userData.pick={building:building.id,floor:floor.id};
    box(f,0,.08,0,9,.16,4.95,cream);
    box(f,0,.07,2.46,9,.12,.07,trim);
    box(f,0,levelHeight*.5,-2.48,9,levelHeight,.12,trim);
    for(const x of [-4.46,4.46])box(f,x,levelHeight*.5,-2.38,.14,levelHeight,.24,cream);
    // A masonry shell on three sides with a single open street-facing elevation.
    const brick=building.color==="#f7f5ee"?0xcda990:trim;
    for(const side of [-1,1]){
      box(f,side*4.44,levelHeight/2,0,.17,levelHeight,4.92,brick);
      for(let row=0;row<7;row++)for(let col=0;col<8;col++){
        const z=-2.16+col*.55+(row%2)*.23;
        if((row+col)%3===0)box(f,side*4.534,.24+row*.32,z,.018,.13,.27,wood);
      }
      for(const z of [-1.25,.67]){
        box(f,side*4.55,1.22,z,.05,1.13,1.04,ink);
        box(f,side*4.59,1.22,z,.045,.94,.85,0x889aa8);
        box(f,side*4.62,1.22,z,.025,.95,.07,ink);
        box(f,side*4.60,.65,z,.16,.11,1.17,ink);
      }
    }
    box(f,0,levelHeight-.07,0,9.22,.17,5.12,ink);
    box(f,0,levelHeight+.025,0,9.25,.085,5.16,cream);
    for(let tile=0;tile<24;tile++){
      box(f,-4.35+tile*.38,levelHeight-.23,2.49,.37,.15,.18,tile%2?cream:trim===0xf7f5ee?0xae7966:trim);
    }
    sprite(f,spriteUrl("whiteboard"),-.7,.84,-2.35,1.24,.85);
    sprite(f,spriteUrl("bookshelf"),3.45,.18,-2.18,.95,1.01);
    sprite(f,spriteUrl("plant-floor"),-4.05,.18,1.95,.66,.83);
    furnish(f,floor.rooms??[]);
    const mask=new THREE.Mesh(flatShape,maskMaterial);
    mask.position.set(0,levelHeight*.5,2.55);mask.scale.set(8.96,levelHeight-.15,1);
    mask.visible=false;mask.renderOrder=5;f.add(mask);masks.set(floor.id,mask);
    hitArea(f,levelHeight*.5,0,9,levelHeight,5.12);
  });
  const top=building.floors.length*levelHeight+.15;
  // The sign sits on the rear wall, keeping the entire front and roof cut open.
  box(g,2.24,top+.34,-1.65,1.38,.53,.88,stone);
  box(g,2.73,top+1.10,-1.54,.05,1.84,.05,ink);
  box(g,2.83,top+2.01,-1.54,.26,.13,.06,red);
  box(g,0,top+.53,-.30,8.8,.96,.28,ink);
  box(g,0,top+1.03,-.30,8.9,.07,.35,stone);
  function lettering(text:string,led:boolean){
    const c=document.createElement("canvas");
    c.width=1024;c.height=128;
    const ctx=c.getContext("2d")!;
    const font = `800 ${led ? 100 : 88}px "Pretendard Variable", system-ui, sans-serif`;
    function paint() {
      ctx.fillStyle=led?"#000e35":"#f7f5ee";ctx.fillRect(0,0,c.width,c.height);
      ctx.font=font;
      ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillStyle=led?"#f7f5ee":"#000e35";ctx.fillText(text,512,66,960);
      if(led){
        ctx.fillStyle="rgba(0,14,53,.18)";
        for(let x=0;x<c.width;x+=6)ctx.fillRect(x,0,1,c.height);
        for(let y=0;y<c.height;y+=6)ctx.fillRect(0,y,c.width,1);
      }
    }
    paint();
    const texture = new THREE.CanvasTexture(c);
    if (!document.fonts.check(font, text)) {
      void document.fonts.load(font, text).then(() => {
        if (disposed) return;
        paint();
        texture.needsUpdate = true;
        draw();
      }, () => { /* Keep the fallback texture if the font request fails. */ });
    }
    return texture;
  }
  panel(g,lettering(building.name,true),0,top+.54,-.14,7.55,.94);
  const countLabel=building.floors.length+"개 층 · 직원 "+countStaff(building.floors)+"명";
  box(g,0,top+1.57,-.3,5.9,.79,.17,ink);
  panel(g,lettering(countLabel,false),0,top+1.57,-.2,5.78,.72);
  hitArea(g,top+.85,-.25,9,2.15,.45);
  bench(g,-3.6,3.08);person(g,-2.25,.18,3.10,8);
  });
  const ground=group(root);
  const width=selected?12:Math.max(25,15+(shown.length-1)*11.6);
  box(ground,0,-.35,.85,width,.23,8.6,0xb19f84);
  box(ground,0,-.36,3.18,width*1.48,.18,1.5,olive);
  box(ground,0,-.48,7.44,width*1.48,.18,1.45,stone);
  for(let x=-width*.69;x<width*.74;x+=4.2){if(Math.abs(x)>4.7)tree(ground,x,3.03);}
  box(ground,0,-.19,3.62,width*1.48,.19,1.1,cream);
  box(ground,0,-.24,5.5,width*1.48,.22,2.7,road);
  for(let x=-width*.74+.65;x<width*.74;x+=1.5)box(ground,x,-.116,5.44,.79,.018,.065,cream);
  for(const x of selected?[-4,4]:[-9,0,9]){
    box(ground,x,1,3.6,.09,2.22,.09,ink);box(ground,x,2.12,3.82,.10,.12,.54,ink);
    box(ground,x,2.05,4.05,.24,.1,.2,cream);
  }
  let tram: THREE.Group|undefined;
  if(!selected){
    // A cross street, pavement markings and a moving TTC-inspired streetcar.
    box(ground,-5.6,-.13,-.4,1.05,.31,7.6,road);
    for(let z=-3;z<2.8;z+=1.2)box(ground,-5.6,.033,z,.05,.012,.52,cream);
    for(let i=0;i<8;i++)box(ground,-6.15+i*.16,-.045,3.2,.08,.02,.65,cream);
    tram=group(root,-3,.07,5.85);
    box(tram,0,.36,0,2.32,.64,.67,red);box(tram,0,.75,0,2.2,.17,.64,cream);
    for(let i=0;i<6;i++)box(tram,-.94+i*.38,.58,.343,.30,.23,.02,ink);
    for(const x of [-.82,.82])box(tram,x,.04,.0,.32,.24,.54,ink);
  }
  const matrix=new THREE.Matrix4(), colour=new THREE.Color();
  const instances:THREE.InstancedMesh[]=[];
  for(const [g,blocks] of batches){
    const mesh=new THREE.InstancedMesh(meshShape,material,blocks.length);
    blocks.forEach(([x,y,z,w,h,d,color],i)=>{
      matrix.makeScale(w,h,d).setPosition(x,y,z);mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,colour.setHex(color));
    });
    g.add(mesh);instances.push(mesh);
  }
  scene.add(new THREE.HemisphereLight(0xfffaed,0xc5b59f,2));
  const sun=new THREE.DirectionalLight(0xffefcf,2.25);sun.position.set(-10,18,11);scene.add(sun);
  const highest=Math.max(1,...shown.map(b=>b.floors.length))*levelHeight;
  const focus=new THREE.Vector3(0,highest*.5,.55);
  camera.position.copy(focus).addScaledVector(new THREE.Vector3(-9,4.25,19).normalize(),Math.max(26,width+highest));
  camera.lookAt(focus);camera.near=.1;camera.far=Math.max(90,width*2+highest*2);
  function draw(){renderer.render(scene,camera);}
  function resize(){
    const {width:w,height:h}=host.getBoundingClientRect();
    if(!w||!h)return;
    const aspect=w/h;
    // On portrait screens frame the occupied lots and crop the distant pavement.
    const occupiedWidth=12+Math.max(0,shown.length-1)*11.6;
    const framingWidth=aspect<1?occupiedWidth:width;
    const span=Math.max((highest+3.8)*(selected?1.15:1.55),framingWidth/aspect*1.13);
    camera.left=-span*aspect/2;camera.right=-camera.left;camera.top=span/2;camera.bottom=-span/2;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,3,Math.sqrt(12500000/(w*h))));
    renderer.setSize(w,h,false);draw();
  }
  const ray=new THREE.Raycaster();
  function target(e:PointerEvent){
    const b=host.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),camera);
    let obj:THREE.Object3D|null=ray.intersectObjects(hitTargets,false)[0]?.object ?? null;
    while(obj && !obj.userData.pick) obj=obj.parent;
    return obj?.userData.pick as DistrictPick|undefined;
  }
  let startX=0,startY=0;
  function down(e:PointerEvent){startX=e.clientX;startY=e.clientY;}
  function up(e:PointerEvent){if(e.button || Math.hypot(e.clientX-startX,e.clientY-startY)>6)return;const t=target(e);if(t)pick(t);}
  const tip=document.createElement("div");
  tip.className="floor-tip";tip.setAttribute("role","tooltip");tip.hidden=true;host.append(tip);
  function leave(){highlight();tip.hidden=true;host.style.cursor="";}
  function move(e:PointerEvent){
    const t=target(e);
    if(!t){leave();return;}
    highlight(e.pointerType==="touch"?undefined:t.floor);
    host.style.cursor="pointer";
    const building=shown.find(b=>b.id===t.building)!;
    const i=building.floors.findIndex(f=>f.id===t.floor);
    if(e.pointerType==="touch" || i<0){tip.hidden=true;return;}
    tip.textContent=(i+1)+"층 · "+floorDisplayName(building.floors[i]);tip.hidden=false;
    const rect=host.getBoundingClientRect();
    tip.style.left=Math.max(4,Math.min(e.clientX-rect.left+12,rect.width-tip.offsetWidth-4))+"px";
    tip.style.top=Math.max(4,e.clientY-rect.top-tip.offsetHeight-10)+"px";
  }
  const canvas=renderer.domElement;
  host.appendChild(canvas);resize();
  host.addEventListener("pointerleave",leave);host.addEventListener("pointercancel",leave);
  const observer=new ResizeObserver(resize);observer.observe(host);
  host.addEventListener("pointerdown",down);host.addEventListener("pointerup",up);host.addEventListener("pointermove",move);
  if(tram && !matchMedia("(prefers-reduced-motion: reduce)").matches){
    let last=0;
    renderer.setAnimationLoop((t)=>{if(document.hidden || t-last<50)return;last=t;tram!.position.x=Math.sin(t/6400)*7.6;draw();});
  }
  return ()=>{
    disposed=true;tip.remove();host.removeEventListener("pointerleave",leave);host.removeEventListener("pointercancel",leave);observer.disconnect();renderer.setAnimationLoop(null);
    host.removeEventListener("pointerdown",down);host.removeEventListener("pointerup",up);host.removeEventListener("pointermove",move);
    instances.forEach(m=>m.dispose());meshShape.dispose();flatShape.dispose();material.dispose();
    new Set(textures).forEach(t=>t.dispose());extraMaterials.forEach(m=>m.dispose());
    renderer.dispose();renderer.forceContextLoss();canvas.remove();
  };
}
