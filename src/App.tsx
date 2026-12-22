import React from 'react';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import Auth from './components/Auth';
import Dashboard from './components/Dashboard';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Memorai render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-gutter-lg bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
          <div className="max-w-md w-full rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg space-y-gutter-md">
            <h1 className="font-headline text-headline-md">Something went wrong</h1>
            <p className="font-mono text-mono-sm text-light-error dark:text-dark-error break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AppContent: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-surface dark:bg-dark-surface transition-colors duration-state-change">
        <div
          className="animate-spin rounded-full h-10 w-10 border-2 border-light-outline-variant dark:border-dark-outline-variant border-t-light-primary dark:border-t-dark-primary"
          role="status"
          aria-label="Loading Memorai"
        />
      </div>
    );
  }

  return user ? <Dashboard /> : <Auth />;
};

function App() {
  return (
    <ThemeProvider>
      <AppErrorBoundary>
        <AuthProvider>
          <div className="App">
            <AppContentWithToaster />
          </div>
        </AuthProvider>
      </AppErrorBoundary>
    </ThemeProvider>
  );
}

const AppContentWithToaster: React.FC = () => {
  const { isDarkMode } = useTheme();

  return (
    <>
      <AppContent />
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: isDarkMode ? '#16161A' : '#FFFFFF',
            color: isDarkMode ? '#F4F4F5' : '#09090B',
            border: isDarkMode ? '1px solid #27272A' : '1px solid #E4E4E7',
            borderRadius: '10px',
            fontFamily: '"Instrument Sans", -apple-system, BlinkMacSystemFont, sans-serif',
            fontSize: '13px',
            fontWeight: '500',
            boxShadow: 'none',
          },
        }}
      />
    </>
  );
};

export default App;
