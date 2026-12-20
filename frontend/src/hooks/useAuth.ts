import { useCallback, useEffect, useState } from 'react';

export interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
}

interface StoredAccount extends AuthUser {
  salt: string;
  passwordHash: string;
}

const USERS_KEY = 'scout-accounts-v1';
const SESSION_KEY = 'scout-active-session-v1';

function bufferToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bufferToHex(arr.buffer);
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return bufferToHex(digest);
}

function loadAccounts(): StoredAccount[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: StoredAccount[]) {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore quota errors
  }
}

function loadActiveUser(): AuthUser | null {
  try {
    const activeId = localStorage.getItem(SESSION_KEY);
    if (!activeId) return null;
    const account = loadAccounts().find((a) => a.id === activeId);
    if (!account) return null;
    return { id: account.id, email: account.email, createdAt: account.createdAt };
  } catch {
    return null;
  }
}

/** Migrate existing single-user data to the first account created on this device. */
function migrateLegacyDataToUser(userId: string) {
  const migrations: [string, string][] = [
    ['scout-character-v3', `scout-u-${userId}-character`],
    ['scout-device-memory-v1', `scout-u-${userId}-memory`],
    ['scout-local-chat-history-v1', `scout-u-${userId}-history`],
  ];
  for (const [legacyKey, nextKey] of migrations) {
    try {
      const existing = localStorage.getItem(legacyKey);
      if (existing && !localStorage.getItem(nextKey)) {
        localStorage.setItem(nextKey, existing);
      }
    } catch {
      // ignore
    }
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 100% client-side authentication stored exclusively on each user's device.
 * Passwords are salted and hashed with SHA-256 via Web Crypto API.
 * Each account gets completely isolated character, memory, and chat storage keys.
 */
export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(loadActiveUser);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setError(null);
  }, [user]);

  const register = useCallback(async (emailInput: string, password: string): Promise<boolean> => {
    const email = emailInput.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setError('Introduce un correo electrónico válido.');
      return false;
    }
    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return false;
    }

    setSubmitting(true);
    setError(null);
    try {
      const accounts = loadAccounts();
      if (accounts.some((a) => a.email === email)) {
        setError('Ya existe una cuenta con ese correo en este dispositivo.');
        return false;
      }

      const id = `u_${Date.now().toString(36)}_${randomHex(4)}`;
      const salt = randomHex(16);
      const passwordHash = await hashPassword(password, salt);

      const newAccount: StoredAccount = {
        id,
        email,
        salt,
        passwordHash,
        createdAt: new Date().toISOString(),
      };

      // Preserve existing companion/chat/memory for the very first account on this phone
      if (accounts.length === 0) {
        migrateLegacyDataToUser(id);
      }

      saveAccounts([...accounts, newAccount]);
      localStorage.setItem(SESSION_KEY, id);
      setUser({ id: newAccount.id, email: newAccount.email, createdAt: newAccount.createdAt });
      return true;
    } catch {
      setError('No se pudo crear la cuenta en este dispositivo.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const login = useCallback(async (emailInput: string, password: string): Promise<boolean> => {
    const email = emailInput.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setError('Introduce un correo electrónico válido.');
      return false;
    }
    if (!password) {
      setError('Introduce tu contraseña.');
      return false;
    }

    setSubmitting(true);
    setError(null);
    try {
      const account = loadAccounts().find((a) => a.email === email);
      if (!account) {
        setError('No se encontró ninguna cuenta con ese correo en este dispositivo.');
        return false;
      }

      const computed = await hashPassword(password, account.salt);
      if (computed !== account.passwordHash) {
        setError('Contraseña incorrecta.');
        return false;
      }

      localStorage.setItem(SESSION_KEY, account.id);
      setUser({ id: account.id, email: account.email, createdAt: account.createdAt });
      return true;
    } catch {
      setError('No se pudo iniciar sesión.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const logout = useCallback(() => {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setUser(null);
    setError(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return {
    user,
    error,
    submitting,
    register,
    login,
    logout,
    clearError,
  };
}
