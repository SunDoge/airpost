import type { EncryptedEnvelope, MessageBody } from '@airpost/sdk';
import { client, unwrap } from './client';

export function sendPush(
  authToken: string,
  topic: string,
  input: {
    summary?: string;
    title?: string;
    body: MessageBody;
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
  input: EncryptedEnvelope & {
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
