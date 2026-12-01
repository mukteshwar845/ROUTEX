import { create } from "zustand";
import type { ModelPreference, User, UserPreferences, Workspace } from "@/types";

interface AppState {
  token: string | null;
  user: User | null;
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  preferences: UserPreferences;
  sidebarOpen: boolean;
  modelPreference: ModelPreference;
  theme: "dark" | "light";

  setAuth: (token: string | null, user: User | null) => void;
  setWorkspaces: (workspaces: Workspace[]) => void;
  setActiveWorkspaceId: (id: string) => void;
  setPreferences: (prefs: UserPreferences) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setModelPreference: (pref: ModelPreference) => void;
  setTheme: (theme: "dark" | "light") => void;
  logout: () => void;
}

const storedToken = typeof window !== "undefined" ? localStorage.getItem("routex_token") : null;
const storedTheme =
  typeof window !== "undefined"
    ? ((localStorage.getItem("routex_theme") as "dark" | "light" | null) ?? "dark")
    : "dark";

export const useAppStore = create<AppState>((set) => ({
  token: storedToken,
  user: null,
  workspaces: [],
  activeWorkspaceId:
    typeof window !== "undefined" ? localStorage.getItem("routex_workspace_id") : null,
  preferences: {
    theme: storedTheme,
    default_model_preference: "auto",
    default_workspace_id: null,
    show_routing_metadata: true,
    stream_responses: true,
    privacy_opt_out_logs: false,
    custom_instructions: null,
  },
  sidebarOpen: true,
  modelPreference: "auto",
  theme: storedTheme,

  setAuth: (token, user) => {
    if (typeof window !== "undefined") {
      if (token) localStorage.setItem("routex_token", token);
      else localStorage.removeItem("routex_token");
    }
    set({ token, user });
  },
  setWorkspaces: (workspaces) =>
    set((state) => {
      const valid = workspaces.some((w) => w.id === state.activeWorkspaceId);
      const nextId = valid ? state.activeWorkspaceId : workspaces[0]?.id ?? null;
      if (typeof window !== "undefined" && nextId) {
        localStorage.setItem("routex_workspace_id", nextId);
      }
      return { workspaces, activeWorkspaceId: nextId };
    }),
  setActiveWorkspaceId: (id) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("routex_workspace_id", id);
    }
    set({ activeWorkspaceId: id });
  },
  setPreferences: (prefs) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("routex_theme", prefs.theme);
      document.documentElement.classList.toggle("dark", prefs.theme === "dark");
      document.documentElement.classList.toggle("light", prefs.theme === "light");
    }
    set({
      preferences: prefs,
      theme: prefs.theme,
      modelPreference: prefs.default_model_preference || "auto",
    });
  },
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  setModelPreference: (modelPreference) => set({ modelPreference }),
  setTheme: (theme) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("routex_theme", theme);
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.documentElement.classList.toggle("light", theme === "light");
    }
    set({ theme });
  },
  logout: () => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("routex_token");
    }
    set({ token: null, user: null, workspaces: [], activeWorkspaceId: null });
  },
}));

