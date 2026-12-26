// 루트 에러 경계: 렌더링 예외가 나도 하얀 화면 대신 한국어 안내와
// 다시 시도(상태 초기화)/새로고침 버튼을 보여준다.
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
  minHeight: '100dvh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 20,
  background: 'var(--bg, #f7f3ee)',
  color: 'var(--ink, #33302b)',
  fontFamily:
    "Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif",
};

const cardStyle: CSSProperties = {
  maxWidth: 360,
  width: '100%',
  textAlign: 'center',
  background: 'var(--panel, #fffcf7)',
  border: '1px solid var(--line, #e4dad0)',
  borderRadius: 20,
  padding: '28px 24px',
  boxShadow: '0 12px 32px -10px rgba(51, 48, 43, 0.35)',
};

const primaryBtnStyle: CSSProperties = {
  flex: 1,
  border: 0,
  borderRadius: 14,
  padding: '12px 16px',
  background: 'var(--primary, #6d5a7e)',
  color: 'var(--on-primary, #ffffff)',
  fontWeight: 800,
  cursor: 'pointer',
};

const subBtnStyle: CSSProperties = {
  flex: 1,
  border: '1px solid var(--line, #e4dad0)',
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
      <div style={cardStyle}>
        <p style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800 }}>
          문제가 생겼어요
        </p>
        <p
          style={{
            margin: '0 0 20px',
            fontSize: '0.875rem',
            lineHeight: 1.6,
            color: 'var(--muted, #6f675e)',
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
