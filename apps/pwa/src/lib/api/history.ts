import { client, unwrap } from './client';

const history = client.api.history;
const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
export type HistoryQuery = {
  topic?: string;
  priority?: string;
  since?: string;
  until?: string;
  encrypted?: '0' | '1';
  cursor?: string;
};
export function listHistory(token: string, query: HistoryQuery = {}) {
  return unwrap(history.$get({ query }, auth(token)));
}
export function getRetention(token: string) {
  return unwrap(history.retention.$get({}, auth(token)));
}
export type RetentionDays = 7 | 30 | 90 | 180 | 365 | null;
export function setRetention(token: string, plain: RetentionDays, encrypted: RetentionDays) {
  return unwrap(
    history.retention.$put(
      { json: { plain_history_days: plain, encrypted_history_days: encrypted } },
      auth(token),
    ),
  );
}
