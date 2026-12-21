const prefix="/downloads/bridge/";
const binary=/^YC-Office-Bridge-\d+\.\d+\.\d+\.(pkg|exe)$/;
export async function distribution(request:Request, repo?:string){
 const url=new URL(request.url);
 if(!url.pathname.startsWith(prefix))return;
 const file=url.pathname.slice(prefix.length);
 if(!repo)return file==="manifest.json"?Response.json(null):undefined;
 if(!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(repo)||repo.endsWith('/..')||repo.endsWith('/.'))return new Response(null,{status:503});
 const installer=binary.test(file);
 if(!installer&&!['manifest.json','SHA256SUMS.txt','stable.json'].includes(file))return new Response(null,{status:404});
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
 const upstream=await fetch('https://raw.githubusercontent.com/'+repo+'/bridge-dist/'+file,{redirect:'error'});
 if(!upstream.ok)return new Response(null,{status:upstream.status===404?404:502});
 const headers=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Type':installer?'application/octet-stream':file.endsWith('.json')?'application/json':'text/plain'});
 if(installer)headers.set('Content-Disposition','attachment; filename="'+file+'"');
 if(file==='manifest.json'){
   const meta=await upstream.json() as {origin:string};
   if(meta.origin!==url.origin)return new Response(null,{status:409});
   return Response.json(meta,{headers});
 }
 return new Response(request.method==='HEAD'?null:upstream.body,{headers});
}
