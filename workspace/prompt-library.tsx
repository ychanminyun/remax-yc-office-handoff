"use client";

import { useEffectEvent, useEffect, useId, useRef, useState, type DragEvent } from "react";
import { inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";
import { PROMPT_MAX_BYTES, parsePromptDraft, promptColors, promptExpiry, promptSummary, type PromptColor, type PromptDocument, type PromptDraft, type PromptSummary } from "./prompt-documents";
import { officeInfo, teamApi, useDirectory, type OfficeId } from "./team-directory";
import { TEAM_FLOOR } from "./team-floor";
import { contentOfficeNames as teamNames } from "./team-directory";
import "./prompt-library.css";

const newDraft: PromptDraft = { title: "", format: "txt", body: "", color: "none" };
const dateLabel = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" });

type PromptLocation = { all?:boolean; team: OfficeId | ""; department: string; departmentName: string; trash: boolean };
type ListedPrompt = PromptSummary & {departmentName?:string;team?:OfficeId|"";department?:string};
const editorName=(name:string)=>name==="YT"?teamNames.yt:name==="KR"?teamNames.kr:name;
type DepartmentOption = { id: string; name: string };

export function PromptLibrary({ editor, admin = false, team }: { editor: string; admin?: boolean; team?: OfficeId }) {
  const [location, setLocation] = useState<PromptLocation>({
    all:admin, team: admin ? "" : team ?? "", department: "", departmentName: "", trash: false,
  });
  const [scope, setScope] = useState<"company" | "sample" | null>(null);
  const [demo, setDemo] = useState(false);
  const [companyRole,setCompanyRole]=useState<OfficeId>();
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const sample=inDemo() || sharePreview;
    let active = true;
    fetch("/api/company/session", {cache:"no-store"}).then(r => r.json()).then(data => {
      if (!active) return;
      setDemo(sample);
      const role = data.user?.teamId ?? data.user?.role;
      const hasAccess = ["hq","admin","yt","kr"].includes(role) || (typeof role === "string" && role.startsWith("team-"));
      if(hasAccess)setCompanyRole(role==="admin"?"hq":role);
      setAllowed(hasAccess);
      setScope(hasAccess || !sample ? "company" : "sample");
    }).catch(() => { if (active) {setDemo(sample);setScope(sample?"sample":"company");} });
    return () => { active = false; };
  }, []);
  if (!scope) return <main className="page"><p>프롬프트 모음함 여는 중…</p></main>;
  const role=scope==="company"?companyRole:undefined;
  const manager = scope === "sample" ? admin : role === "hq";
  const own = role ?? team;
  const visibleLocation: PromptLocation = manager && (location.team==="yt" || location.team==="kr")
    ? {all:true,team:"",department:"",departmentName:"",trash:false}
    : !manager && (location.all || (location.team && location.team !== own))
      ? {team:own ?? "",department:"",departmentName:"",trash:false}
      : location;
  return <Library key={[scope,visibleLocation.all,visibleLocation.team,visibleLocation.department,visibleLocation.trash].join(":")} editor={editor} admin={manager}
    team={own} location={visibleLocation} setLocation={setLocation} scope={scope} demo={demo} allowed={allowed} setScope={setScope} />;
}

function Library({editor,admin,team,location,setLocation,scope,demo,allowed,setScope}: {
  editor:string;admin:boolean;team?:OfficeId;location:PromptLocation;setLocation:(location:PromptLocation)=>void;scope:"company"|"sample";demo:boolean;allowed:boolean;setScope:(scope:"company"|"sample")=>void;
}) {
  const [source,setSource]=useState(location);
  const readOnly=!admin && !!source.team && source.team!==team;
  const locked=readOnly || location.trash;
  const includesCompany=!admin && (team==="yt" || team==="kr") && location.team===team && !location.trash;
  async function promptApi<T>(suffix = "", data?:Record<string,unknown>,at=location):Promise<T> {
    const params = new URLSearchParams(suffix);
    if(at.all && !suffix && !data) {
      params.set("all","1");
      if(admin && scope==="sample") params.set("previewAdmin","1");
    }
    if (includesCompany && !suffix && !data && at.team===team) params.set("includeCompany","1");
    if (at.team) params.set("team",at.team);
    if (at.department) params.set("department",at.department);
    if (location.trash) params.set("trash","1");
    const query = params.size ? "?" + params : "";
    const body = data;
    if (scope === "sample") return teamApi<T>("prompts" + query, body);
    const response = await fetch("/api/company/prompts" + query, {
      cache:"no-store",
      ...(data === undefined ? {} : {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error ?? "회사 문서를 불러올 수 없어요.");
    return result as T;
  }
  const [files, setFiles] = useState<ListedPrompt[]>([]);
  const [current, setCurrent] = useState<PromptDocument | null>(null);
  const [draft, setDraft] = useState<PromptDraft | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [focusRequest,setFocusRequest] = useState(0);
  useEffect(() => {
    if (focusRequest) titleInput.current?.focus();
  },[focusRequest]);
  const [destination,setDestination]=useState(location);
  const [importQueue,setImportQueue]=useState<PromptDraft[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [legacy, setLegacy] = useState<Array<PromptDraft & {id:string}>>(()=>{
    if (scope === "company" && !location.team && !location.trash) {
      try {
        const documents: unknown = JSON.parse(localStorage.getItem("yc-share-directory-v1") ?? "{}").prompts;
        if (Array.isArray(documents)) return documents.flatMap(item => {
          const value = parsePromptDraft(item);
          if (!value || item.team || item.trashedAt || typeof item.id !== "string" || localStorage.getItem("yc-prompt-imported:" + item.id)) return [];
          return [{...value,id:item.id}];
        });
      } catch { /* The company library is independent of old browser storage. */ }
    }
    return [];
  });
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const bodyId = useId();
  const dragDepth = useRef(0);
  const teams = useDirectory();
  const [available,setAvailable]=useState<{id:OfficeId;name:string}[]>([]);
  const label=(id:OfficeId)=>id==="yt"||id==="kr"?teamNames[id]:available.find(o=>o.id===id)?.name??officeInfo(id).label;
  const template=(id:OfficeId|"")=>id==="yt"||id==="kr"||id==="hq"?TEAM_FLOOR[id]:[];
  const rooms=template(location.team),destinationRooms=template(destination.team);
  const [category,setCategory]=useState<{team:string;rows:DepartmentOption[]}>();
  const destinationDepartments=category?.team===destination.team?category.rows:[];
  const [sharedDepartments,setSharedDepartments] = useState<DepartmentOption[]>([]);
  const customTeam = team?.startsWith("team-");
  const officeOptions = admin ? [...new Set<OfficeId>(["hq",...teams.map(t=>t.id),...available.map(t=>t.id)])]
    .filter(id=>id!=="yt" && id!=="kr") : team ? [team] : [];
  const writable=officeOptions.filter(id=>admin||id===team);
  const departments = new Map([
    ...rooms.filter(room=>room.kind==="desks").map(room=>[room.id,room.name] as const),
    ...sharedDepartments.map(department=>[department.id,department.name] as const),
  ]);
  const categoryDepartments=new Map([
    ...destinationRooms.filter(room=>room.kind==="desks").map(room=>[room.id,room.name] as const),
    ...destinationDepartments.map(department=>[department.id,department.name] as const),
  ]);
  useEffect(()=>{
    if(!destination.team) return;
    let live=true;
    const route="?"+new URLSearchParams({team:destination.team,departments:"1"});
    const response=scope==="sample"?teamApi<DepartmentOption[]>("prompts"+route):fetch("/api/company/prompts"+route,{cache:"no-store"})
      .then(response=>response.ok?response.json() as Promise<DepartmentOption[]>:[]);
    void response.then(rows=>{if(live)setCategory({team:destination.team,rows});}).catch(()=>{});
    return ()=>{live=false;};
  },[destination.team,scope]);
  const departmentLabel=(file:ListedPrompt)=>file.departmentName||template(file.team??"").find(room=>room.id===file.department)?.name||"부서 문서";
  const libraryName = location.all?"전체 프롬프트":location.team ? (location.department ? departments.get(location.department) ?? location.departmentName : label(location.team)) : "회사 공용";
  const moved=destination.team!==source.team || destination.department!==source.department;
  const dirty = draft && (moved || (current
    ? draft.title !== current.title || draft.format !== current.format || draft.body !== current.body || (draft.color??"none")!==(current.color??"none")
    : !!(draft.title || draft.body || draft.format !== newDraft.format || draft.color!=="none")));
  const matches = files.filter(file => file.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  const sequence=useRef(0);
  const [offline,setOffline]=useState(false);
  const refresh = async () => {
    const request=++sequence.current;
    const rows=await promptApi<ListedPrompt[]>();
    if(request!==sequence.current)return;
    setFiles(prev=>JSON.stringify(prev)===JSON.stringify(rows)?prev:rows);
    setOffline(false);
  };
  const updateFiles=useEffectEvent(refresh);
  const updateOptions=useEffectEvent(async()=>{
    const offices=await promptApi<{id:OfficeId;name:string}[]>("?offices=1");
    setAvailable(offices);
    if(location.team && !location.all) setSharedDepartments(await promptApi<DepartmentOption[]>("?departments=1"));
  });
  useEffect(() => {
    let live=true,loading=false,ticks=0;
    const update=async()=>{
      if(loading)return;
      loading=true;
      try {
        await updateFiles();
        if(live && ticks++%5===0)await updateOptions();
      } catch { if(live)setOffline(true); }
      finally{loading=false;}
    };
    void update();
    const timer=window.setInterval(update,1500);
    window.addEventListener("focus", update);
    window.addEventListener("storage", update);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener("focus", update); window.removeEventListener("storage", update); };
  }, []);

  const fileLocation=(file:ListedPrompt):PromptLocation=>location.all || (includesCompany && file.team!==undefined)
    ? {...location,all:false,team:file.team??"",department:file.department??""} : location;
  const remote=current?files.find(file=>file.id===current.id):undefined;
  const changed=!!current && (!remote || remote.version>current.version);
  const syncDocument=useEffectEvent(async(signal:AbortSignal)=>{
    if(!current || !changed || dirty || busy)return;
    if(!remote){
      setCurrent(null);setDraft(null);setSource(location);setDestination(location);
      setNotice("이 문서는 이동되었거나 삭제되었습니다.");
      return;
    }
    const at=fileLocation(remote);
    try{
      const doc=await promptApi<PromptDocument>("?document="+encodeURIComponent(current.id),undefined,at);
      if(signal.aborted)return;
      show(doc,at);
      setNotice("최신 버전을 불러왔습니다.");
    }catch{
      if(!signal.aborted)setError("최신 문서를 가져오지 못했습니다. 목록에서 다시 열어 주세요.");
    }
  });
  useEffect(()=>{
    if(!changed || dirty || busy)return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>void syncDocument(controller.signal),80);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[current,remote,changed,dirty,busy]);

  function show(document: PromptDocument,at=source) {
    setCurrent(document);
    setSource(at);
    setDestination(at);
    setDraft({title:document.title,format:document.format,body:document.body,color:document.color??"none"});
  }

  function canLeave() {
    if (!dirty) return !busy;
    setError("현재 문서의 변경 내용을 저장하거나 취소한 뒤 다른 문서를 열어 주세요.");
    return false;
  }

  async function openFile(id: string) {
    if (!canLeave()) return;
    setError(""); setNotice(""); setBusy(true);
    try {
      const file=files.find(item=>item.id===id);
      if(!file)return;
      const at=fileLocation(file);
      show(await promptApi<PromptDocument>("?document=" + encodeURIComponent(id),undefined,at),at);
      await refresh().catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "문서를 열 수 없어요.");
    } finally { setBusy(false); }
  }

  function listSaved(document: PromptDocument) {
    sequence.current++;
    setFiles(items => [{...promptSummary(document),team:destination.team,department:destination.department}, ...items.filter(item => item.id !== document.id)]);
  }

  async function save() {
    if (!draft || busy || locked || changed) return;
    const valid = parsePromptDraft(draft);
    if (!valid) {
      setError("제목을 입력하고 문서 내용이 256 KB 이하인지 확인해 주세요.");
      return;
    }
    setError(""); setNotice(""); setBusy(true);
    try {
      const saved = await promptApi<PromptDocument>("", {...valid, editor, id:current?.id, version:current?.version,
        targetTeam:destination.team,targetDepartment:destination.department,
        departmentName:categoryDepartments.get(destination.department)??destination.departmentName},source);
      if(moved && !location.all) setFiles(items=>items.filter(item=>item.id!==saved.id));
      else listSaved(saved);
      const nextImport=importQueue[0];
      if(nextImport) {
        setImportQueue(queue=>queue.slice(1));setCurrent(null);setDraft(nextImport);setSource(location);
        setNotice("문서를 저장했어요. 다음 파일의 카테고리를 지정해 주세요.");
      } else if(moved && !location.all){
        setCurrent(null);setDraft(newDraft);setDestination(location);
        const name=destination.team?(categoryDepartments.get(destination.department)??label(destination.team)):"회사 공용";
        setNotice(name+" 모음함에 저장했어요.");
      } else {show(saved,destination);setNotice("문서를 저장했어요.");}
    } catch (err) {
      setError(err instanceof Error ? err.message : "문서를 저장하지 못했어요.");
    } finally { setBusy(false); }
  }

  async function moveDocument(action: "trash" | "restore" | "purge") {
    if (!admin || !current || !canLeave()) return;
    if (action==="trash" && !window.confirm(`‘${current.title}’ 문서를 프롬프트 휴지통으로 이동할까요?`)) return;
    if (action==="purge" && !window.confirm(`‘${current.title}’ 문서를 지금 영구 삭제할까요? 삭제하면 복원할 수 없어요.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await promptApi("", { action, id: current.id, version: current.version },source);
      setFiles(items => items.filter(item => item.id !== current.id));
      setCurrent(null); setDraft(null);
      setNotice(action === "trash" ? "문서를 프롬프트 휴지통으로 이동했어요."
        : action === "purge" ? "문서를 영구 삭제했어요." : "문서를 원래 모음함으로 복원했어요.");
      await refresh().catch(()=>{});
    } catch (err) {
      setError(err instanceof Error ? err.message : "문서를 이동하지 못했어요.");
    } finally { setBusy(false); }
  }

  function changeLocation(next: Partial<PromptLocation>) {
    if (canLeave()) setLocation({ ...location, ...next });
  }

  async function importFiles(items: File[]) {
    if (locked || !items.length || !canLeave()) return;
    setBusy(true); setError(""); setNotice("");
    const drafts:PromptDraft[]=[];
    const failed:string[]=[];
    for (const file of items) {
      const extension=file.name.match(/\.(md|txt)$/i)?.[1].toLowerCase();
      if (!extension || file.size>PROMPT_MAX_BYTES) {failed.push(file.name);continue;}
      try {
        const body=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
        const title=file.name.slice(0,-(extension.length+1));
        const draft=parsePromptDraft({title,format:extension,body,color:"none"});
        if(draft) drafts.push(draft);
        else failed.push(file.name);
      } catch { failed.push(file.name); }
    }
    if(drafts.length) {
      setCurrent(null);setSource(location);setDraft(drafts[0]);setDestination(location);setImportQueue(drafts.slice(1));
      setNotice("파일을 불러왔어요. 카테고리와 색상 태그를 확인한 뒤 저장하세요.");
    }
    if (failed.length) setError(`등록하지 못한 파일: ${failed.join(", ")}. UTF-8로 저장한 .md 또는 .txt 파일인지 확인해 주세요.`);
    setBusy(false);
  }

  async function importLegacy() {
    if (!canLeave() || !window.confirm("이 브라우저의 데모 문서를 관리자와 두 사무실이 볼 수 있는 회사 모음함에 저장할까요?")) return;
    setBusy(true); setError(""); setNotice("");
    const remaining = [];
    for (const entry of legacy) {
      const {id,...draft} = entry;
      try {
        const document = await promptApi<PromptDocument>("", draft);
        listSaved(document);
      } catch {
        remaining.push(entry);
        continue;
      }
      try { localStorage.setItem("yc-prompt-imported:" + id, "1"); } catch { /* The document is already saved. */ }
    }
    setLegacy(remaining);
    setBusy(false);
    setNotice(`${legacy.length - remaining.length}개 문서를 회사 모음함에 저장했어요.`);
    if (remaining.length) setError(`${remaining.length}개 문서를 저장하지 못했어요. 다시 시도해 주세요.`);
  }

  function drop(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void importFiles(Array.from(event.dataTransfer.files));
  }

  function download() {
    if (!draft) return;
    const target = URL.createObjectURL(new Blob([draft.body], {
      type: draft.format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8",
    }));
    const link = document.createElement("a");
    link.href = target;
    link.download = (draft.title.trim().replace(/[\\/:*?"<>|]/g, "_") || "프롬프트") + "." + draft.format;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(target), 1000);
  }

  return <main className="page prompt-library">
    <header className="prompt-heading">
      <div>
        <h1>프롬프트 모음함</h1>
        <p className="muted">{scope === "sample" ? "데모 문서는 이 브라우저에 저장됩니다." : (location.all?libraryName:libraryName+" 프롬프트 문서")+" · 저장 시 자동 반영"}</p>
      </div>
      {!location.trash && (!readOnly||location.all) && <button type="button" className="btn-s primary" disabled={busy} onClick={() => {
        if (!canLeave()) return;
        setDraft(newDraft); setCurrent(null); setSource(location); setDestination(location); setImportQueue([]); setError(""); setNotice("");
        setFocusRequest(value=>value+1);
      }}>＋ 새 문서</button>}
    </header>
    <div className="prompt-controls">
      <label className="field">모음함
        <select aria-label="모음함" value={location.all?"all":location.team} onChange={event => changeLocation({
          all:event.target.value==="all",team: event.target.value==="all"?(customTeam?team!:""):event.target.value as PromptLocation["team"], department: "", departmentName: "",
        })}>
          {admin && <option value="all">전체 프롬프트</option>}
          {!customTeam && <option value="">회사 공용</option>}
          {officeOptions.map(id => <option key={id} value={id}>{label(id)}</option>)}
        </select>
      </label>
      {!location.all && location.team && <label className="field">부서
        <select aria-label="부서" value={location.department} onChange={event => changeLocation({
          department: event.target.value, departmentName: departments.get(event.target.value) ?? "",
        })}>
          <option value="">팀 공용</option>
          {[...departments].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      {admin && <div className="row" role="group" aria-label="프롬프트 보기">
        <button type="button" className="btn-s" aria-pressed={!location.trash} onClick={() => changeLocation({trash:false})}>문서</button>
        <button type="button" className="btn-s" aria-pressed={location.trash} onClick={() => changeLocation({trash:true})}>프롬프트 휴지통</button>
      </div>}
    </div>
    {demo && <div className="prompt-heading">
      {allowed ? <button type="button" className="btn-s" disabled={busy} onClick={() => {
        if (canLeave()) setScope(scope === "company" ? "sample" : "company");
      }}>{scope === "company" ? "데모 문서 보기" : "회사 문서 보기"}</button>
        : <a className="btn-s" href="/demo/end">회사 문서 읽기·편집 · 로그인</a>}
    </div>}
    {offline&&<p role="alert">연결이 끊어졌습니다. 자동으로 다시 확인하고 있습니다.</p>}
    {readOnly&&<p className="muted">다른 팀의 문서는 읽기 전용입니다.</p>}
    {changed&&dirty&&<p role="alert">다른 사용자가 문서를 변경했습니다. 작성 중인 내용은 유지됩니다. 최신 내용을 보려면 변경을 취소하세요.</p>}
    {!!legacy.length && <p><button type="button" className="btn-s" disabled={busy} onClick={importLegacy}>이 브라우저의 데모 문서 {legacy.length}개 가져오기</button></p>}
    {location.trash && <p className="muted">휴지통에 넣은 문서는 3개월 동안 보관된 뒤 자동으로 영구 삭제돼요.</p>}
    <div className="prompt-workspace">
      <aside className="prompt-files" aria-label="프롬프트 문서 목록">
        <label className="field">
          <span>문서 검색</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="제목으로 검색" />
        </label>
        <ul>
          {matches.map(file => {
            const selected = current?.id === file.id;
            const color = selected && draft ? draft.color : file.color;
            return <li key={file.id}>
            <button type="button" className="prompt-file" disabled={busy} aria-current={selected ? "true" : undefined}
              data-color={color && color !== "none" ? color : undefined}
              onClick={() => void openFile(file.id)}>
              {(location.all || includesCompany && file.team==="") && <small>{file.team?label(file.team):"회사 공용"}{file.department?" · "+departmentLabel(file):""}</small>}
              <b><PromptColorDot color={color}/>{file.title}</b><small>.{file.format} · {file.trashedAt ? "휴지통 이동 · " + dateLabel.format(file.trashedAt)
              : editorName(file.editor) + " · " + dateLabel.format(file.updatedAt)}</small>
            </button>
          </li>;
          })}
        </ul>
        {!matches.length && <p className="muted">{query ? "검색 결과가 없어요." : location.trash ? "이 모음함의 휴지통이 비어 있어요." : "저장된 문서가 없어요."}</p>}
        {!locked && <div className={`prompt-drop ${dragging ? "dragging" : ""}`}
          onDragEnter={event => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            dragDepth.current++;
            setDragging(true);
          }}
          onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
          onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
          onDrop={drop}>
          <button type="button" className="btn-s" disabled={busy} onClick={() => picker.current?.click()}>파일 선택</button>
          <p className="muted">.md 또는 .txt 파일을 여기 놓고 저장 전에 카테고리를 지정하세요.</p>
          <input ref={picker} type="file" accept=".md,.txt" aria-label="프롬프트 파일 가져오기" multiple hidden onChange={event => {
            void importFiles(Array.from(event.target.files ?? [])); event.target.value = "";
          }} />
        </div>}
      </aside>
      <section className="prompt-document" aria-label="문서 편집">
        {error && <p role="alert" className="prompt-error">{error}</p>}
        {draft ? <form onSubmit={event => {event.preventDefault(); if (!location.trash) void save();}}>
          {!current && <h2 className="prompt-new-heading">새 문서 작성</h2>}
          <div className="prompt-fields">
            <label className="field"><span>문서 제목</span>
              <input ref={titleInput} required readOnly={locked || busy} maxLength={120} value={draft.title} onChange={e => setDraft({...draft,title:e.target.value})} />
            </label>
            <label className="field"><span>파일 형식</span>
              <select disabled={busy || locked} value={draft.format} onChange={e => setDraft({...draft,format:e.target.value === "md" ? "md" : "txt"})}>
                <option value="txt">일반 텍스트 (.txt)</option><option value="md">Markdown (.md)</option>
              </select>
            </label>
          </div>
          {locked ? <p className="muted"><PromptColorDot color={draft.color}/>{source.team?label(source.team):libraryName}
            {current?.trashedAt && " · 자동 삭제 "+dateLabel.format(current.purgeAt??promptExpiry(current.trashedAt))}</p>
            : <div className="prompt-controls prompt-category">
              <label className="field">카테고리 사무실
                <select aria-label="카테고리 사무실" disabled={busy} value={destination.team} onChange={event=>setDestination({
                  ...destination,team:event.target.value as PromptLocation["team"],department:"",departmentName:"",
                })}>
                  {!customTeam&&<option value="">회사 공용</option>}
                  {writable.map(id=><option key={id} value={id}>{label(id)}</option>)}
                </select>
              </label>
              {destination.team&&<label className="field">카테고리 부서
                <select aria-label="카테고리 부서" disabled={busy} value={destination.department} onChange={event=>setDestination({
                  ...destination,department:event.target.value,departmentName:categoryDepartments.get(event.target.value)??"",
                })}>
                  <option value="">팀 공용</option>
                  {[...categoryDepartments].map(([id,name])=><option key={id} value={id}>{name}</option>)}
                </select>
              </label>}
              <label className="field"><span><PromptColorDot color={draft.color}/>색상 태그</span>
                <select aria-label="색상 태그" disabled={busy} value={draft.color??"none"} onChange={event=>setDraft({...draft,color:event.target.value as PromptColor})}>
                  {Object.entries(promptColors).map(([color,label])=><option key={color} value={color}>{label}</option>)}
                </select>
              </label>
              {importQueue.length>0&&<small className="muted">지금 파일 저장 후 남은 파일 {importQueue.length}개</small>}
            </div>}
          <div className="field">
            <label htmlFor={bodyId}>프롬프트 내용</label>
            <textarea id={bodyId} readOnly={locked || busy} value={draft.body} onChange={e => setDraft(current => current && {...current,body:e.target.value})} spellCheck={false} />
          </div>
          <div className="prompt-actions">
            {current && <small className="muted">버전 {current.version} · {editorName(current.editor)} · {dateLabel.format(current.updatedAt)}</small>}
            <button type="button" className="btn-s" onClick={download}>다운로드</button>
            {admin && current && <button type="button" className={`btn-s${location.trash ? "" : " danger"}`} disabled={busy || !!dirty}
              onClick={() => void moveDocument(location.trash ? "restore" : "trash")}>{location.trash ? "복원" : "휴지통으로 이동"}</button>}
            {admin && current && location.trash && <button type="button" className="btn-s danger" disabled={busy}
              onClick={()=>void moveDocument("purge")}>지금 삭제</button>}
            {!locked && dirty && <button type="button" className="btn-s" disabled={busy} onClick={() => {
              if (current) show(current); else {setDraft(newDraft);setDestination(location);setImportQueue([]);}
              setError(""); setNotice("");
            }}>변경 취소</button>}
            {!locked && <button type="submit" className="btn-s primary" disabled={busy || changed || !draft.title.trim() || (!!current && !dirty)}>저장</button>}
          </div>
        </form> : <p className="muted">{locked?"목록에서 문서를 선택하세요.":"문서를 선택하거나 새 문서를 만드세요."}</p>}
        {notice && <p role="status">{notice}</p>}
      </section>
    </div>
  </main>;
}


function PromptColorDot({color}:{color?:PromptColor}) {
  return color && color!=="none" ? <span className="prompt-color-dot" data-color={color} title={promptColors[color]+" 태그"}>
    <span className="sr-only">{promptColors[color]} 태그 · </span>
  </span> : null;
}
