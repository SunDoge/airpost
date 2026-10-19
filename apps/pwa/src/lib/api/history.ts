import { client, unwrap } from './client';

export function listHistory(authToken: string) {
  return unwrap(
    client.api.history.$get(undefined, {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    }),
  );
}
