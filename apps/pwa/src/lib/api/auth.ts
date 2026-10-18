import { client, unwrap } from './client';

export function getSetupStatus() {
  return unwrap(client.api.auth['setup-status'].$get());
}

export function login(username: string, password: string, turnstileToken?: string) {
  return unwrap(
    client.api.auth.login.$post({
      json: { username, password, turnstileToken },
    }),
  );
}

export function register(
  username: string,
  password: string,
  code?: string,
  turnstileToken?: string,
) {
  return unwrap(
    client.api.auth.register.$post({
      json: { username, password, code: code || undefined, turnstileToken },
    }),
  );
}

export function refresh(refreshToken: string) {
  return unwrap(
    client.api.auth.refresh.$post({
      json: { refreshToken },
    }),
  );
}
