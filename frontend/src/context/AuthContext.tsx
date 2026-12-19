import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, getToken, setToken } from "../lib/api";
import { BUYER_ROLES, SELLER_ROLES, type AuthResponse, type RegisterPayload, type RoleName, type User } from "../types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User>;
  setSession: (res: AuthResponse) => User;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function homeForRole(role: RoleName | string): string {
  if ((SELLER_ROLES as string[]).includes(role)) return "/farmer";
  if ((BUYER_ROLES as string[]).includes(role)) return "/buyer";
  if (role === "admin") return "/admin";
  if (role === "storage_provider") return "/storage/provider";
  if (role === "transport_provider") return "/transport/provider";
  return "/marketplace";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      if (!getToken()) {
        setLoading(false);
        return;
      }
      try {
        const me = await api<User>("/auth/me");
        if (!cancelled) setUser(me);
      } catch {
        setToken(null);
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<AuthResponse>("/auth/login", { method: "POST", body: { email, password } });
    setToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const res = await api<AuthResponse>("/auth/register", { method: "POST", body: payload });
    setToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const setSession = useCallback((res: AuthResponse) => {
    setToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    const me = await api<User>("/auth/me");
    setUser(me);
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, setSession, logout, refresh }),
    [user, loading, login, register, setSession, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
