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

// 더 이상 쓰지 않는 카드 링크(#seal=/#card=/#guest=)를 연 경우의 안내.
// 내용은 열거나 보관하지 않고, 그룹코드로 만나는 길만 알려준다.
export function LegacyCardNotice(props: { onDismiss: () => void }) {
  return (
    <section className="screen">
      <p className="core-line">옆자리</p>
      <h1>이 카드는 더 이상 쓰지 않아요</h1>
      <div className="card">
        <p>
          친구와는 그룹코드로 만나요. 로그인해 그룹을 만들고 그룹코드를
          친구에게 보내거나, 친구에게 받은 그룹코드를 입력하면 무대에서
          함께 앉을 수 있어요. 이 링크의 내용은 열거나 보관하지 않았어요.
        </p>
      </div>
      <button className="primary" onClick={props.onDismiss}>
        둘러보기
      </button>
    </section>
  );
}

