import { client, unwrap } from './client';

function authHeaders(authToken: string) {
  return { Authorization: `Bearer ${authToken}` };
}

export function listDevices(authToken: string) {
  return unwrap(
    client.api.devices.$get(undefined, {
      headers: authHeaders(authToken),
    }),
  );
}

export function subscribeDevice(
  authToken: string,
  input: {
    name: string;
    endpoint: string;
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
    topics: string;
  },
) {
  return unwrap(
    client.api.devices.subscribe.$post(
      {
        json: input,
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}

export function deleteDevice(authToken: string, id: string) {
  return unwrap(
    client.api.devices[':id'].$delete(
      {
        param: { id },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}

export function renameDevice(authToken: string, id: string, name: string) {
  return unwrap(
    client.api.devices[':id'].$patch(
      {
        param: { id },
        json: { name },
      },
      {
        headers: authHeaders(authToken),
      },
    ),
  );
}
