import { useState } from 'react';
import { CELL_PRESETS, cellSentence, type Cell } from '../domain/model';
import { Character } from './Character';

// 첫 실행 온보딩: ① 첫 한 칸 제안(프리셋 선택) ② 캐릭터 탭 리허설
// ③ 활동 공유 기본 OFF·개수 기본 비공개 안내. 건너뛰기 가능(MASTER_PLAN §5.2).
export function Onboarding(props: {
  initialCell: Cell;
  cushionColor: string;
  swirl: boolean;
  stitches: number;
  onComplete: (cell: Cell) => void;
}) {
  const [step, setStep] = useState(0);
  const [cell, setCell] = useState<Cell>(
    CELL_PRESETS.find((c) => c.trigger === props.initialCell.trigger) ?? CELL_PRESETS[0],
  );
  const [bubble, setBubble] = useState<string | null>(null);
  const [tapped, setTapped] = useState(false);

  return (
    <section className="screen onboarding">
      <p className="core-line">결정은 미루고, 옆자리는 지킨다.</p>

      {step === 0 && (
        <>
          <h1>오늘 지킬 건 한 칸이면 돼요</h1>
          <p className="entrusted">
            전부 바꾸지 않아도 돼요. 하루에 한 칸만 골라서, 그 한 개비를 미루는 연습을 해요.
          </p>
          <div className="chips">
            {CELL_PRESETS.map((c) => (
              <button
                key={c.trigger}
                className={cell.trigger === c.trigger ? 'chip picked' : 'chip'}
                onClick={() => setCell(c)}
              >
                {c.trigger}
              </button>
            ))}
          </div>
          <div className="cell-card">
            <span className="cell-label">첫 한 칸 제안</span>
            <p className="cell-sentence">{cellSentence(cell)}</p>
          </div>
          <button className="primary" onClick={() => setStep(1)}>
            이 한 칸으로 시작하기
          </button>
        </>
      )}

      {step === 1 && (
        <>
          <h1>캐릭터를 눌러보세요</h1>
          <div className="stage">
            <Character
              label="샘플 친구"
              bubble={bubble}
              swirl={props.swirl}
              bodyColor="#E4EBE2"
              onTap={() => {
                setBubble('음악 듣는 중 (샘플)');
                setTapped(true);
              }}
            />
          </div>
          <p className="hint">
            {tapped
              ? '이렇게 눌렀을 때만 보여요. 허락한 친구만, 눌렀을 때만 보여요.'
              : '방석을 한 번 눌러보세요. 활동 표시는 이렇게만 나타나요.'}
          </p>
          <p className="entrusted">
            내 활동은 기본으로 꺼져 있어요. 켜지 않으면 누구에게도 보이지 않아요.
          </p>
          <button className="primary" onClick={() => setStep(2)}>
            다음
          </button>
        </>
      )}

      {step === 2 && (
        <>
          <h1>숫자는 배경이에요</h1>
          <div className="stage">
            <Character
              label="나"
              swirl={props.swirl}
              bodyColor={props.cushionColor}
              stitches={props.stitches}
            />
          </div>
          <div className="card">
            <p>피운 개수는 기본 비공개예요. 기록해도 친구 화면에서는 아무 일도 일어나지 않아요.</p>
            <p>
              원하면 봉인 카드로 맡겨서, 친구가 다음 날에야 열 수 있게 보낼 수 있어요. 열었는지는
              알려주지 않아요.
            </p>
            <p>보상은 안 피운 것이 아니라 돌아온 것에 붙어요. 피워도 한 땀은 회수되지 않아요.</p>
          </div>
          <button className="primary" onClick={() => props.onComplete(cell)}>
            시작하기
          </button>
        </>
      )}

      <div className="onboarding-foot">
        <span className="step-dots" aria-label={`${step + 1}단계 / 3단계`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={i === step ? 'dot active' : 'dot'} />
          ))}
        </span>
        <button className="text-btn" onClick={() => props.onComplete(cell)}>
          건너뛰기
        </button>
      </div>
    </section>
  );
}
