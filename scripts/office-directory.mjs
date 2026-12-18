import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { writeFile, rename } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Keep only public directory descriptions and provider-issued listing URLs.
async function openaiApps() {
  const proc = spawn("codex", ["app-server", "--enable", "apps"], { stdio: ["pipe","pipe","ignore"] });
  const reader = createInterface({ input: proc.stdout });
  const results = new Map();
  const deadline = setTimeout(() => proc.kill(), 100000);
  const send = (v) => proc.stdin.write(JSON.stringify({ jsonrpc:"2.0", ...v }) + "\n");
  const page = cursor => send({id:2, method:"app/list", params:{limit:500, cursor}});
  try {
    const failure = new Promise((_, reject) => proc.once("error", reject));
    const collect = async () => {
      send({id:1,method:"initialize",params:{clientInfo:{name:"office_directory",version:"1.0.0"},capabilities:{experimentalApi:true}}});
      for await (const line of reader) {
        const msg=JSON.parse(line);
        if (msg.error) throw Error("Directory request failed");
        if (msg.id === 1) { send({method:"initialized"}); page(null); }
        if (msg.id !== 2) continue;
        for (const a of msg.result.data) {
          if (!["ECOSYSTEM_DIRECTORY","DEFAULT_OAI_CATALOG"].includes(a.distributionChannel)) continue;
          if (!/^https:\/\/chatgpt\.com\/(apps|plugins)\/[a-z0-9_/-]+$/i.test(a.installUrl)) continue;
          const desc = a.appMetadata?.seoDescription || a.description;
          if (a.name && desc) results.set(a.installUrl,[a.name, desc.replace(/\s+/g," ").slice(0,240), a.installUrl]);
        }
        if (!msg.result.nextCursor) return [...results.values()];
        page(msg.result.nextCursor);
      }
      throw Error("App directory unavailable");
    };
    return await Promise.race([collect(),failure]);
  } finally { clearTimeout(deadline); reader.close(); proc.kill(); }
}
async function claudeApps() {
  const response = await fetch("https://claude.com/marketplace/connectors-plugins",{signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error("Claude directory unavailable");
  const html=await response.text();
  const entries=new Map();
  // Directory entries are included in the public page's React server components.
  for (const chunk of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    const payload=JSON.parse(chunk[1]);
    for (const m of payload.matchAll(/"title":("(?:[^"\\]|\\.)*"),"slug":"([a-z0-9-]+)","(oneLiner|subheading)":("(?:[^"\\]|\\.)*")/g)) {
      const url="https://claude.com/marketplace/"+(m[3]==="oneLiner"?"connectors/":"plugins/")+m[2];
      entries.set(url,[JSON.parse(m[1]),JSON.parse(m[4]).slice(0,240),url]);
    }
  }
  return [...entries.values()];
}
const cache=new Map();
export function directory(provider) {
  if (!["chatgpt","claude"].includes(provider)) throw Error("Unknown directory");
  const cached=cache.get(provider);
  if (cached && Date.now()-cached.at < 3600000) return cached.promise;
  const promise=(provider==="claude"?claudeApps():openaiApps()).then(items=>{
    if (!items.length) throw Error("Empty directory");
    return {checkedAt:new Date().toISOString(), items};
  }).catch(err=>{cache.delete(provider);throw err});
  cache.set(provider,{at:Date.now(),promise});
  return promise;
}
export function officeDirectoryPlugin() {
  return {name:"office-public-directory",configureServer(server) {
    server.middlewares.use("/api/office-tool-directory",async(req,res)=>{
      const origin=req.headers.origin;
      if (["http://localhost:8090","http://127.0.0.1:8090","https://23bf83f6-89fa-494f-af9f-91d33a45ae34.frame.claudeusercontent.com"].includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin",origin);
        res.setHeader("Vary","Origin");
        if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET");res.setHeader("Access-Control-Allow-Private-Network","true");res.statusCode=204;res.end();return;}
      }
      const provider=new URL(req.url,"http://localhost").searchParams.get("provider");
      if(req.method !== "GET" || !["claude","chatgpt"].includes(provider)){res.statusCode=400;res.end();return;}
      res.setHeader("Content-Type","application/json");
      try {res.end(JSON.stringify(await directory(provider)));}
      catch {res.statusCode=503;res.end(JSON.stringify({error:"Directory unavailable"}));}
    });
  }};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await Promise.all(["claude","chatgpt"].map(async provider=>{
    const snapshot=await directory(provider);
    const path=new URL("../workspace/"+provider+"-directory.json",import.meta.url);
    const tmp=new URL(path.href+"."+process.pid+".tmp");
    await writeFile(tmp,JSON.stringify(snapshot));await rename(tmp,path);
    console.log(provider,snapshot.items.length);
  }));
}
