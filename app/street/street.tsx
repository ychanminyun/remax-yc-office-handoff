"use client";

import { sharePreview } from "../../share-preview";
import Link from "next/link";
import Image from "next/image";
import {useSearchParams} from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuthMe } from "../login/auth-client";
import { countStaff,type DistrictBuilding, floorLogin, type BuildingId, type DistrictPick } from "./district";
import { useDistrict } from "./use-building-layout";
import {TeamCreation,BuildingForm,FloorNameForm} from "../../workspace/team-creation";
import "./street.css";

function Canvas({building,layouts,onPick}:{layouts:DistrictBuilding[];building:BuildingId|null;onPick:(target:DistrictPick)=>void}) {
  const host=useRef<HTMLDivElement>(null);
  const [status,setStatus]=useState<"loading"|"ready"|"fallback">("loading");
  const handler=useRef(onPick);
  useEffect(()=>{handler.current=onPick;},[onPick]);
  useEffect(()=>{
    const element=host.current;
    if(!element)return;
    let active=true,dispose:(()=>void)|undefined;
    function fallback(){if(active)setStatus("fallback");}
    element.addEventListener("webglcontextlost",fallback,true);
    import("./model").then(({mountDistrict})=>{
      if(!active)return;
      dispose=mountDistrict(element,building,layouts,target=>handler.current(target));
      setStatus("ready");
    }).catch(fallback);
    return ()=>{active=false;element.removeEventListener("webglcontextlost",fallback,true);dispose?.();};
  },[building,layouts]);
  return <div className="street-stage" data-render={status} aria-hidden="true"><div className="street-canvas" ref={host}/></div>;
}

export default function Street({building}:{building:BuildingId|null}) {
  const layouts=useDistrict();
  const selected=layouts.find(b=>b.id===building);
  const me=useAuthMe();
  const add=useSearchParams().get("add");
  const canEditFloorNames=sharePreview || me?.user?.role==="admin" || me?.demo==="admin";
  function pick(target:DistrictPick){
    if (target.floor) window.location.assign(floorLogin(target.floor));
    else if (!building) window.location.assign("/?building="+target.building);
  }
  return <main className="district">
    <header className="district-header">
      <Link className="district-logo" href="/" aria-label="REMAX YC Realty 거리 보기"><Image unoptimized width={170} height={33} src="/brand/yc-full-02.png" alt="REMAX YC Realty"/></Link>
      {sharePreview && <div className="district-header-actions"><a href="/wireframes/index.html">전체 화면 목록</a></div>}
      <a className="district-login" href="/login">로그인 <span aria-hidden="true">↗</span></a>
    </header>
    <div className="district-main">
      <nav aria-label="현재 위치" className="district-crumb">{selected?<><Link href="/">거리 보기</Link><span aria-hidden="true">/</span><b>{selected.name}</b></>:<b>토론토 · REMAX YC</b>}</nav>
      <h1>{selected?selected.name:"사무실 거리"}</h1>
      <div className="district-layout">
        <section className="district-map" aria-label={selected?"건물 단면":"거리 지도"}>
          <Canvas layouts={layouts} building={selected?.id??null} onPick={pick}/>
          <div className="district-caption"><span>{selected?"건물 단면":"거리 전경"}</span><span>{selected?"층을 선택하세요":"건물 이름 또는 층을 선택하세요"}</span></div>
        </section>
        <details className="district-index" open={add ? true : undefined}>
          <summary>{selected?"층 안내":"건물 안내"}</summary>
          <div className="district-options">{selected ? [...selected.floors].reverse().map(floor=>{
            const number=selected.floors.findIndex(f=>f.id===floor.id)+1;
            const content=<><span className="district-number">{number}F</span><strong>{floor.name}</strong><span aria-hidden="true">↗</span></>;
            return <a key={floor.id} href={floorLogin(floor.id)}>{content}</a>;
          }): layouts.map((b,index)=><a key={b.id} href={"/?building="+b.id}><span className="district-number">{String(index+1).padStart(2,"0")}</span><span><strong>{b.name}</strong><small>{b.floors.length}개 층 · 직원 {countStaff(b.floors)}명</small></span><span aria-hidden="true">↗</span></a>)}</div>
          <div className="district-action">
            {selected && canEditFloorNames && <details>
              <summary>층 표시 이름 변경</summary>
              <small>거리뷰에서 층에 커서를 올리면 모두에게 보여요.</small>
              {selected.floors.map((floor,index)=><FloorNameForm key={floor.id} floor={floor} number={index+1}/>)}
            </details>}
            {!me && !sharePreview ? null : sharePreview || me?.user?.role==="admin"?<>
              {sharePreview && <small>변경 사항은 이 브라우저에 저장됩니다.</small>}
              <details open={add==="floor" || undefined}><summary>＋ 층 추가 · 팀 입주</summary><TeamCreation buildings={layouts} initialBuilding={selected?.id??"exchange"}/></details>
              {selected?<details><summary>건물 색 변경</summary><BuildingForm building={selected}/></details>:<details open={add==="building" || undefined}><summary>＋ 건물 추가</summary><BuildingForm onCreated={id=>window.location.assign("/?building="+id)}/></details>}
            </>:<>
              <a href={"/login?floor=hq&next="+encodeURIComponent("/?add=floor"+(selected?"&building="+selected.id:""))}>＋ 층 추가 · 팀 입주</a>
              {!selected && <a href="/login?floor=hq&next=%2F%3Fadd%3Dbuilding">＋ 건물 추가</a>}
            </>}
          </div>
          {selected && <Link className="district-back" href="/">← 전체 거리 보기</Link>}
        </details>
      </div>
    </div>
  </main>;
}
