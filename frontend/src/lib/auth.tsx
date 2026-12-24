import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api, post, setUnauthorizedHandler, tokenStore } from "./api";

export interface User { id: number; email: string; name: string; is_admin: boolean; created_at: string }
interface AuthResponse { token: string; user: User }

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => void;
  setSession: (r: AuthResponse) => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const logout = useCallback(() => { tokenStore.set(null); setUser(null); }, []);
  const setSession = useCallback((r: AuthResponse) => { tokenStore.set(r.token); setUser(r.user); }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) { setReady(true); return; }
    api<User>("/auth/me").then(setUser).catch(logout).finally(() => setReady(true));
  }, [logout]);

  const value = useMemo<AuthCtx>(() => ({
    user, ready, logout, setSession,
    login: async (email, password) => {
      const r = await post<AuthResponse>("/auth/login", { email, password });
      setSession(r);
      return r.user;
    },
    register: async (name, email, password) => {
      const r = await post<AuthResponse>("/auth/register", { name, email, password });
      setSession(r);
      return r.user;
    },
  }), [user, ready, logout, setSession]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return null;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}
