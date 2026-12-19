import { GUEST_MESSAGE_MAX, GUEST_NAME_MAX, type GuestCard } from '../domain/guest';
import { isInviteExpired, type InvitePayload } from '../domain/model';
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
        UnM은 친구·회사 동료·연인·가족 캐릭터가 화면 가장자리에서
        채팅하고 응원하는 캐릭터 메신저예요. 옆자리 캐릭터와 짧게 말할 수
        있고, 가입도 답장도 필요 없어요. 감연 캠페인은 설정에서 켜는
        선택 기능이에요.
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

// 구 봉인 카드 링크(#seal=/#card=)를 연 경우의 안내. 봉인 카드는
// QUIT_PLAN에서 폐기되어 더 이상 열거나 보관하지 않는다.
export function LegacyCardNotice(props: { onDismiss: () => void }) {
  return (
    <section className="screen">
      <p className="core-line">옆자리</p>
      <h1>봉인 카드는 더 이상 쓰지 않아요</h1>
      <div className="card">
        <p>
          개수 공유는 설정의 오늘 기록 탭 토글 하나로 바뀌었어요. 이 링크의 카드는 열거나
          보관하지 않았어요.
        </p>
      </div>
      <button className="primary" onClick={props.onDismiss}>
        둘러보기
      </button>
    </section>
  );
}

// 손님 카드 확인 화면. 표시 전 확인이 원칙이라, 이름·한마디를 먼저
// 보여주고 사용자가 받아들일 때만 무대에 올린다. 텍스트는 React가
// 이스케이프해 렌더링한다(HTML 주입 불가).

export function GuestReceive(props: {
  card: GuestCard;
  swirl: boolean;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const { card } = props;
  return (
    <section className="screen">
      <p className="core-line">손님 카드가 도착했어요</p>
      <h1>{card.name}님이 옆자리에 앉고 싶어해요</h1>
      <div className="stage">
        <Character
          label={card.name}
          bodyColor={card.color}
          variant={card.variant}
          swirl={props.swirl}
        />
      </div>
      <div className="card">
        <p>“{card.message || '옆자리에 잠깐 앉아 있어요'}”</p>
        <p className="hint block">
          이름은 최대 {GUEST_NAME_MAX}자, 한마디는 최대 {GUEST_MESSAGE_MAX}자까지만
          실려요. 개수·기록 시각·활동 정보는 카드에 들어 있지 않아요.
        </p>
      </div>
      <p className="entrusted">
        받아들이면 무대에 손님으로 하루(24시간) 머물고, 탭하면 말랑공을 던지고
        길게 누르면 내 화면에 고정할 수 있어요. 실시간 연결은 아니에요.
      </p>
      <button className="primary" onClick={props.onAccept}>
        무대에 앉히기
      </button>
      <button className="sub-btn wide" onClick={props.onDismiss}>
        받지 않기
      </button>
    </section>
  );
}
