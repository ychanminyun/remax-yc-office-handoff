import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const code=await build({entryPoints:['worker/bridge-distribution.ts'],write:false,bundle:true,format:'esm'})
const {distribution}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64'))
test('Bridge distribution restricts repository, origin and filenames and streams signed feed',async t=>{
 const origin='https://example.org'
 const download=(file,repo='example/office',method='GET')=>distribution(new Request(origin+'/downloads/bridge/'+file,{method}),repo)
 const mock=t.mock.method(globalThis,'fetch',async url=>{
   assert.match(url,/^https:\/\/raw\.githubusercontent\.com\/example\/office\/bridge-dist\//)
   return url.endsWith('manifest.json')?Response.json({origin}):new Response('bytes')
 })
 assert.equal(await download('stable.json',''),undefined)
 assert.equal((await download('stable.json','bad/org/other')).status,503)
 assert.equal((await download('key.pem')).status,404)
 assert.equal((await download('stable.json','example/office','POST')).status,405)
 assert.equal(mock.mock.callCount(),0)
 assert.equal((await (await download('manifest.json')).json()).origin,origin)
 assert.equal(await (await download('stable.json')).text(),'bytes')
 for(const ext of ['exe','pkg']){
   const response=await download('YC-Office-Bridge-0.9.1.'+ext)
   assert.match(response.headers.get('Content-Disposition'),/attachment/)
   assert.equal(await response.text(),'bytes')
 }
 mock.mock.mockImplementation(async()=>Response.json({origin:'https://wrong.example.org'}))
 assert.equal((await download('manifest.json')).status,409)
})
