import { client, unwrap } from './client';

function authHeaders(authToken: string) {
  return { Authorization: `Bearer ${authToken}` };
}

export function listTopics(authToken: string) {
  return unwrap(
    client.api.topics.$get(undefined, {
      headers: authHeaders(authToken),
    }),
  );
}

export function createTopic(authToken: string, name: string) {
  return unwrap(
    client.api.topics.$post(
      {
        json: { name },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}

export function deleteTopic(authToken: string, name: string) {
  return unwrap(
    client.api.topics[':name'].$delete(
      {
        param: { name },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}
