"use client";
import "./team-creation.css";
import {useState,type FormEvent} from "react";
import {copyConfiguration,teamApi,refreshDirectory,useDirectory} from "./team-directory";
import {districtChanged} from "../app/street/use-building-layout";
import {buildingColors,floorDisplayName,FLOOR_DISPLAY_NAME_LIMIT,type DistrictBuilding,type DistrictFloor} from "../app/street/district";

export function FloorNameForm({ floor, number }: { floor: DistrictFloor; number: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const displayName = floorDisplayName(floor);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (name === displayName) return;
    setMessage("");
    setBusy(true);
    try {
      await teamApi("floor-display-name", { id: floor.id, name });
      districtChanged();
      setMessage("표시 이름을 저장했어요.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "표시 이름을 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="district-form district-floor-name-form" onSubmit={save}>
    <label>{number}층 · {floor.name}
      <input key={displayName} name="name" defaultValue={displayName} required maxLength={FLOOR_DISPLAY_NAME_LIMIT} disabled={busy}/>
    </label>
    <button className="btn-s primary" type="submit" disabled={busy}>{busy ? "저장 중…" : "저장"}</button>
    {message && <p role="status">{message}</p>}
  </form>;
}

export function TeamCreation({buildings,initialBuilding,onCreated}:{buildings:DistrictBuilding[];initialBuilding:string;onCreated?:(id:string)=>void}){
  const teams=useDirectory();
  const [copy,setCopy]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;
    const form=event.currentTarget,fields=new FormData(form),source=String(fields.get("source")??"");
    setBusy(true);setMessage("");
    try{
      const result=await teamApi<{id:string}>("create",{name:fields.get("name"),building:fields.get("building"),...(source?{id:source,config:copyConfiguration(source)}:{})});
      districtChanged();await refreshDirectory();form.reset();setCopy(false);onCreated?.(result.id);
      setMessage("새 팀이 건물의 맨 위층에 입주했어요.");
    }catch(e){setMessage(e instanceof Error?e.message:"팀을 만들 수 없어요.");}finally{setBusy(false);}
  }
  return <form className="district-form" onSubmit={submit}>
    <label>새 팀 이름<input name="name" required maxLength={40}/></label>
    <label>입주할 건물<select name="building" defaultValue={initialBuilding}>{buildings.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label>사무실 구성<select value={copy?"copy":"new"} onChange={e=>setCopy(e.target.value==="copy")}><option value="new">새 사무실 템플릿</option><option value="copy">기존 팀 복사</option></select></label>
    {copy && <label>복사할 팀<select name="source" required>{teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    <button className="btn-s primary" disabled={busy || (copy&&!teams.length)}>팀 만들기</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
export function BuildingForm({building,onCreated}:{building?:DistrictBuilding;onCreated?:(id:string)=>void}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;const form=e.currentTarget,data=new FormData(form);
    setBusy(true);
    try{const result=await teamApi<{id:string}>(building?"color":"building",{id:building?.id,name:data.get("name"),color:data.get("color")});
      districtChanged();form.reset();setMessage(building?"건물 색을 저장했어요.":"새 건물이 거리에 들어섰어요.");onCreated?.(result.id);
    }catch(err){setMessage(err instanceof Error?err.message:"건물을 저장할 수 없어요.");}finally{setBusy(false);}
  }
  return <form className="district-form" onSubmit={save}>
    {!building && <label>건물 이름<input required name="name" maxLength={40}/></label>}
    <label>건물 색<select name="color" defaultValue={building?.color}>{Object.entries(buildingColors).map(([color,name])=><option key={color} value={color}>{name}</option>)}</select></label>
    <button className="btn-s primary" disabled={busy}>{building?"색 저장":"건물 만들기"}</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
