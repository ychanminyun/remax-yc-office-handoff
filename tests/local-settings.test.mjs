import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

test("local browser migration skips demos and empty staff, retries failures, captures old desks and coalesces concurrent hydration",async()=>{
 const bundle=await build({entryPoints:["workspace/local-settings.ts"],bundle:true,platform:"node",format:"esm",write:false,plugins:[{name:"browser",setup(b){
   b.onResolve({filter:/team-directory$|share-preview$|demo-view$/},a=>({path:a.path,namespace:"mock"}));
   b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`export const teamApi=(...args)=>globalThis.requestLocal(...args),sharePreview=false,inDemo=()=>globalThis.demo,officeStorageKey=k=>k,officeLocal={getItem:key=>globalThis.storage[key]};`}));
 }}]});
 const {syncLocal,takeLocalSyncNotice}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 globalThis.window={};
 const a={id:"a",name:"a",memory:"saved",plugins:[],ai:"claude"};
 const r={id:"room",name:"dept",rules:"review",agents:[a,{id:"old",name:"old"},{id:"b",name:"b"}]};
 globalThis.storage={"yc-floor-v1:yt":JSON.stringify({version:2,rooms:[r]}),"yc-floor-v1:kr":JSON.stringify([r])};
 const calls=[];
 let retry=true;
 globalThis.requestLocal=async(path,item)=>{
   assert.ok(path.endsWith("team=yt"));
   if(retry){retry=false;throw Error("offline")}
   if(!item)return {rooms:[{agents:[a,{id:"b"}]}]};
   calls.push(item);return {archived:item.id==="old"};
 };
 globalThis.demo=true;
 assert.equal(await syncLocal("yt"),0);
 globalThis.demo=false;
 await assert.rejects(syncLocal("yt"),/offline/);
 assert.deepEqual(await Promise.all([syncLocal("yt"),syncLocal("yt")]),[1,1]);
 assert.equal(takeLocalSyncNotice(["yt"]),true);
 await syncLocal("yt");
 assert.equal(takeLocalSyncNotice(["yt"]),false);
 assert.deepEqual(calls.map(c=>c.id),["room","a","old"]);
 assert.equal(calls[1].context.memory,"saved");
 assert.equal(calls[1].ai,"claude");
});
