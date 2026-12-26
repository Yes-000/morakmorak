// 루트 에러 경계: 렌더링 예외가 나도 투명한 빈 오버레이 대신 한국어
// 안내와 다시 시도(상태 초기화)/새로고침 버튼을 보여준다.
// App이 죽으면 클릭 통과(setIgnoreMouseEvents) 해제도 함께 멈추므로,
// 오류를 잡는 즉시 창을 상호작용 가능하게 되돌려 버튼을 누를 수 있게 한다.
// 색상 변수는 .root 안에만 있어 App이 없을 때 못 쓰므로 리터럴 색을 쓴다.
import { Component, type CSSProperties, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** 새로고침 동작. 테스트에서 주입할 수 있게 분리했다. */
  reload?: () => void;
  /** 렌더링 오류 시 오류 코드만 보고하는 콜백(본문·스택은 보내지 않는다). */
  onError?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

const wrapStyle: CSSProperties = {
  height: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 20,
  fontFamily: "Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
};

const cardStyle: CSSProperties = {
  maxWidth: 360,
  width: '100%',
  textAlign: 'center',
  background: '#fffcf7',
  color: '#33302b',
  border: '1px solid #d8c6ae',
  borderRadius: 20,
  padding: '28px 24px',
  boxShadow: '0 14px 36px rgba(70, 51, 92, 0.2)',
  pointerEvents: 'auto',
};

const primaryBtnStyle: CSSProperties = {
  flex: 1,
  border: 0,
  borderRadius: 14,
  padding: '12px 16px',
  background: '#5f4a75',
  color: '#fffcf7',
  fontWeight: 800,
  cursor: 'pointer',
};

const subBtnStyle: CSSProperties = {
  flex: 1,
  border: '1px solid #d8c6ae',
  borderRadius: 14,
  padding: '12px 16px',
  background: 'transparent',
  color: 'inherit',
  fontWeight: 700,
  cursor: 'pointer',
};

/** 오류 안내 화면. 경계와 분리해 렌더링만 테스트할 수 있게 했다. */
export function ErrorFallback(props: {
  onRetry: () => void;
  onReload: () => void;
}) {
  return (
    <div style={wrapStyle} role="alert">
      <div style={cardStyle} data-interactive="true">
        <p style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800 }}>
          문제가 생겼어요
        </p>
        <p
          style={{
            margin: '0 0 20px',
            fontSize: '0.875rem',
            lineHeight: 1.6,
            color: '#655c52',
            wordBreak: 'keep-all',
          }}
        >
          화면을 그리는 중에 오류가 났어요. 다시 시도하면 대부분 원래대로
          돌아와요.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={primaryBtnStyle} onClick={props.onRetry}>
            다시 시도
          </button>
          <button type="button" style={subBtnStyle} onClick={props.onReload}>
            새로고침
          </button>
        </div>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('[UnM] 렌더링 오류', error);
    this.props.onError?.();
    // 클릭 통과 상태로 굳으면 버튼을 누를 수 없다.
    if (typeof window !== 'undefined') {
      window.morak?.setInteractive(true);
    }
  }

  /** 오류 상태를 초기화하고 자식을 다시 그린다. */
  retry = () => {
    this.setState({ hasError: false });
  };

  reload = () => {
    if (this.props.reload) {
      this.props.reload();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={this.retry} onReload={this.reload} />;
    }
    return this.props.children;
  }
}
