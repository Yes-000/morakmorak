// 포그라운드 앱 감지와 활동 확정 규칙.
//
// 원칙:
// - 상위 활동 공유 토글(기본 OFF, 설정 탭)을 켠 경우에만 프로세스 이름을
//   읽는다(main.ts). 창 제목은 읽지 않고, 활동 히스토리는 저장하지 않는다.
//   곡명 같은 세부 활동은 눈 토글(detailSharing, 기본 숨김)이 따로
//   정하며, 이 파일은 상위 문구만 만든다.
// - 켜면 어떤 앱이든 '○○ 하는 중'으로 앱 이름 그대로 기본 표시한다.
//   알려진 앱은 정식 이름으로 바꾸고(카카오톡 등), 모르는 앱은 프로세스
//   이름을 정리해서 그대로 쓴다. 민감 앱 차단 목록은 두지 않는다 —
//   공유 여부는 토글 하나로 사용자가 정한다.
// - UnM 자신·탐색기·시스템 셸처럼 "앱 사용"이 아닌 창은 제외한다.

// 알려진 프로세스 이름(소문자, .exe 제외) → 정식 표시 이름
const KNOWN_APPS: Record<string, string> = {
  // 메신저·소셜
  kakaotalk: '카카오톡',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  line: 'LINE',
  whatsapp: 'WhatsApp',
  signal: 'Signal',
  skype: 'Skype',
  zoom: 'Zoom',
  teams: 'Teams',
  'ms-teams': 'Teams',
  // 브라우저
  chrome: 'Chrome',
  msedge: 'Edge',
  firefox: 'Firefox',
  whale: 'Whale',
  brave: 'Brave',
  opera: 'Opera',
  arc: 'Arc',
  vivaldi: 'Vivaldi',
  // 개발
  code: 'VS Code',
  cursor: 'Cursor',
  idea64: 'IntelliJ',
  pycharm64: 'PyCharm',
  webstorm64: 'WebStorm',
  goland64: 'GoLand',
  rider64: 'Rider',
  clion64: 'CLion',
  phpstorm64: 'PhpStorm',
  rubymine64: 'RubyMine',
  datagrip64: 'DataGrip',
  studio64: 'Android Studio',
  devenv: 'Visual Studio',
  'sublime_text': 'Sublime Text',
  'notepad++': 'Notepad++',
  githubdesktop: 'GitHub Desktop',
  windowsterminal: '터미널',
  wt: '터미널',
  conhost: '터미널',
  powershell: 'PowerShell',
  pwsh: 'PowerShell',
  cmd: '명령 프롬프트',
  // 문서·업무
  winword: 'Word',
  excel: 'Excel',
  powerpnt: 'PowerPoint',
  outlook: 'Outlook',
  onenote: 'OneNote',
  hwp: '한글',
  hangul: '한글',
  notion: 'Notion',
  obsidian: 'Obsidian',
  evernote: 'Evernote',
  figma: 'Figma',
  photoshop: 'Photoshop',
  illustrator: 'Illustrator',
  'adobe premiere pro': 'Premiere Pro',
  afterfx: 'After Effects',
  blender: 'Blender',
  unity: 'Unity',
  // 음악·영상
  spotify: 'Spotify',
  melon: '멜론',
  bugs: '벅스',
  flo: 'FLO',
  vlc: 'VLC',
  potplayer: '팟플레이어',
  potplayer64: '팟플레이어',
  gom: '곰플레이어',
  kmplayer: 'KMPlayer',
  // 게임·기타
  steam: 'Steam',
  'league of legends': '리그 오브 레전드',
  'leagueclientux': '리그 오브 레전드',
  valorant: 'VALORANT',
  overwatch: '오버워치',
  battlenet: 'Battle.net',
  'battle.net': 'Battle.net',
  epicgameslauncher: 'Epic Games',
  '1password': '1Password',
  bitwarden: 'Bitwarden',
  // 윈도우 기본 앱
  notepad: '메모장',
  calc: '계산기',
  calculatorapp: '계산기',
  mspaint: '그림판',
  systemsettings: '설정',
  taskmgr: '작업 관리자',
  snippingtool: '캡처 도구',
  'screenclippinghost': '캡처 도구',
};

// "앱 사용"이 아니라 표시를 만들지 않는 창: UnM 자신(구 이름 모락모락·
// morakmorak 프로세스 포함), 탐색기(바탕화면·
// 작업 표시줄 포함), 시스템 셸·잠금 화면·UWP 호스트·임베디드 웹뷰 등.
const EXCLUDED = new Set([
  'unm',
  'morakmorak',
  'morakmorak-desktop',
  '모락모락',
  'electron',
  'explorer',
  'dwm',
  'csrss',
  'smss',
  'winlogon',
  'logonui',
  'lockapp',
  'fontdrvhost',
  'sihost',
  'taskhostw',
  'runtimebroker',
  'dllhost',
  'backgroundtaskhost',
  'shellexperiencehost',
  'startmenuexperiencehost',
  'searchhost',
  'searchui',
  'searchindexer',
  'textinputhost',
  'ctfmon',
  'applicationframehost',
  'msedgewebview2',
  'widgets',
  'widgetservice',
  'openwith',
  'pickerhost',
  'credentialuibroker',
  'consent',
  'idle',
  'system',
  'registry',
]);

/** 서버 활동 문구 상한(40자)에서 ' 하는 중'을 뺀 앱 이름 최대 길이 */
const MAX_APP_NAME_LENGTH = 35;

/**
 * 프로세스 이름에서 앱 표시 이름을 도출한다. 제외 대상이거나 이름을 만들 수
 * 없으면 null. 알려진 앱은 정식 이름, 모르는 앱은 정리한 프로세스 이름 그대로.
 */
export function displayNameForProcess(processName: string | null): string | null {
  if (!processName) return null;
  // 경로가 섞여 와도 파일명만 쓴다. .exe는 떼어낸다.
  const base = processName.split(/[\\/]/).pop() ?? '';
  const raw = base.replace(/\.exe$/i, '').trim();
  if (!raw) return null;
  const key = raw.toLowerCase();
  if (EXCLUDED.has(key)) return null;
  const known = KNOWN_APPS[key];
  if (known) return known;

  const cleaned = raw
    // 서버가 거부하는 문자(꺾쇠·제어 문자)는 빼서 동기화가 조용히 실패하지 않게 한다
    .replace(/[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    // 아키텍처 접미사 제거 (FooBar64 → FooBar, app-x64 → app)
    .replace(/[-_ ]?(x64|x86|win64|win32|arm64)$/i, '')
    .replace(/(?<=[A-Za-z])(64|32)$/, '')
    // 구분자는 공백으로, CamelCase는 띄어 쓴다 (SomeRandomApp → Some Random App)
    .replace(/[_.]+/g, ' ')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .replace(/^[- ]+|[- ]+$/g, '')
    .trim();
  if (!cleaned || !/\p{L}/u.test(cleaned)) return null;
  const chars = [...cleaned];
  return chars.length > MAX_APP_NAME_LENGTH
    ? chars.slice(0, MAX_APP_NAME_LENGTH - 1).join('') + '…'
    : cleaned;
}

export type Classification =
  | { kind: 'app'; appName: string; label: string }
  | { kind: 'none' };

export function classifyProcess(processName: string | null): Classification {
  const appName = displayNameForProcess(processName);
  if (!appName) return { kind: 'none' };
  return { kind: 'app', appName, label: `${appName} 하는 중` };
}

export interface ConfirmerOptions {
  /**
   * 새 앱이 이 시간 이상 지속돼야 확정한다. 기본 0 = 첫 감지에서 바로 확정.
   * 폴링 간격(5초)이 이미 샘플링 역할을 해서, 잠깐 스친 앱은 대개 잡히지 않는다.
   */
  confirmMs?: number;
  /**
   * 제외 창(바탕화면·UnM 자신 등)이나 감지 실패가 이 시간 이상 이어지면
   * 표시를 지운다. 그전에는 직전 앱 표시를 유지해 깜빡이지 않는다.
   */
  clearMs?: number;
}

/**
 * 활동 확정 상태 기계.
 * - 앱 전환은 confirmMs(기본 0) 뒤 바로 반영된다 — 60초 확정·5분 유지 같은
 *   긴 지연은 두지 않는다(활동이 안 보인다는 지적 때문).
 * - 제외/감지 실패는 clearMs(기본 15초) 유예 뒤 표시를 지운다.
 */
export class ActivityConfirmer {
  private confirmed: Classification | null = null;
  private candidate: Classification | null = null;
  private candidateSince = 0;
  private noneSince: number | null = null;
  private readonly confirmMs: number;
  private readonly clearMs: number;

  constructor(opts: ConfirmerOptions = {}) {
    this.confirmMs = opts.confirmMs ?? 0;
    this.clearMs = opts.clearMs ?? 15_000;
  }

  /** 현재 표시할 분류(없으면 null)를 반환한다. now는 ms epoch. */
  observe(c: Classification, now: number): Classification | null {
    if (c.kind === 'none') {
      this.candidate = null;
      if (this.confirmed === null) return null;
      if (this.noneSince === null) this.noneSince = now;
      if (now - this.noneSince >= this.clearMs) {
        this.confirmed = null;
        this.noneSince = null;
      }
      return this.confirmed;
    }
    this.noneSince = null;
    if (this.confirmed?.kind === 'app' && this.confirmed.label === c.label) {
      this.candidate = null;
      return this.confirmed;
    }
    if (this.candidate?.kind !== 'app' || this.candidate.label !== c.label) {
      this.candidate = c;
      this.candidateSince = now;
    }
    if (now - this.candidateSince >= this.confirmMs) {
      this.confirmed = c;
      this.candidate = null;
    }
    return this.confirmed;
  }

  reset(): void {
    this.confirmed = null;
    this.candidate = null;
    this.noneSince = null;
  }
}

/**
 * 설정에 따라 최종 활동 문구를 만든다. 공유 OFF면 수동 상태도 표시하지 않는다.
 * 공유를 켜면 앱 이름 그대로('카카오톡 하는 중') 보여준다 — 별도 허용 토글 없음.
 */
export function activityLabel(
  confirmed: Classification | null,
  settings: { sharing: boolean; manualStatus: string | null },
): string | null {
  if (!settings.sharing) return null;
  if (confirmed && confirmed.kind === 'app') return confirmed.label;
  return settings.manualStatus;
}
