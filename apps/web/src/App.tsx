import React, { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPage } from './pages/AuthPage';
import { StudyPage } from './pages/StudyPage';
import { PracticePage } from './pages/PracticePage';
import { DecksPage } from './pages/DecksPage';
import { StatsPage } from './pages/StatsPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { SettingsPage } from './pages/SettingsPage';
import { useAuthStore } from './store/useAuthStore';
import { api, registerUnauthorizedHandler, reviewQueue } from './lib/api';
import { useTheme } from './lib/theme';
import { useAppearance } from './lib/appearance';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const AuthBootstrap: React.FC = () => {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const updateUser = useAuthStore((s) => s.updateUser);

  // Initialize theme & DIY appearance engine globally
  useTheme();
  useAppearance();

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      queryClient.clear();
      navigate('/auth', { replace: true });
    });
  }, [navigate]);

  useEffect(() => {
    if (!hydrated || !token) return;
    let active = true;

    api
      .me()
      .then((res) => {
        if (active) {
          updateUser(res.user);
          void reviewQueue.flush();
        }
      })
      .catch(() => {
        // 401 is handled by registerUnauthorizedHandler; network errors keep cached user usable
      });

    return () => {
      active = false;
    };
  }, [hydrated, token, updateUser]);

  return null;
};

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);

  if (!hydrated) {
    return (
      <div className="min-h-dvh bg-[var(--bg-canvas)] flex items-center justify-center">
        <div className="font-serif-editorial text-xl text-[var(--ink-muted)] animate-pulse">
          YESword
        </div>
      </div>
    );
  }

  if (!token) {
    return <Navigate to="/auth" replace />;
  }

  return <>{children}</>;
};

const GuestOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);

  if (!hydrated) return null;
  if (token) return <Navigate to="/" replace />;
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthBootstrap />
          <Routes>
            <Route
              path="/auth"
              element={
                <GuestOnly>
                  <AuthPage />
                </GuestOnly>
              }
            />

            <Route
              path="/"
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              <Route index element={<StudyPage />} />
              <Route path="practice" element={<PracticePage />} />
              <Route path="decks" element={<DecksPage />} />
              <Route path="stats" element={<StatsPage />} />
              <Route path="leaderboard" element={<LeaderboardPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <ToastContainer />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
