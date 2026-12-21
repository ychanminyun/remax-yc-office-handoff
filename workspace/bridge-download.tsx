"use client";
import {useEffect,useState} from "react";
import bundled from "./bridge-downloads.json";
import "./bridge-download.css";

type OS=keyof typeof bundled;
type Device=OS|"mobile"|"unknown";
const platforms:OS[]=["macOS","Windows"];
const base="/downloads/bridge/";
function detect():Device{
 const hints=(navigator as Navigator & {userAgentData?:{platform:string;mobile:boolean}}).userAgentData;
 const ua=navigator.userAgent;
 if(hints?.mobile||/Android|iPhone|iPad|iPod|Windows Phone/i.test(ua)
    ||(/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1))return "mobile";
 const platform=hints?.platform||navigator.platform;
 if(/^(Windows|Win32|Win64)/i.test(platform))return "Windows";
 if(/^Mac/i.test(platform))return "macOS";
 if(/Windows NT/i.test(ua))return "Windows";
 if(/Macintosh/i.test(ua))return "macOS";
 return "unknown";
}

function InstallGuide({os,releases}:{os:OS;releases:typeof bundled}){
 const mac=os==="macOS";
 const pkg=releases[os];
 const [check,setCheck]=useState<"ready"|"checking"|"match"|"invalid"|"error">("ready");
 async function verify(file:File){
   setCheck("checking");
   try{
     if(file.size!==pkg.size||!file.name.toLowerCase().endsWith(mac?".pkg":".exe")){
       setCheck("invalid");
       return;
     }
     const hash=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
     const hex=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
     setCheck(hex===pkg.sha256?"match":"invalid");
   }catch{setCheck("error")}
 }
 return <details className="yc-guide">
  <summary>{mac?"Mac":"Windows 11 이상"} 설치 가이드</summary>
  <p><strong>{mac?"‘개발자를 확인할 수 없음’ 또는 ‘Apple에서 확인할 수 없음’":"‘Windows의 PC 보호’ 또는 ‘알 수 없는 게시자’"}</strong> 경고가 나오면 먼저 창을 닫으세요.</p>
  <p>회사에서 설치를 허용한 경우에만 이 연결 센터에서 직접 받은 파일을 선택하세요. 브라우저가 이 기기에서만 SHA-256 값을 비교합니다.</p>
  <div className="yc-file-check">
   <code>{pkg.file}</code>
   <label className="btn-s">설치 파일 확인
    <input type="file" accept={mac?".pkg":".exe"} disabled={check==="checking"} onChange={e=>{
      const file=e.currentTarget.files?.[0];
      e.currentTarget.value="";
      if(file)void verify(file);
    }}/>
   </label>
  </div>
  <div role="status">
   {check==="checking"&&"파일을 확인하고 있습니다."}
   {check==="invalid"&&"배포본과 일치하지 않습니다. 실행하지 말고 위에서 해당 기기용 파일을 다시 받으세요."}
   {check==="error"&&"파일을 확인할 수 없습니다. 설치를 중단하고 관리자에게 문의하세요."}
   {check==="match"&&"배포본과 일치합니다. 파일 일치 여부만 확인했으며 악성 코드 검사나 게시자 인증은 아닙니다."}
  </div>
  {check==="match"&&<>
   <p><strong>게시자를 확인할 수 없다는 경고만 있고 회사에서 실행을 허용한 경우</strong></p>
   {mac?<ol>
    <li>확인한 PKG를 열고 경고 창을 닫습니다.</li>
    <li>Apple 메뉴 → 시스템 설정 → 개인정보 보호 및 보안으로 이동합니다.</li>
    <li>보안 항목에서 해당 PKG 이름을 확인한 후 ‘그래도 열기’(Open Anyway)를 선택합니다.</li>
    <li>설치를 확인하고 요청 시 Mac에서 인증합니다.</li>
   </ol>:<ol>
    <li>확인한 EXE를 다시 엽니다.</li>
    <li>SmartScreen 창에서 ‘추가 정보’(More info)를 선택하고 파일 이름을 확인합니다.</li>
    <li>‘실행’(Run anyway)이 표시되면 선택하고 설치 안내를 따릅니다.</li>
   </ol>}
   <p>설치 후 사용할 CLI에 본인 계정으로 로그인하고 아래 ‘내 AI 구독’에서 로그인 상태를 확인하세요.</p>
  </>}
  <p>허용 버튼이 없거나 조직에서 차단한 경우 관리자에게 문의하세요. {mac?"Gatekeeper":"SmartScreen과 Defender"}를 끄지 마세요.</p>
  <a target="_blank" rel="noopener noreferrer" href={mac?"https://support.apple.com/ko-kr/102445":"https://learn.microsoft.com/ko-kr/windows/apps/package-and-deploy/smartscreen-reputation"}>{mac?"Apple":"Microsoft"} 보안 경고 안내</a>
 </details>;
}

export function BridgeDownload(){
 const [{releases,version},setRelease]=useState({releases:bundled,version:bundled.macOS.file.split("-").pop()?.replace(".pkg","")});
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
   fetch(base+"manifest.json",{cache:"no-store"}).then(async res=>{
     if(!res.ok)throw Error();
     const data=await res.json();
     if(!data)return;
     if(data.origin!==location.origin||!/^\d+\.\d+\.\d+$/.test(data.version))throw Error();
     for(const os of platforms){
       const pkg=data.downloads[os];
       if(pkg.file!=="YC-Office-Bridge-"+data.version+(os==="macOS"?".pkg":".exe")||!Number.isSafeInteger(pkg.size)||pkg.size<=0||!/^[a-f0-9]{64}$/.test(pkg.sha256))throw Error();
     }
     setRelease({releases:data.downloads,version:data.version});
   }).catch(()=>setFailed(true));
 },[]);
 const [device,setDevice]=useState<Device>("unknown");
 useEffect(()=>setDevice(detect()),[]);
 const detected=device==="macOS"||device==="Windows"?device:null;
 if (failed || !platforms.every(os => releases[os].size > 0 && /^[a-f0-9]{64}$/.test(releases[os].sha256))) {
   return <section className="panel yc-download" aria-label="YC Office Bridge">
     <header className="panel-head"><h2>YC Office Bridge</h2></header>
     <div className="panel-body"><p>{failed?"이 사이트용 설치 파일을 확인할 수 없습니다. 관리자에게 배포 주소와 버전 확인을 요청하세요.":"관리자가 이 사이트용 설치 파일을 등록하면 여기에 다운로드가 표시됩니다."}</p></div>
   </section>;
 }
 function link(os:OS,primary:boolean){
   const pkg=releases[os];
   return <a key={os} className={primary?"btn-s primary":"btn-s"} href={base+pkg.file} download={pkg.file}>
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>
    {os==="macOS"?"Mac용":"Windows용"} 다운로드 · {os==="macOS"?"PKG":"EXE"}
    <small>{pkg.size<1000000?Math.ceil(pkg.size/1000)+" KB":(pkg.size/1000000).toFixed(1)+" MB"}</small>
   </a>;
 }
 return <section className="panel yc-download" aria-label="YC Office Bridge 다운로드">
  <header className="panel-head"><h2>YC Office Bridge <small>서비스 v{version}</small></h2>
   {detected&&<span>{detected} 감지됨</span>}</header>
  <div className="panel-body">
   <div className="yc-download-top">
    <div>
     <strong>{device==="mobile"?"업무에 사용할 Mac 또는 Windows PC에서 설치하세요":detected?"이 컴퓨터에 Bridge 설치":"컴퓨터에 맞는 설치 파일을 선택하세요"}</strong>
     <p>직원 프로필에 저장된 Codex 또는 Claude Code로 실행합니다. 컴퓨터에 로그인하면 Bridge가 시작되고, 업무가 없을 때 자동 업데이트를 적용합니다.</p>
    </div>
    <div className="yc-download-actions">
     {detected?link(detected,true):platforms.map(os=>link(os,false))}
    </div>
   </div>
   <ol>
    <li>설치 파일 더블클릭</li>
    <li>경고가 뜨면 아래 가이드 확인</li>
    <li>사용할 CLI에 본인 계정으로 로그인</li>
    <li>Bridge에서 연결 상태 확인</li>
   </ol>
   <p><a className="btn-s" href="http://127.0.0.1:37881/" target="_blank" rel="noopener noreferrer">내 Bridge · 앱 및 계정 관리</a></p>
   <p>Claude Code는 <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">공식 설치 안내</a>를 따라 별도로 설치하세요. 공용 컴퓨터에서는 각자 별도 운영체제 사용자로 로그인하세요.</p>
   <div className="yc-guides">
    <strong>설치할 때 보안 경고가 뜨나요?</strong>
    <p>아직 서명되지 않은 사내 설치 파일입니다. 악성 코드, 파일 손상 또는 위협이 감지되면 실행하지 말고 관리자에게 알려 주세요.</p>
    {(detected==="Windows"?[...platforms].reverse():platforms).map(os=><InstallGuide releases={releases} key={os} os={os}/>)}
   </div>
   <p>0.6 버전 사용자는 이번에 한 번만 설치하세요. 이후에는 6시간마다 업데이트를 확인합니다.</p>
   <details><summary>{detected?"다른 컴퓨터용 다운로드 및 설치 안내":"지원 환경 및 설치 안내"}</summary>
    {detected&&link(detected==="macOS"?"Windows":"macOS",false)}
    <p>Mac은 Apple Silicon과 Intel, Windows 11 이상은 x64와 ARM64를 지원하도록 제작했습니다. 설치할 때 CPU를 자동으로 확인합니다.</p>
    <p>인터넷 연결이 필요합니다. 설치 중 Node.js와 필요한 경우 Codex CLI를 공식 배포처에서 받습니다.</p>
    <a href={base+"SHA256SUMS.txt"} download>SHA-256 확인 파일</a>
   </details>
  </div>
 </section>;
}
