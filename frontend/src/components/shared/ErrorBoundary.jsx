import { Component } from 'react';
import Button from '@/components/ui/Button';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-page p-6">
          <div className="max-w-md w-full rounded-lg border border-danger/40 bg-surface p-6 text-center space-y-3">
            <h1 className="text-lg font-bold text-main">Something went wrong</h1>
            <p className="text-xs text-muted">{this.state.error?.message || 'Unexpected rendering error.'}</p>
            <Button onClick={() => window.location.assign('/dashboard')}>Reload ERP</Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
