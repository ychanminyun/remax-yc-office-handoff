const form = document.querySelector("#restore");
const button = form.querySelector("button");
const status = document.querySelector("#status");
form.addEventListener("submit", async event => {
  event.preventDefault();
  const file = document.querySelector("#backup").files[0];
  if (!file || file.size > 12_000_000) {
    status.textContent = "12 MB 이하 설정 백업을 선택하세요.";
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch("/api/teams/office-handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: file,
      credentials: "same-origin",
    });
    if (response.status === 405) {
      status.textContent = "이 사이트에는 설정 복원이 활성화되어 있지 않습니다.";
    } else if (response.status === 401 || response.status === 403) {
      status.textContent = "관리자 사무실에 로그인한 뒤 다시 시도하세요.";
    } else if (!response.ok) {
      status.textContent = "설정을 복원하지 못했습니다. 올바른 백업 파일을 선택했는지 확인하세요.";
    } else {
      const { imported } = await response.json();
      const count = Object.values(imported).reduce((sum, rows) => sum + rows, 0);
      status.textContent = `설정 ${count}건을 복원했습니다. 사무실을 다시 열어 확인하세요.`;
    }
  } catch {
    status.textContent = "사이트에 연결할 수 없습니다. 다시 시도하세요.";
  } finally {
    button.disabled = false;
  }
});

const download = document.querySelector("#download");
const login = document.querySelector("#login");
const notice = document.querySelector("#notice");
const details = document.querySelector("details");
let busy = false;
function access(code) {
  const authorized = code === 200;
  details.hidden = !authorized;
  login.hidden = authorized;
  download.textContent = authorized ? "사무실 설정 다운로드" : "로그인 상태 다시 확인";
  notice.textContent = authorized ? "관리자 사무실에 로그인되어 있습니다." :
    code === 403 ? "팀 계정으로는 설정을 이전할 수 없습니다. 관리자 사무실로 로그인한 뒤 이 탭으로 돌아오세요." :
    code === 401 ? "관리자 사무실에 로그인한 뒤 이 탭으로 돌아오세요." :
    "로그인 상태를 확인할 수 없습니다. 잠시 후 다시 시도하세요.";
}
async function check() {
  if (busy) return;
  busy = download.disabled = true;
  try {
    const response = await fetch("/api/company/session", {cache:"no-store", credentials:"same-origin"});
    if (!response.ok) return access(response.status);
    const {user} = await response.json();
    access(user?.teamId === "hq" ? 200 : user ? 403 : 401);
  } catch { access(0); }
  finally { busy = download.disabled = false; }
}
download.onclick = async () => {
  if (!login.hidden) return check();
  busy = download.disabled = true;
  try {
    const response = await fetch("/api/teams/office-handoff", {cache:"no-store", credentials:"same-origin"});
    if (response.status === 401 || response.status === 403) return access(response.status);
    if (!response.ok) throw Error();
    const file = await response.blob();
    const data = JSON.parse(await file.text());
    if (data.format !== "yc-office-settings/v2" || !Array.isArray(data.tables?.office_teams)) throw Error();
    const link = document.createElement("a");
    const report = includeLocalContext(data);
    const output = new Blob([JSON.stringify(data)],{type:"application/json"});
    if(output.size>12_000_000) throw Error();
    link.href = URL.createObjectURL(output);
    link.download = "yc-office-settings.private.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    notice.textContent = `다운로드 요청 완료 · ${report.join(" / ")} · 직원별 AI, 프로필과 권한 포함. 별도 보관한 기기 설정 ${data.tables.office_profile_recovery?.length ?? 0}건. 연결 앱은 이전 후 다시 인증하세요.`;
  } catch { notice.textContent = "설정을 가져오지 못했습니다. 잠시 후 다시 시도하세요."; }
  finally { busy = download.disabled = false; }
};
window.addEventListener("focus", () => { if (!login.hidden) check(); });
window.addEventListener("pageshow", event => { if (event.persisted) check(); });
check();

// Merge only local fields omitted from older shared layouts, keyed by office and employee.
// Explicit server saves (including intentionally blank values) take precedence.
function includeLocalContext(data) {
  const generated = new Set(data.generated);
  const key = (team,id) => JSON.stringify([team,id]);
  const profiles = new Map(data.tables.office_agent_profiles.map(r=>[key(r.team,r.agent),r]));
  const grants = new Set(data.tables.office_access.map(r=>key(r.team,r.agent)));
  const report = [];
  for (const row of data.tables.office_floor_snapshot) {
    const team = row.team;
    const stored = JSON.parse(localStorage.getItem("yc-floor-v1:"+team) || "null");
    const local = Array.isArray(stored) ? stored : stored?.rooms ?? [];
    const employees = new Map(local.flatMap(r=>r.agents.map(a=>[a.id,a])));
    const rooms = JSON.parse(row.rooms);
    let count = 0;
    for (const room of rooms) {
      const old = local.find(r=>r.id===room.id);
      room.rules ??= old?.rules;
      room.memory ??= old?.memory;
      for (const agent of room.agents) {
        const id = key(team,agent.id);
        const profile = profiles.get(id);
        if (!profile || !grants.has(id)) throw Error();
        const prior = employees.get(agent.id);
        if (prior && prior.name === agent.name && generated.has(id)) {
          const context = JSON.parse(profile.profile);
          for (const field of ["memory","manual","skills","plugins"]) context[field] = prior[field] ?? context[field];
          profile.profile = JSON.stringify(context);
        }
        count++;
      }
    }
    row.rooms = JSON.stringify(rooms);
    report.push(data.tables.office_teams.find(t=>t.id===team).name+" "+count+"명");
  }
  return report;
}
