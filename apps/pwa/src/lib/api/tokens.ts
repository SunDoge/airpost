import { client, unwrap } from './client';

function authHeaders(authToken: string) {
  return { Authorization: `Bearer ${authToken}` };
}

export function listTokens(authToken: string) {
  return unwrap(
    client.api.auth.tokens.$get(undefined, {
      headers: authHeaders(authToken),
    }),
  );
}

export function createToken(authToken: string, name: string, topic: string | null) {
  return unwrap(
    client.api.auth.token.$post(
      {
        json: { name, topic },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}

export function revokeToken(authToken: string, id: string) {
  return unwrap(
    client.api.auth.tokens[':id'].$delete(
      {
        param: { id },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}
