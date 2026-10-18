import { client, unwrap } from './client';

function authHeaders(authToken: string) {
  return { Authorization: `Bearer ${authToken}` };
}

export function listInvitations(authToken: string) {
  return unwrap(
    client.api.auth.invitations.$get(undefined, {
      headers: authHeaders(authToken),
    }),
  );
}

export function createInvitation(authToken: string) {
  return unwrap(
    client.api.auth.invitations.$post(undefined, {
      headers: authHeaders(authToken),
    }),
  );
}

export function revokeInvitation(authToken: string, code: string) {
  return unwrap(
    client.api.auth.invitations[':code'].$delete(
      {
        param: { code },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}
