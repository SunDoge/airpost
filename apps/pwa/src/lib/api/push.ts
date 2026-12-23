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

export function sendEncryptedPush(
  authToken: string,
  topic: string,
  input: {
    epk: string;
    recipients: Array<{ device_id: string; iv: string; ct: string }>;
    priority: number;
    tags?: string;
  },
) {
  return unwrap(
    client.api.push[':topic'].$post(
      {
        param: { topic },
        json: { encrypted: true, ...input },
      },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      },
    ),
  );
}

export function listRecipientKeys(token: string, topic: string) {
  return unwrap(
    client.api.push[':topic'].keys.$get(
      { param: { topic } },
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    ),
  );
}
