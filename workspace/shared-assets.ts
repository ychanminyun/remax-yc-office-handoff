export const assetMaxBytes = 25 * 1024 * 1024;
export const assetLimitLabel = "25 MB";
export const assetPageSize = 40;
export type AssetVisibility = "shared" | "admin";
export const assetKinds = { image:"이미지", video:"영상", doc:"문서", link:"기타 자료" } as const;
export type AssetKind = keyof typeof assetKinds;
export type SharedAsset = {
  id:string; title:string; kind:AssetKind; url:string; note:string; team:string;
  filename:string; size:number; mediaType:string; version:number; updatedAt:number;
  deletedAt:number|null; purgeAt:number|null;
};
