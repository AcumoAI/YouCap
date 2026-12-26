import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import { Recorder } from './Recorder';

class RecorderErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="container">
          <div className="card" style={{ borderColor: 'rgba(239,68,68,0.5)' }}>
            <h3 style={{ marginTop: 0, color: '#fca5a5' }}>Recorder UI Error</h3>
            <p className="muted">{this.state.error.message}</p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RecorderErrorBoundary>
      <Recorder />
    </RecorderErrorBoundary>
  </React.StrictMode>
);
