import React from 'react';
import { RefreshCw, Home } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '未知界面渲染异常',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[YESword ErrorBoundary]', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.assign('/');
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex items-center justify-center p-6">
        <div className="w-full max-w-md paper-card rounded-2xl p-8 sm:p-10 text-center space-y-5">
          <div className="flex justify-center">
            <BrandMark size={40} />
          </div>

          <div className="space-y-2">
            <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[var(--accent)]">
              RECOVERY · 温和恢复
            </p>
            <h1 className="font-serif-editorial text-2xl sm:text-3xl font-medium tracking-[-0.02em]">
              页面遇到了一点小插曲
            </h1>
            <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
              你的学习进度与词库数据均安全保存在本地与云端，刷新即可继续刚才的节律。
            </p>
          </div>

          {this.state.errorMessage && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-left font-mono-num text-[11px] text-[var(--ink-muted)] break-all">
              {this.state.errorMessage}
            </div>
          )}

          <div className="flex items-center justify-center gap-3 pt-1 flex-wrap">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              刷新恢复
            </button>

            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] transition-colors"
            >
              <Home className="w-4 h-4 text-[var(--ink-secondary)]" />
              返回首页
            </button>
          </div>
        </div>
      </div>
    );
  }
}
