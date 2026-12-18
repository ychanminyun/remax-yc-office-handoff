import claude from "./claude-directory.json" with {type:"json"};
import chatgpt from "./chatgpt-directory.json" with {type:"json"};

const snapshots = {claude,chatgpt};
const liveSources = new Set();
const requests = new Map();
// Only the provider name is sent. Match private task text against the returned directory here.
export function refreshDirectory(provider) {
  if (!["claude","chatgpt"].includes(provider)) return;
  if (typeof location === "undefined") return;
  const canvas = location.hostname === "23bf83f6-89fa-494f-af9f-91d33a45ae34.frame.claudeusercontent.com";
  if (!canvas && !["localhost","127.0.0.1"].includes(location.hostname)) return;
  const prior = requests.get(provider);
  if (prior && Date.now()-prior < 3600000) return;
  requests.set(provider,Date.now());
  const origin = canvas || location.port === "8090" ? "http://localhost:3000" : location.origin;
  fetch(origin+"/api/office-tool-directory?provider="+provider,{credentials:"omit"}).then(r=>{
    if (!r.ok) throw Error();
    return r.json();
  }).then(data=>{
    if (!Array.isArray(data.items) || !data.items.length) throw Error();
    snapshots[provider]=data;
    liveSources.add(provider);
  }).catch(()=>{liveSources.delete(provider);requests.set(provider,Date.now()-3540000);});
}

const language = [
  [/지라|지이라/i,"jira"], [/리니어/i,"linear"], [/허브스팟/i,"hubspot"], [/아사나/i,"asana"],
  [/깃허브/i,"github"], [/메일|이메일/i,"email inbox"], [/일정|달력|캘린더/i,"calendar scheduling"],
  [/고객 관계|영업 기회|영업 파이프라인/i,"crm sales pipeline"], [/이슈|버그 추적|티켓/i,"issue tracking tickets"],
  [/번역/i,"translate translation"], [/항공권|비행기표/i,"flights booking"], [/호텔|숙소/i,"hotel booking"],
  [/음악|플레이리스트/i,"music playlist"], [/날씨|예보/i,"weather forecast"],
  [/논문|학술/i,"academic papers research"], [/회의록|회의 녹취/i,"meeting transcript notes"],
  [/스프레드시트|엑셀/i,"spreadsheet excel"], [/발표 자료|프레젠테이션/i,"presentation slides"],
  [/고객 문의|고객 지원/i,"customer support"], [/브라우저 테스트/i,"browser testing"],
  [/저장소|풀 리퀘스트/i,"repository pull request"], [/전자서명/i,"electronic signature"],
];
const stop = new Set("plugin plugins find skill skills connector tool please app search use using get need for the in and this with from help make create run can task new add look up list my me to work agent project how official desktop claude chatgpt install generate write read analyze check show research about using website files file data".split(" "));
const words = s => (s.toLowerCase().match(/[a-z0-9][a-z0-9.+#-]*/g)||[]).filter(w=>w.length>1&&!stop.has(w));

export function directoryMatches(task,provider) {
  refreshDirectory(provider);
  const {checkedAt,items}=snapshots[provider];
  const source=liveSources.has(provider)?"공식 목록 조회":"공식 목록 저장본";
  const provenance=source+" · "+checkedAt.slice(0,10);
  const normalized=task.toLowerCase();
  const translated=language.filter(([pattern])=>pattern.test(task)).map(([,value])=>value).join(" ");
  const tokens=[...new Set(words(normalized+" "+translated))];
  if (!tokens.length) return {provenance,matches:[]};
  const counts=new Map(tokens.map(w=>[w,0]));
  const docs=items.map(([name,desc,href])=>{
    const title=words(name), terms=new Set([...title,...words(desc)]);
    for(const w of tokens) if(terms.has(w)) counts.set(w,counts.get(w)+1);
    return {name,desc,href,title,terms};
  });
  const ranked=docs.map(d=>{
    const wordName=d.name.toLowerCase().trim();
    const phrase=" "+((normalized+" "+translated).match(/[a-z0-9.+#-]+/g)||[]).join(" ")+" ";
    const exact=wordName.length>2 && !stop.has(wordName) && phrase.includes(" "+wordName+" ");
    const named=exact || (d.title.length>=2 && d.title.every(w=>tokens.includes(w)));
    const hits=tokens.filter(w=>d.terms.has(w));
    const score=hits.reduce((n,w)=>n+(1+Math.log(items.length/(counts.get(w)+1)))*(d.title.includes(w)?2:1),0);
    return {...d,hits,score:score+(named?50:0), eligible:named || (hits.length>=2 && score>=8)};
  }).filter(d=>d.eligible).sort((a,b)=>b.score-a.score);
  const best=ranked[0];
  return {provenance, matches:ranked.filter(d=>d.score>=best.score*.8).slice(0,3).map(d=>({
    label:(provider==="claude"?"Claude Desktop":"ChatGPT Desktop")+" · "+d.name, href:d.href,
    detail:"요청의 "+d.hits.slice(0,3).join(" · ")+" 관련 기능을 제공해요. "+d.desc+" 공식 페이지에서 추가하거나 연결하세요. · "+provenance
  }))};
}
