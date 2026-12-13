import { createContext, useContext, useEffect, useState } from 'react';
import {
  authApi,
  clearAuthStorage,
  getStoredToken,
  getStoredUser,
  saveAuthStorage,
  setUnauthorizedHandler,
} from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));
  const [sessionMessage, setSessionMessage] = useState('');

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      setUser(null);
      setSessionMessage(msg);
    });

    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    authApi
      .me()
      .then((res) => {
        if (!cancelled && res?.user) {
          setUser(res.user);
          saveAuthStorage(token, res.user);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearAuthStorage();
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function login(email, password) {
    setSessionMessage('');
    const data = await authApi.login(email, password);
    saveAuthStorage(data.token, data.user);
    setUser(data.user);
    return data.user;
  }

  async function register(payload) {
    setSessionMessage('');
    const data = await authApi.register(payload);
    saveAuthStorage(data.token, data.user);
    setUser(data.user);
    return data.user;
  }

  async function logout() {
    await authApi.logout();
    clearAuthStorage();
    setUser(null);
    setSessionMessage('');
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionMessage,
        clearSessionMessage: () => setSessionMessage(''),
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
