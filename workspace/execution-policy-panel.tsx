"use client";

import {useState} from "react";
import {permissionKeys, presets, type Policy, type SavedPolicy} from "./execution-policy";
import {managementApi, useManagementData} from "./use-office-management";
import {officeInfo, type OfficeId} from "./team-directory";
import "./office-management.css";
import {inDemo} from "../demo-view";

const labels = {
  web:"Codex 공개 웹 검색",
  files:"지정 폴더의 텍스트 파일을 Codex 업무에 첨부",
  dialogue:"다른 사무실 AI와 캔버스 대화 시작 및 진행",
  requests:"다른 사무실에 연동 업무 요청 보내기",
};
type View = SavedPolicy & { effective:Policy };
export function ExecutionPolicyPanel({team, scope}: {team:OfficeId;scope:"team"|"personal"}) {
  const query = {team,scope};
  const demo = inDemo();
  const {data,error,refresh} = useManagementData<View>("execution-policy",query,!demo);
  const [edit,setEdit] = useState<SavedPolicy|null>(null);
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const current = edit ?? data;
  function change(policy: Policy) {
    if (!current) return;
    setEdit({version:current.version,policy});
    setNotice("");
  }
  return <section className="panel">
    <header className="panel-head"><h2>{scope==="team" ? "사무실 공통 AI 실행 권한" : "내 AI 실행 권한"}</h2></header>
    <div className="panel-body stack">
    {demo ? <p>실제 사무실에 로그인하면 설정할 수 있어요.</p> :
      !current ? <p role={error?"alert":"status"}>{error || "권한을 불러오는 중…"}</p> :
      <form className="stack" onSubmit={async event=>{
        event.preventDefault();
        if (busy || !edit) return;
        setBusy(true);
        try {
          await managementApi<View>("execution-policy",query,edit);
          window.dispatchEvent(new Event("yc-office-updated:execution-policy"));
          await refresh();
          setEdit(null);
          setNotice("권한을 저장했어요.");
        } catch (err) {
          setNotice(err instanceof Error ? err.message : "저장할 수 없어요.");
        } finally { setBusy(false); }
      }}>
        <p className="muted">{scope==="team"
          ? officeInfo(team).label+"의 모든 에이전트에 공통으로 적용돼요."
          : officeInfo(team).label+"에서 내가 지시하는 에이전트 업무에 적용돼요."}
          {" "}업무 실행에는 사무실 공통 권한과 사용자별 권한이 함께 적용돼요.</p>
        <fieldset className="stack" disabled={busy}>
          <legend>권한 프리셋</legend>
          <div className="row">{Object.entries(presets).map(([id,policy])=>
            <button key={id} type="button" className="btn-s" onClick={()=>change(policy)}>
              {id==="draft"?"초안 작성":id==="approval"?"승인 후 실행":"표준"}
            </button>)}</div>
          <table className="yc-permission-table">
            <thead><tr><th scope="col">기능</th><th scope="col">설정</th></tr></thead>
            <tbody>
              {permissionKeys.map(key=><tr key={key}>
                <th scope="row">{labels[key]}
                  {scope==="personal" && data && current.policy[key] && !data.effective[key] &&
                    <small className="muted">현재 적용 권한에서 제한됨</small>}
                </th>
                <td><label>
                  <input type="checkbox" aria-label={labels[key]} checked={current.policy[key]}
                    onChange={e=>change({...current.policy,[key]:e.target.checked})}/>
                  {current.policy[key] ? "허용" : "차단"}
                </label></td>
              </tr>)}
              <tr>
                <th scope="row">서버 및 Codex 업무 시작 전 승인</th>
                <td><label><input type="checkbox" aria-label="업무 시작 전 승인 필요" checked={current.policy.approval}
                  onChange={e=>change({...current.policy,approval:e.target.checked})}/>
                  {current.policy.approval ? "필요" : "생략"}
                </label></td>
              </tr>
            </tbody>
          </table>
        </fieldset>
        <small>폴더는 업무 지시 화면에서 선택합니다. 선택한 텍스트 파일은 현재 Codex 업무에 전달되며 결과는 사무실에 저장됩니다.</small>
        <div className="row"><button type="submit" className="btn-s primary" disabled={busy||!edit}>권한 저장</button>
          <button type="button" className="btn-s" disabled={busy} onClick={()=>{setEdit(null);setNotice("");void refresh();}}>최신 권한 불러오기</button></div>
        {notice && <p role="status">{notice}</p>}
      </form>}
    </div>
  </section>;
}
