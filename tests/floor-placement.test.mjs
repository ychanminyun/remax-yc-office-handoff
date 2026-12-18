import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const result = await build({entryPoints:["workspace/floor-placement.ts"],bundle:true,write:false,platform:"node",format:"esm",jsx:"automatic"});
const {placement,resetPositions,insertRoom}=await import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].contents).toString("base64"));
const a={id:"a",x:0,y:0,w:3,h:6};
const b={id:"b",x:3,y:0,w:3,h:6};
test("Floor reset only repositions surviving rooms and keeps custom data",()=>{
  const custom={...b,id:"custom",x:0,y:0};
  const changed={...a,y:12,w:6,h:8,name:"edited",agents:[{id:"new"}]};
  const reset=resetPositions([custom,changed],[a,b]);
  assert.deepEqual(reset,[{...custom,x:3},{...changed,...a}]);
  assert.deepEqual(resetPositions(reset,[a,b]),reset);
  assert.deepEqual(resetPositions([],[a,b]),[]);
});
test("Movement and resizing snap to the same grid within floor bounds",()=>{
  assert.deepEqual(placement(a,"move",2.9,9.2),{x:3,y:9,w:3,h:6});
  assert.deepEqual(placement(b,"size",30,-12),{x:3,y:0,w:9,h:3});
});
const row=[a,b,{...a,id:"c",x:6},{...a,id:"d",x:9}];
const positions=rooms=>rooms.map(r=>[r.x,r.y]);
test("Insert in either direction, preserving room order, sizes and gaps",()=>{
  assert.deepEqual(positions(insertRoom(row,"a",row[2])),[[6,0],[0,0],[3,0],[9,0]]);
  assert.deepEqual(positions(insertRoom(row,"d",b)),[[0,0],[6,0],[9,0],[3,0]]);
  assert.deepEqual(positions(insertRoom(row,"d",{...a,y:10})),[[0,0],[3,0],[6,0],[0,10]]);
  assert.deepEqual(positions(row),[[0,0],[3,0],[6,0],[9,0]]);
});
test("Full row wraps, pushing the next row without restoring hidden rooms",()=>{
  const below={...a,id:"below",y:6};
  const extra={...a,id:"extra",y:12};
  const hidden={...b,id:"hidden",y:6,hidden:true};
  const result=insertRoom([...row,below,extra,hidden],"extra",b);
  assert.deepEqual(positions(result),[[0,0],[6,0],[9,0],[0,6],[3,6],[3,0],[3,6]]);
  assert.equal(result.at(-1),hidden);
});
test("Different room sizes remain in bounds without overlap",()=>{
  const mixed=[a,{...b,w:6},row[3],{...a,id:"e",y:6,h:9}];
  for(const source of mixed) for(let x=0;x<=12-source.w;x++) for(let y=0;y<16;y++){
    const out=insertRoom(mixed,source.id,{...source,x,y});
    out.forEach((r,i)=>{
      assert.ok(r.x>=0 && r.x+r.w<=12 && r.y>=0);
      assert.deepEqual([r.id,r.w,r.h],[mixed[i].id,mixed[i].w,mixed[i].h]);
      for(const s of out.slice(i+1)) assert.ok(r.x+r.w<=s.x || s.x+s.w<=r.x || r.y+r.h<=s.y || s.y+s.h<=r.y);
    });
  }
});
test("Corner resize displaces neighbors, preserves metadata and wraps the last room",()=>{
  const first={...a,name:"market",agents:[{id:"staff"}]};
  const input=[first,...row.slice(1)];
  const expanded=insertRoom(input,"a",placement(a,"size",2,0));
  assert.deepEqual(expanded[0],{...first,w:5});
  assert.deepEqual(positions(expanded),[[0,0],[5,0],[8,0],[0,6]]);
  assert.deepEqual(insertRoom(input,"a",placement(a,"size",0,0)),input);
});
test("Diagonal expansion moves rooms at the bottom edge down and right neighbors sideways",()=>{
  const below={...a,id:"below",y:6};
  const expanded=insertRoom([a,b,below],"a",placement(a,"size",2,3));
  assert.deepEqual(expanded[0],{...a,w:5,h:9});
  assert.deepEqual(positions(expanded),[[0,0],[5,0],[0,9]]);
});
