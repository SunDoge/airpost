import { client, unwrap } from './client';

export function getVapidPublicKey() {
  return unwrap(client.api.vapid.$get());
}
