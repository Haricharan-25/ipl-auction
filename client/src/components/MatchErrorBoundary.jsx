import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

/**
 * Lightweight React Error Boundary protecting the Live Match Screen from ever going blank.
 */
export class MatchErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected match rendering error.'
    };
  }

  componentDidCatch(error, info) {
    console.error('[MatchErrorBoundary]', error, info?.componentStack);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof this.props.onRecover === 'function') {
      this.props.onRecover();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-slate-900/95 border border-rose-500/50 rounded-3xl p-6 sm:p-8 text-center max-w-lg mx-auto my-6 space-y-4 shadow-2xl">
          <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Match Display Interrupted
          </h2>
          <p className="text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-xl p-3 break-words">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={this.handleRecover}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm active:scale-95 transition"
          >
            <RotateCcw className="w-4 h-4" />
            Recover Match State
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
