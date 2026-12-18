import type {R2Bucket} from "@cloudflare/workers-types";
import type {Database} from "./team-registry";
import {promptExpiry} from "../workspace/prompt-documents";
import {assetKinds,assetLimitLabel,assetMaxBytes,assetPageSize,type AssetVisibility,type SharedAsset} from "../workspace/shared-assets";

const fields = "id,title,kind,url,note,team,filename,size,media_type AS mediaType,version,updated_at AS updatedAt,deleted_at AS deletedAt,purge_at AS purgeAt";
const reply = (data:unknown,status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const invalid = () => reply({error:"자료 이름과 파일 또는 원본 링크를 확인해 주세요."},400);
const conflict = () => reply({error:"자료가 이미 변경됐어요. 최신 목록에서 다시 시도해 주세요."},409);
const oversized = () => reply({error:"파일은 "+assetLimitLabel+"까지 올릴 수 있어요."},413);
const uuid = (v:unknown): v is string => typeof v==="string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const inlineTypes = new Set(["image/jpeg","image/png","image/webp","image/gif","application/pdf","video/mp4","video/webm"]);

export async function purgeSharedAssets(db:Database,bucket?:R2Bucket,now=Date.now()) {
  const expired=await db.prepare("SELECT id,object_key AS objectKey FROM office_shared_assets WHERE purge_at<=? LIMIT 100")
    .bind(now).all<{id:string;objectKey:string}>();
  const garbage=await db.prepare("SELECT object_key AS objectKey FROM office_asset_gc WHERE purge_at<=? LIMIT 100")
    .bind(now).all<{objectKey:string}>();
  const keys=[...new Set([...expired.results,...garbage.results].map(row=>row.objectKey).filter(Boolean))];
  if (keys.length && bucket) await bucket.delete(keys);
  const statements=[
    ...expired.results.filter(row=>bucket||!row.objectKey).map(row=>db.prepare("DELETE FROM office_shared_assets WHERE id=? AND purge_at<=?").bind(row.id,now)),
    ...(bucket ? garbage.results.map(row=>db.prepare("DELETE FROM office_asset_gc WHERE object_key=? AND purge_at<=?").bind(row.objectKey,now)) : []),
  ];
  for(let i=0;i<statements.length;i+=40) await db.batch(statements.slice(i,i+40));
}

export async function restoreSharedAsset(db:Database,id:string,now=Date.now(),version?:number,visibility?:AssetVisibility) {
  if (!uuid(id)) return null;
  return db.prepare("UPDATE office_shared_assets SET deleted_at=NULL,purge_at=NULL,version=version+1,updated_at=? WHERE id=? AND purge_at>?"
      +(version===undefined?"":" AND version=?")+(visibility?" AND visibility=?":"")+" RETURNING id")
    .bind(now,id,now,...(version===undefined?[]:[version]),...(visibility?[visibility]:[])).first<{id:string}>();
}

export async function sharedAssets(req:Request,db:Database,bucket:R2Bucket|undefined,team:string) {
  const params=new URL(req.url).searchParams;
  const visibility=params.get("visibility") ?? "shared";
  if (visibility!=="shared" && visibility!=="admin") return invalid();
  if (visibility==="admin" && team!=="hq") return reply({error:"관리자만 이 자료실을 이용할 수 있어요."},403);
  const now=Date.now();
  if (req.method==="GET") {
    const id=params.get("file");
    if (id) {
      if (!uuid(id)) return invalid();
      const asset=await db.prepare("SELECT object_key AS objectKey,filename,media_type AS mediaType FROM office_shared_assets WHERE id=? AND visibility=? AND deleted_at IS NULL AND object_key<>''")
        .bind(id,visibility).first<{objectKey:string;filename:string;mediaType:string}>();
      if (!asset) return reply({error:"파일을 찾을 수 없어요."},404);
      if (!bucket) return reply({error:"파일 저장소가 연결되지 않았어요."},503);
      const object=await bucket.get(asset.objectKey);
      if (!object) return reply({error:"파일을 찾을 수 없어요."},404);
      const preview=params.get("preview")==="1" && inlineTypes.has(asset.mediaType);
      const filename=encodeURIComponent(asset.filename.replace(/[^\p{L}\p{N} ._-]/gu,"_"));
      return new Response(object.body as unknown as ReadableStream,{
        headers:{
          "Content-Type":preview?asset.mediaType:"application/octet-stream",
          "Content-Disposition":(preview?"inline":"attachment") + "; filename*=UTF-8''" + filename,
          "Content-Length":String(object.size),"Cache-Control":"private, no-store",
          "X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'",
        },
      });
    }
    const trash=params.get("trash")==="1";
    const offset=Number(params.get("offset")??"0");
    if (!Number.isSafeInteger(offset)||offset<0) return invalid();
    const condition=trash?"purge_at>?":"deleted_at IS NULL";
    const rows=await db.prepare("SELECT "+fields+" FROM office_shared_assets WHERE visibility=? AND "+condition+
      " ORDER BY "+(trash?"deleted_at":"updated_at")+" DESC,id LIMIT ? OFFSET ?")
      .bind(visibility,...(trash?[now]:[]),assetPageSize+1,offset).all<SharedAsset>();
    return reply({items:rows.results.slice(0,assetPageSize),more:rows.results.length>assetPageSize,uploadsAvailable:Boolean(bucket)});
  }

  if (req.method!=="POST") return reply({error:"지원하지 않는 요청이에요."},405);
  const origin=req.headers.get("Origin");
  if (origin && origin!==new URL(req.url).origin) return reply({error:"자료실에서 다시 시도해 주세요."},403);
  const requestLimit=assetMaxBytes+64*1024;
  if (Number(req.headers.get("Content-Length"))>requestLimit) return oversized();
  let bytes=0;
  let exceeded=false;
  const body=req.body?.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller) {
      bytes+=chunk.byteLength;
      if(bytes>requestLimit) {
        exceeded=true;
        controller.error(new RangeError("Request exceeds maximum body size"));
      } else controller.enqueue(chunk);
    },
  }));
  const form=await new Response(body,{headers:req.headers}).formData().catch(()=>null);
  if (exceeded) return oversized();
  if (!form) return invalid();
  const value=(key:string)=>String(form.get(key)??"").trim();
  const action=value("action");
  const id=value("id");
  const version=Number(value("version"));
  if (action!=="create" && (!uuid(id)||!Number.isSafeInteger(version)||version<1)) return invalid();
  if (action==="restore") return (await restoreSharedAsset(db,id,now,version,visibility)) ? reply({ok:true}) : conflict();
  if (action==="remove") {
    const deleted=await db.prepare("UPDATE office_shared_assets SET deleted_at=?,purge_at=?,version=version+1 WHERE id=? AND version=? AND visibility=? AND deleted_at IS NULL RETURNING id")
      .bind(now,promptExpiry(now),id,version,visibility).first();
    return deleted?reply({ok:true}):conflict();
  }
  if (action!=="create" && action!=="edit") return invalid();
  const title=value("title"), url=value("url"), note=value("note"), kind=value("kind");
  if (!title||title.length>160||note.length>2000||url.length>2400||!Object.hasOwn(assetKinds,kind)) return invalid();
  if (url) {
    const parsed=URL.parse(url);
    if (!parsed||!["https:","http:"].includes(parsed.protocol)||parsed.username||parsed.password) return invalid();
  }
  const upload=form.get("file");
  const file=upload && typeof upload!=="string" && upload.name ? upload : null;
  if(file && file.size>assetMaxBytes) return oversized();
  const old=action==="edit" ? await db.prepare("SELECT object_key AS objectKey,filename,size,media_type AS mediaType FROM office_shared_assets WHERE id=? AND version=? AND visibility=? AND deleted_at IS NULL")
    .bind(id,version,visibility).first<{objectKey:string;filename:string;size:number;mediaType:string}>() : null;
  if(action==="edit"&&!old)return conflict();
  if(!file&&!url&&!old?.objectKey)return invalid();
  if(file&&!bucket)return reply({error:"파일 저장소가 연결되지 않았어요."},503);

  const key=file?"office-assets/"+crypto.randomUUID():old?.objectKey??"";
  if(file && bucket) {
    // Staged objects are collected if a request fails before publishing its database row.
    await db.prepare("INSERT INTO office_asset_gc VALUES(?,?)").bind(key,now+86400000).run();
    await bucket.put(key,file.stream() as never);
  }
  const filename=file?file.name.slice(0,240):old?.filename??"";
  const size=file?.size??old?.size??0, mediaType=file?.type??old?.mediaType??"";
  const assetId=action==="create"?crypto.randomUUID():id;
  const statements=action==="create" ? [
    db.prepare("INSERT INTO office_shared_assets(id,title,kind,url,note,team,filename,size,media_type,object_key,version,updated_at,visibility) VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?) RETURNING id")
      .bind(assetId,title,kind,url,note,team,filename,size,mediaType,key,now,visibility),
  ] : [
    db.prepare("UPDATE office_shared_assets SET title=?,kind=?,url=?,note=?,filename=?,size=?,media_type=?,object_key=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND visibility=? AND deleted_at IS NULL RETURNING id")
      .bind(title,kind,url,note,filename,size,mediaType,key,now,id,version,visibility),
  ];
  if(file) {
    if(old?.objectKey) statements.push(db.prepare("INSERT OR IGNORE INTO office_asset_gc SELECT ?,? WHERE EXISTS(SELECT 1 FROM office_shared_assets WHERE id=? AND object_key=?)").bind(old.objectKey,now,assetId,key));
    statements.push(db.prepare("DELETE FROM office_asset_gc WHERE object_key=? AND EXISTS(SELECT 1 FROM office_shared_assets WHERE id=? AND object_key=?)").bind(key,assetId,key));
  }
  const [result]=await db.batch(statements) as {results?:unknown[]}[];
  return result.results?.length?reply({id:assetId},action==="create"?201:200):conflict();
}
