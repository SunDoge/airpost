import { client, unwrap } from './client';

export function sendPush(
  authToken: string,
  topic: string,
  input: {
    title?: string;
    body: string;
    url?: string;
    priority: number;
    tags?: string;
  },
) {
  return unwrap(
    client.api.push[':topic'].$post(
      {
        param: { topic },
        json: input,
      },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      },
    ),
  );
}
