import type { AppType } from '@webpush-worker/api';
import { hc } from 'hono/client';

type TokenRefreshHandler = {
  getRefreshToken(): string;
  getSessionToken(): string;
  refreshAccessToken(): Promise<boolean>;
};

let tokenRefreshHandler: TokenRefreshHandler | null = null;

export function setTokenRefreshHandler(handler: TokenRefreshHandler | null) {
  tokenRefreshHandler = handler;
}

export const client = hc<AppType>(
  typeof window !== 'undefined' ? window.location.origin : 'http://localhost',
  {
    fetch: async (url: RequestInfo | URL, options?: RequestInit) => {
      let res = await fetch(url, options);

      if (res.status === 401 && tokenRefreshHandler?.getRefreshToken()) {
        if (url.toString().includes('/auth/refresh')) {
          return res;
        }

        const refreshed = await tokenRefreshHandler.refreshAccessToken();
        if (refreshed) {
          const retryOptions: RequestInit = { ...options };
          const headers = new Headers(options?.headers);
          headers.set('Authorization', `Bearer ${tokenRefreshHandler.getSessionToken()}`);
          retryOptions.headers = headers;
          res = await fetch(url, retryOptions);
        }
      }

      return res;
    },
  },
);

// unwrap 直接返回带类型的 json，不抛出异常。若 HTTP 状态出错则自动转为错误 JSON。
export async function unwrap<R extends { ok: boolean; status: number; json(): Promise<any> }>(
  responsePromise: Promise<R>,
): Promise<Awaited<ReturnType<R['json']>>> {
  const res = await responsePromise;
  if (!res.ok) {
    try {
      return await res.json();
    } catch {
      return {
        code: 'internal_server_error',
        msg: `HTTP Error ${res.status}`,
      } as any;
    }
  }
  return res.json();
}
