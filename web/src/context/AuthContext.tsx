import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthSessionResponse, PublicSettings, PublicUser } from '../../../shared/types';
import { apiFetch, getStoredToken, setStoredToken } from '../lib/api';

interface AuthContextValue {
  user: PublicUser | null;
  orgName: string;
  loading: boolean;
  login(username: string, password: string): Promise<void>;
  logout(): Promise<void>;
  refreshOrgName(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [orgName, setOrgName] = useState('乡镇党政办公室协同工作台');
  const [loading, setLoading] = useState(true);

  const refreshOrgName = async () => {
    try {
      const data = await apiFetch<PublicSettings>('/settings/public');
      if (data.orgName) setOrgName(data.orgName);
    } catch {
      // keep default orgName
    }
  };

  useEffect(() => {
    let active = true;
    const init = async () => {
      await refreshOrgName();
      const token = getStoredToken();
      if (!token) {
        if (active) setLoading(false);
        return;
      }
      try {
        const res = await apiFetch<{ user: PublicUser }>('/auth/me');
        if (active) setUser(res.user);
      } catch {
        setStoredToken(null);
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const login = async (username: string, password: string) => {
    const res = await apiFetch<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setStoredToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, orgName, loading, login, logout, refreshOrgName }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
