// 메인 프로세스와 렌더러가 공유하는 타입.
// 활동 표시는 '○○ 하는 중' 문구만 오간다. 원본 프로세스명·창 제목은 렌더러로 보내지 않는다.

export interface ActivitySettings {
  /**
   * 상위 활동 공유 기본 켜짐(설정 탭 토글). 켜면 지금 쓰는 앱 이름이
   * '카카오톡 하는 중'처럼 호버할 때만 기본으로 보이고, 로그인한 경우
   * 서버와 동기화된다. 끄면 서버 문구도 삭제된다.
   */
  sharing: boolean;
  /** 상위 기본값 켜짐 마이그레이션 완료 표시(없으면 한 번 켜짐으로 옮긴다). */
  sharingDefaultV2: boolean;
  /**
   * 세부 활동 보이기 눈 토글. 기본 켜짐(눈 뜸): 곡명·영상 제목 같은
   * 세부는 감으면 보이지도, 서버로 보내지지도 않는다.
   */
  detailSharing: boolean;
  /** 세부 기본값 켜짐 마이그레이션 완료 표시(없으면 한 번 켜짐으로 옮긴다). */
  detailDefaultV2: boolean;
  /** 감지 실패/꺼짐일 때 쓰는 수동 상태. null이면 표시 없음 */
  manualStatus: string | null;
}

export const DEFAULT_SETTINGS: ActivitySettings = {
  sharing: true,
  sharingDefaultV2: true,
  detailSharing: true,
  detailDefaultV2: true,
  manualStatus: null,
};

export interface MyActivity {
  /** 호버 활동 알약에 쓸 문구. null이면 알약 없음(꺼짐·제외 창·감지 불가 모두 동일하게 보임) */
  label: string | null;
  /** 설정 미리보기용: 지금 감지된 활동 문구(공유를 켰을 때만 감지하므로 꺼짐이면 null) */
  previewLabel: string | null;
  settings: ActivitySettings;
}

export interface DisplayInfo {
  id: number;
  /** '모니터 1 (주)' 같은 표시 이름 */
  label: string;
  width: number;
  height: number;
  primary: boolean;
  /** 지금 무대가 있는 모니터인지 */
  current: boolean;
}

/**
 * 가입 필수 동의 문서 버전(terms.html·privacy.html 시행일).
 * 서버 lib/config.js와 같아야 하며, 선택 동의(통계/공유)와 분리한다.
 */
export const TERMS_VERSION = '2026-12-21';
export const PRIVACY_VERSION = '2026-12-22';
export interface RequiredConsent {
  termsAgreed: boolean;
  privacyAgreed: boolean;
  termsVersion: string;
  privacyVersion: string;
}

/** 앱 안 소셜 로그인 창 결과. 성공하면 1회용 교환 코드만 돌아온다. */
export interface SocialLoginResult {
  code?: string;
  error?: string;
  cancelled?: boolean;
}

export interface MorakBridge {
  getActivity(): Promise<MyActivity>;
  onActivity(cb: (a: MyActivity) => void): () => void;
  setSettings(patch: Partial<ActivitySettings>): Promise<MyActivity>;
  /** 시스템 전체 무입력 시간(초, powerMonitor). 못 읽으면 null */
  getSystemIdleSeconds(): Promise<number | null>;
  /** 시스템 무입력 시간을 주기적으로 받는다(상태 자동 판정용) */
  onSystemIdleSeconds(cb: (idleSeconds: number) => void): () => void;
  /** 캐릭터/패널 위에 있을 때만 true — 그 외에는 클릭이 뒤 앱으로 통과한다 */
  setInteractive(interactive: boolean): void;
  /** 패널 열림 여부에 따라 창 높이를 조절한다 */
  setPanelOpen(open: boolean): void;
  /** 무대를 화면 아래/위 가장자리로 옮긴다 */
  setStageEdge(edge: 'bottom' | 'top' | 'left' | 'right'): void;
  /** 항상 위 토글 */
  setAlwaysOnTop(on: boolean): void;
  /** 시작 시 자동 실행 토글 (Windows 로그인 항목) */
  setLaunchAtLogin(on: boolean): void;
  /** 캐릭터 가림(수동 숨김)으로 전환한다. 다시 보이기는 단축키/트레이 */
  hideWindow(): void;
  quit(): void;
  /** 허용 목록(UnM 웹·API)에 있는 주소만 기본 브라우저로 연다 */
  openExternal(url: string): void;
  /** 연결된 모니터 목록과 지금 무대가 있는 모니터 */
  getDisplays(): Promise<DisplayInfo[]>;
  /** 무대를 고른 모니터로 옮기고 갱신된 목록을 돌려준다 */
  selectDisplay(id: number): Promise<DisplayInfo[]>;
  /**
   * 세션 토큰 보관(safeStorage: Windows DPAPI/macOS 키체인/Linux 시크릿 서비스).
   * 암호화를 못 쓰는 환경이면 get은 null, set은 false를 돌려준다.
   * 렌더러 localStorage에는 토큰 원문을 남기지 않는다.
   */
  getAuthToken(): Promise<string | null>;
  setAuthToken(token: string): Promise<boolean>;
  clearAuthToken(): Promise<void>;
  /**
   * 소셜 로그인을 외부 브라우저가 아니라 앱 안 로그인 창에서 진행한다.
   * 완료되면 1회용 교환 코드를 돌려주고, 렌더러가 세션으로 바꾼다.
   */
  openSocialLogin(
    provider: 'kakao' | 'google',
    consent?: RequiredConsent,
  ): Promise<SocialLoginResult>;
}

declare global {
  interface Window {
    morak?: MorakBridge;
  }
}
