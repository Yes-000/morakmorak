// 홈 무대 위 카드 줄: 내 프로필 / 오늘 기록 칩 / 표시 그룹 현황.
// 무대(scene) 밖에 있어 캐릭터 걷기·제스처(공·커지기·고정)를 가리지 않는다.
// 가림 모드에서는 개수 숫자를 내지 않는다(todaySummary가 보장).
import { Character } from './Character';
import { LineIcon } from './LineIcon';
import { PRESENCE_LABEL, type Prefs, type Presence } from './prefs';
import type { RealStageMember } from './groupLogic';
import { onlineLabel, todaySummary } from './mainTabs';
import type { AppliedCustomCharacter } from '../domain/customCharacter';

export interface HomeCardsProps {
  prefs: Prefs;
  myName: string;
  myColor: string;
  myCustom?: AppliedCustomCharacter | null;
  swirl: boolean;
  effectivePresence: Presence;
  quitCampaign: boolean;
  hide: boolean;
  todayCount: number | null;
  lastRecordAt: number | null;
  loggedIn: boolean;
  /** 표시 켠 실제 그룹 이름들. */
  shownGroupNames: string[];
  /** 표시 그룹 멤버(본인 제외). */
  realMembers: RealStageMember[];
  onOpenProfile: () => void;
  onOpenRecord: () => void;
  onOpenGroups: () => void;
}

export function HomeCards(props: HomeCardsProps) {
  const { prefs } = props;
  const summary = todaySummary({
    quitCampaign: props.quitCampaign,
    hide: props.hide,
    count: props.todayCount,
    lastAt: props.lastRecordAt,
  });
  const online = onlineLabel(props.realMembers);
  const hasShownGroup = props.shownGroupNames.length > 0;

  return (
    <div className="home-cards">
      <div className="home-cards-row">
        <button
          type="button"
          className="home-card home-me-card"
          aria-label="내 프로필 열기"
          onClick={props.onOpenProfile}
        >
          <Character
            bare
            label={props.myName}
            size={56}
            bodyColor={props.myColor}
            variant={prefs.variant}
            custom={props.myCustom ?? null}
            swirl={props.swirl}
            pose={
              props.effectivePresence === 'offline'
                ? 'sleep'
                : props.effectivePresence === 'away'
                  ? 'doze'
                  : 'idle'
            }
          />
          <span className="home-me-text">
            <span className="home-me-name">
              {props.myName}
              <span
                className={`presence-dot presence-${props.effectivePresence}`}
                aria-hidden="true"
              />
              <span className="home-me-presence">
                {PRESENCE_LABEL[props.effectivePresence]}
              </span>
            </span>
            <span className="home-me-status">
              {prefs.statusEmoji} {prefs.statusMessage.trim() || '옆자리를 지키는 중'}
            </span>
          </span>
        </button>

        <button
          type="button"
          className="home-card home-today-card"
          aria-label={props.quitCampaign ? '오늘 기록 열기' : '대화 기록 열기'}
          onClick={props.onOpenRecord}
        >
          <span className="cell-label icon-label"><LineIcon name="note" size={15} /> {props.quitCampaign ? '오늘 기록' : '대화 기록'}</span>
          <span className="home-today-headline">{summary.headline}</span>
          {summary.detail && <span className="home-today-detail">{summary.detail}</span>}
        </button>
      </div>

      <button
        type="button"
        className="home-card home-group-card"
        aria-label="그룹 열기"
        onClick={props.onOpenGroups}
      >
        {hasShownGroup ? (
          <>
            <span className="home-group-members" aria-hidden="true">
              {props.realMembers.slice(0, 6).map((m) => (
                <span key={m.id} className="home-group-member">
                  <Character
                    bare
                    label={m.name}
                    size={56}
                    bodyColor={m.color}
                    variant={m.variant}
                    custom={m.customCharacter}
                    swirl={false}
                    pose={m.presence === 'offline' ? 'sleep' : m.presence === 'away' ? 'doze' : 'idle'}
                  />
                  <span className={`presence-dot presence-${m.presence}`} />
                </span>
              ))}
              {props.realMembers.length === 0 && (
                <span className="home-group-empty">아직 혼자예요</span>
              )}
            </span>
            <span className="home-group-text">
              <strong>{props.shownGroupNames.join(' · ')}</strong>
              <span>{online ?? '그룹코드로 친구를 초대해요'}</span>
            </span>
          </>
        ) : (
          <>
            <span className="group-entry-icon home-group-icon" aria-hidden="true">
              <LineIcon name="users" size={24} />
            </span>
            <span className="home-group-text">
              <strong>친구와 함께 앉기</strong>
              <span>
                {props.loggedIn
                  ? '그룹을 만들어 그룹코드를 보내면 무대에서 만나요'
                  : '로그인하고 그룹을 만들면 그룹코드로 친구를 초대할 수 있어요'}
              </span>
            </span>
          </>
        )}
        <span className="home-card-arrow" aria-hidden="true"><LineIcon name="chevronRight" size={20} /></span>
      </button>
    </div>
  );
}
