import axios, { type InternalAxiosRequestConfig } from 'axios';

// Access token is kept strictly in memory (never localStorage) to mitigate XSS exfiltration.
let accessTokenMemory: string | null = null;
let csrfTokenMemory: string | null = null;

export function setAuthTokens(accessToken: string | null, csrfToken?: string | null) {
  accessTokenMemory = accessToken;
  if (csrfToken !== undefined) {
    csrfTokenMemory = csrfToken;
  }
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function readCsrfCookie(): string | null {
  if (csrfTokenMemory) return csrfTokenMemory;
  const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api/v1',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessTokenMemory) {
    config.headers.Authorization = `Bearer ${accessTokenMemory}`;
  }
  const csrf = readCsrfCookie();
  if (csrf && config.url?.includes('/auth/')) {
    config.headers['X-CSRF-Token'] = csrf;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
    if (
      error.response?.status === 401 &&
      !original._retry &&
      !original.url?.includes('/auth/login') &&
      !original.url?.includes('/auth/refresh')
    ) {
      original._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = api
            .post<{ accessToken: string; csrfToken: string }>('/auth/refresh')
            .then((res) => {
              setAuthTokens(res.data.accessToken, res.data.csrfToken);
              return res.data.accessToken;
            })
            .catch(() => {
              setAuthTokens(null, null);
              return null;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }
        const newToken = await refreshPromise;
        if (newToken) {
          original.headers.Authorization = `Bearer ${newToken}`;
          return api(original);
        }
      } catch {
        setAuthTokens(null, null);
      }
    }
    return Promise.reject(error);
  }
);

export function getErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string } | undefined;
    return data?.message || err.message || fallback;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}
