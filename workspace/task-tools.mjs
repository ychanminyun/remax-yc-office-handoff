import { directoryMatches } from "./directory-search.mjs";
// Preserve existing guidance for curated workflows.
const directories = {
  claude: 'https://claude.com/marketplace/connectors-plugins',
  chatgpt: 'https://chatgpt.com/apps/'
};
const catalog = [
  { name: 'vidIQ', terms: /vidiq|유튜브|쇼츠|youtube|shorts/i,
    need: /vidiq|기존|채널|조회수|경쟁|분석|조사|공부|통계|channel|analytics|existing|research|audit|look up|fetch/i,
    why: '채널의 기존 영상과 성과 자료를 조회하는 데 쓸 수 있어요.',
    claude: 'https://claude.com/marketplace/connectors/vidiq', chatgpt: 'https://chatgpt.com/plugins/vidiq' },
  { name: 'Google Drive', terms: /google drive|구글\s*드라이브|드라이브|\bdrive\b/i, why: '드라이브 파일을 찾아 열 때 계정 접근이 필요해요.' },
  { name: 'Notion', terms: /notion|노션/i, why: '워크스페이스의 페이지나 데이터베이스에 접근할 때 필요해요.', claude: 'https://claude.com/marketplace/connectors/notion' },
  { name: 'Canva', terms: /canva|캔바/i, why: 'Canva에 저장한 디자인이나 템플릿을 열고 편집할 때 필요해요.' },
  { name: 'Slack', terms: /slack|슬랙/i, why: '워크스페이스의 채널과 메시지를 찾을 때 필요해요.' },
  { name: 'Figma', terms: /figma|피그마/i, why: '디자인 파일의 레이어와 화면 정보를 읽을 때 필요해요.' },
  { name: 'Claude 문서 스킬', terms: /pdf|powerpoint|pptx|excel|xlsx|docx/i, need: /스킬|skill/i,
    why: 'Claude에서 문서 생성·처리 스킬의 활성화 방법을 확인할 수 있어요.', claude: 'https://support.claude.com/en/articles/12512180-use-skills-in-claude', only: 'claude' }
];

/** @param {string} task @param {string} [choice] */
export function findTaskTools(task, choice = 'claude') {
  const provider = choice === 'chatgpt' ? 'chatgpt' : 'claude';
  const desktop = provider === 'chatgpt' ? 'ChatGPT Desktop' : 'Claude Desktop';
  const explicit = /플러그인|커넥터|스킬|plugin|connector|\bskill\b/i.test(task);
  if (/^(역할|직무|담당)\s*[:：]|플러그인 없이|without (?:a |any )?(?:plugin|connector)/i.test(task)) return [];
  const access = /읽|찾|조회|검색|가져|저장|열어|확인|접근|연결|편집|만들|추가|올려|수정|fetch|search|look up|read|find|access|edit|create|save|open|connect|retrieve/i.test(task);
  const matches = catalog.filter(item => (!item.only || item.only === provider) && item.terms.test(task) && (item.need ? item.need.test(task) || explicit : explicit || access));
  if (!matches.length) {
    const result = directoryMatches(task,provider);
    if (result.matches.length) return result.matches;
    return explicit ? [{label:desktop+" 공식 디렉터리",href:directories[provider],detail:"이 요청에 맞는 설치 후보를 찾지 못했어요. 서비스명이나 필요한 기능을 더 구체적으로 알려 주세요. · "+result.provenance}] : [];
  }
  return matches.map(item => ({
    label: desktop + ' · ' + item.name,
    href: item[provider] || directories[provider],
    detail: item.why + (/마스터\s*프롬프트|master prompt/i.test(task) && item.name === 'vidIQ' ? ' 참고할 마스터 프롬프트 파일도 함께 제공해 주세요.' : '') + ' ' + desktop + '에서 ' + item.name + '의 제공 기능과 권한을 확인하고 필요하면 추가하거나 활성화해 주세요.'
  }));
}
