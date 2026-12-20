import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

export interface GoogleAccountTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
  email: string;
  name: string;
  picture: string;
}

function storageKey(userId: string): string {
  return `scout_google_oauth_v1_${userId}`;
}

const PKCE_VERIFIER_KEY = 'scout_google_pkce_verifier';
const PKCE_STATE_KEY = 'scout_google_pkce_state';

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifierBytes = new Uint8Array(32);
  const stateBytes = new Uint8Array(16);
  window.crypto.getRandomValues(verifierBytes);
  window.crypto.getRandomValues(stateBytes);
  const verifier = base64UrlEncode(verifierBytes);
  const state = base64UrlEncode(stateBytes);
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge, state };
}

function loadTokens(userId: string): GoogleAccountTokens | null {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleAccountTokens;
    if (!parsed?.access_token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function useGoogleOAuth(userId: string) {
  const [tokens, setTokens] = useState<GoogleAccountTokens | null>(() => loadTokens(userId));
  const [configured, setConfigured] = useState<boolean>(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTokens(loadTokens(userId));
  }, [userId]);

  // Check whether server has GOOGLE_OAUTH_CLIENT_ID / SECRET configured
  useEffect(() => {
    api
      .getGoogleOAuthStatus()
      .then((res) => setConfigured(Boolean(res.configured)))
      .catch(() => setConfigured(false));
  }, []);

  const persistTokens = useCallback(
    (next: GoogleAccountTokens | null) => {
      setTokens(next);
      try {
        if (next) {
          window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
        } else {
          window.localStorage.removeItem(storageKey(userId));
        }
      } catch {
        // ignore quota errors
      }
    },
    [userId]
  );

  // Automatically complete OAuth callback when redirected back to /oauth/google/callback
  useEffect(() => {
    if (window.location.pathname !== '/oauth/google/callback') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const returnedState = params.get('state');
    const oauthErr = params.get('error');

    // Clean URL immediately so refreshing doesn't re-submit the one-time code
    window.history.replaceState({}, document.title, '/');

    if (oauthErr) {
      setError('Inicio de sesión con Google cancelado.');
      return;
    }
    if (!code) return;

    const savedState = window.sessionStorage.getItem(PKCE_STATE_KEY);
    const verifier = window.sessionStorage.getItem(PKCE_VERIFIER_KEY);
    window.sessionStorage.removeItem(PKCE_STATE_KEY);
    window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);

    if (!verifier || (savedState && returnedState !== savedState)) {
      setError('No se pudo verificar la sesión de Google. Inténtalo de nuevo.');
      return;
    }

    const redirectUri = `${window.location.origin}/oauth/google/callback`;
    setBusy(true);
    setError(null);
    api
      .exchangeGoogleOAuthCode({ code, redirect_uri: redirectUri, code_verifier: verifier })
      .then((res) => {
        persistTokens({
          access_token: res.access_token,
          refresh_token: res.refresh_token || '',
          expires_at: Date.now() + (res.expires_in - 60) * 1000,
          email: res.email || '',
          name: res.name || '',
          picture: res.picture || '',
        });
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Error al conectar con Google.');
      })
      .finally(() => setBusy(false));
  }, [persistTokens]);

  const connect = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const { verifier, challenge, state } = await createPkcePair();
      const redirectUri = `${window.location.origin}/oauth/google/callback`;
      const res = await api.getGoogleOAuthUrl({
        redirect_uri: redirectUri,
        state,
        code_challenge: challenge,
      });
      window.sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
      window.sessionStorage.setItem(PKCE_STATE_KEY, state);
      window.location.assign(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
      setBusy(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setError(null);
    persistTokens(null);
  }, [persistTokens]);

  /** Returns a fresh valid Google access token, silently refreshing via refresh_token if expired. */
  const getValidAccessToken = useCallback(async (): Promise<string> => {
    if (!tokens?.access_token) return '';
    if (Date.now() < tokens.expires_at) return tokens.access_token;
    if (!tokens.refresh_token) return '';
    try {
      const refreshed = await api.refreshGoogleOAuthToken(tokens.refresh_token);
      if (refreshed.access_token) {
        persistTokens({
          ...tokens,
          access_token: refreshed.access_token,
          expires_at: Date.now() + (refreshed.expires_in - 60) * 1000,
        });
        return refreshed.access_token;
      }
    } catch {
      persistTokens(null);
      setError('Tu sesión de Google caducó. Vuelve a conectarla en Configuración.');
    }
    return '';
  }, [tokens, persistTokens]);

  return {
    googleAccount: tokens,
    googleConfigured: configured,
    googleBusy: busy,
    googleError: error,
    connectGoogle: connect,
    disconnectGoogle: disconnect,
    getValidGoogleAccessToken: getValidAccessToken,
  };
}
