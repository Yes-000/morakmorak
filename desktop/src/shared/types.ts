// 메인 프로세스와 렌더러가 공유하는 타입.
// 활동 표시는 카테고리 라벨 또는 허용된 앱 라벨만 오간다. 원본 프로세스명·창 제목은 렌더러로 보내지 않는다.

export interface ActivitySettings {
  /** 활동 공유 기본 OFF (MASTER_PLAN §5.3 L0) */
  sharing: boolean;
  /** 앱 이름 표시 허용 (L2). 꺼져 있으면 카테고리만(L1) */
  allowAppName: boolean;
  /** 감지 실패/꺼짐일 때 쓰는 수동 상태. null이면 표시 없음 */
  manualStatus: string | null;
}

export const DEFAULT_SETTINGS: ActivitySettings = {
  sharing: false,
  allowAppName: false,
  manualStatus: null,
};

export interface MyActivity {
  /** 호버 말풍선에 쓸 문구. null이면 말풍선 없음(꺼짐·민감·미등록·감지 불가 모두 동일하게 보임) */
  label: string | null;
  /** 설정 미리보기용: 지금 감지된 카테고리(공유 꺼짐이어도 본인 화면에만) */
  previewCategory: string | null;
  settings: ActivitySettings;
}

export interface MorakBridge {
  getActivity(): Promise<MyActivity>;
  onActivity(cb: (a: MyActivity) => void): () => void;
  setSettings(patch: Partial<ActivitySettings>): Promise<MyActivity>;
  /** 캐릭터/패널 위에 있을 때만 true — 그 외에는 클릭이 뒤 앱으로 통과한다 */
  setInteractive(interactive: boolean): void;
  /** 패널 열림 여부에 따라 창 높이를 조절한다 */
  setPanelOpen(open: boolean): void;
  /** 무대를 화면 아래/위 가장자리로 옮긴다 */
  setStageEdge(edge: 'bottom' | 'top'): void;
  /** 항상 위 토글 */
  setAlwaysOnTop(on: boolean): void;
  /** 시작 시 자동 실행 토글 (Windows 로그인 항목) */
  setLaunchAtLogin(on: boolean): void;
  /** 캐릭터 가림(수동 숨김)으로 전환한다. 다시 보이기는 단축키/트레이 */
  hideWindow(): void;
  quit(): void;
}

declare global {
  interface Window {
    morak?: MorakBridge;
  }
}
