import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { login as apiLogin, setOnUnauthorized } from '../api/auth';

type User = { id: string; username: string; role: string };

type AuthContextType = {
  token: string | null;
  user: User | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  setToken: (t: string | null, u: User | null) => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setTokenState] = useState<string | null>(() => localStorage.getItem('heimdall_token'));
  const [user, setUser] = useState<User | null>(() => {
    const u = localStorage.getItem('heimdall_user');
    return u ? JSON.parse(u) : null;
  });

  const setToken = useCallback((t: string | null, u: User | null) => {
    setTokenState(t);
    setUser(u);
    if (t) localStorage.setItem('heimdall_token', t);
    else localStorage.removeItem('heimdall_token');
    if (u) localStorage.setItem('heimdall_user', JSON.stringify(u));
    else localStorage.removeItem('heimdall_user');
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await apiLogin(username, password);
    const payload = JSON.parse(atob(res.access_token.split('.')[1]));
    setToken(res.access_token, {
      id: payload.sub,
      username: payload.username || username,
      role: payload.role || 'vendor',
    });
  }, [setToken]);

  const logout = useCallback(() => {
    setToken(null, null);
  }, [setToken]);

  // When API returns 401 (expired/invalid token), clear session so user is sent to login
  useEffect(() => {
    setOnUnauthorized(logout);
    return () => setOnUnauthorized(null);
  }, [logout]);

  return (
    <AuthContext.Provider value={{ token, user, login, logout, setToken }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
