import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-6 shadow-sm border border-light-outline-variant/40 dark:border-dark-outline-variant/40 flex flex-col gap-4">
            <h1 className="font-display text-xl font-bold text-light-error dark:text-dark-error">
              Carrom Strike Connection Issue
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-md bg-light-primary text-light-on-primary font-label text-sm font-semibold hover:bg-light-primary-container transition-colors"
            >
              Reload Carrom Strike
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
