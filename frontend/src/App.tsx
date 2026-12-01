import React, { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { AnalyticsPage } from "@/pages/AnalyticsPage";
import { ForgotPasswordPage, LoginPage, RegisterPage } from "@/pages/AuthPages";
import { BenchmarksPage } from "@/pages/BenchmarksPage";
import { ChatPage } from "@/pages/ChatPage";
import { ExploreModelsPage } from "@/pages/ExploreModelsPage";
import { HistoryPage } from "@/pages/HistoryPage";
import { IntelligentRouterPage } from "@/pages/IntelligentRouterPage";
import { LibraryPage } from "@/pages/LibraryPage";
import { RulesPage } from "@/pages/RulesPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { SharedConversationPage } from "@/pages/SharedConversationPage";
import { useAppStore } from "@/store/useAppStore";
import type { User, UserPreferences, Workspace } from "@/types";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, user, setAuth, setWorkspaces, setPreferences, logout } = useAppStore();
  const [checking, setChecking] = useState(Boolean(token && !user));

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      if (!token) {
        setChecking(false);
        return;
      }
      if (user) {
        setChecking(false);
        return;
      }
      try {
        const [me, ws, prefs] = await Promise.all([
          apiFetch<User>("/auth/me"),
          apiFetch<Workspace[]>("/workspaces"),
          apiFetch<UserPreferences>("/settings"),
        ]);
        if (!active) return;
        setAuth(token, me);
        setWorkspaces(ws);
        setPreferences(prefs);
      } catch {
        if (active) logout();
      } finally {
        if (active) setChecking(false);
      }
    };
    bootstrap();
    return () => {
      active = false;
    };
  }, [token, user, setAuth, setWorkspaces, setPreferences, logout]);

  if (!token) {
    return <Navigate to="/login" replace />;
  }
  if (checking) {
    return (
      <div className="flex h-screen items-center justify-center bg-bg-primary text-xs text-text-secondary">
        Loading ROUTEX workspace...
      </div>
    );
  }
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/shared/:token" element={<SharedConversationPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <ChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/c/:id"
            element={
              <ProtectedRoute>
                <ChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/models"
            element={
              <ProtectedRoute>
                <ExploreModelsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/library"
            element={
              <ProtectedRoute>
                <LibraryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/router"
            element={
              <ProtectedRoute>
                <IntelligentRouterPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/analytics"
            element={
              <ProtectedRoute>
                <AnalyticsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/benchmarks"
            element={
              <ProtectedRoute>
                <BenchmarksPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/history"
            element={
              <ProtectedRoute>
                <HistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/rules"
            element={
              <ProtectedRoute>
                <RulesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <SettingsPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;

