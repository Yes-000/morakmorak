import {
  canOpenCard,
  isInviteExpired,
  type CardPayload,
  type InvitePayload,
} from '../domain/model';
import { Character } from './Character';

// 초대 링크를 연 화면. 가입 없이 친구로 등록할 수 있다.
// 등록은 이 기기에만 남고, 초대한 사람에게 읽음·등록 여부는 알려지지 않는다.
export function InviteReceive(props: {
  payload: InvitePayload;
  swirl: boolean;
  alreadyFriend: boolean;
  onRegister: () => void;
  onDismiss: () => void;
}) {
  const { payload } = props;
  const expired = isInviteExpired(payload);
  return (
    <section className="screen">
      <p className="core-line">옆자리 초대장이에요</p>
      <h1>{payload.name}님이 옆자리를 비워뒀어요</h1>
      <div className="stage">
        <Character label={payload.name} bodyColor={payload.cushionColor} swirl={props.swirl} />
      </div>
      <div className="card">
        <p>“{payload.message}”</p>
      </div>
      <p className="entrusted">
        모락모락은 하루에 한 칸을 미루는 연습을 하는 방이에요. 개수는 기본으로 보이지 않아요.
        가입도 답장도 필요 없어요.
      </p>
      {expired ? (
        <>
          <p className="hint">이 초대 링크는 만료됐어요(72시간). 새 링크를 받아주세요.</p>
          <button className="primary" onClick={props.onDismiss}>
            둘러보기
          </button>
        </>
      ) : props.alreadyFriend ? (
        <>
          <p className="hint">이미 친구로 등록돼 있어요.</p>
          <button className="primary" onClick={props.onDismiss}>
            방으로 가기
          </button>
        </>
      ) : (
        <>
          <button className="primary" onClick={props.onRegister}>
            친구로 등록하기
          </button>
          <button className="sub-btn wide" onClick={props.onDismiss}>
            그냥 둘러보기
          </button>
          <p className="hint">
            등록은 이 기기에만 남아요. {payload.name}님에게 등록 여부는 알려지지 않아요.
          </p>
        </>
      )}
    </section>
  );
}

// 봉인 카드 링크를 연 화면. 겉면에는 개수·시각 어떤 정보도 없다.
// 보관함에 넣으면 다음 날부터 열 수 있고, 열람 여부는 보낸 사람에게 통지되지 않는다.
export function CardReceive(props: {
  payload: CardPayload;
  today: string;
  swirl: boolean;
  alreadySaved: boolean;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const { payload } = props;
  const openable = canOpenCard(
    { ...payload, opened: false },
    props.today,
  );
  return (
    <section className="screen">
      <p className="core-line">맡겨둔 카드가 도착했어요</p>
      <h1>{payload.fromName}님이 맡긴 카드예요</h1>
      <div className="stage">
        <Character label={payload.fromName} bodyColor={payload.cushionColor} swirl={props.swirl} />
      </div>
      <div className="sealed-card" aria-label="봉인된 카드">
        <span className="sealed-string" aria-hidden="true" />
        <p>{openable ? '이제 열 수 있는 카드예요.' : '아직 봉인돼 있어요.'}</p>
        <p className="hint">
          {openable
            ? '보관함에서 열어보거나, 그대로 둬도 돼요.'
            : `${payload.openAfter}부터 열 수 있어요. 그 전에는 열리지 않아요.`}
        </p>
      </div>
      <p className="entrusted">
        여는 건 받는 사람이에요. 열었는지, 그대로 뒀는지는 {payload.fromName}님에게 알려지지
        않아요.
      </p>
      {props.alreadySaved ? (
        <>
          <p className="hint">이미 보관함에 들어 있어요.</p>
          <button className="primary" onClick={props.onDismiss}>
            보관함으로 가기
          </button>
        </>
      ) : (
        <>
          <button className="primary" onClick={props.onSave}>
            보관함에 넣기
          </button>
          <button className="sub-btn wide" onClick={props.onDismiss}>
            그대로 두기
          </button>
        </>
      )}
    </section>
  );
}
