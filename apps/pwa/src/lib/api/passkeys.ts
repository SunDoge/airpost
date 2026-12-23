import {
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { prfInput } from '../account-keys';
import { client, unwrap } from './client';

const login = client.api.auth.passkey;
const keys = client.api.auth.passkeys;
const header = (token: string) => ({ Authorization: `Bearer ${token}` });
export const supported = window.isSecureContext && browserSupportsWebAuthn();

export function passkeyError(error: unknown) {
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError')
      return '操作已取消或超时，请重试。';
    if (error.name === 'InvalidStateError') return '此通行密钥已添加。';
    if (error.name === 'Error') return error.message;
  }
  return '无法使用通行密钥，请重试或使用密码。';
}

function data<T>(
  result: { code: 'ok'; data: T } | { code: string; msg?: string } | { success: false },
) {
  if ('code' in result && result.code === 'ok' && 'data' in result) return result.data;
  throw new Error(('msg' in result && result.msg) || '操作失败，请重试。');
}

export async function signIn(turnstileToken: string) {
  const { options, id } = data(await unwrap(login.options.$post({ json: { turnstileToken } })));
  const response = await startAuthentication({
    optionsJSON: {
      ...(options as PublicKeyCredentialRequestOptionsJSON),
      extensions: { prf: { eval: { first: prfInput() } } },
    } as PublicKeyCredentialRequestOptionsJSON,
  });
  const secret = (response.clientExtensionResults as AuthenticationExtensionsClientOutputs).prf
    ?.results?.first;
  const session = data(
    await unwrap(
      login.verify.$post({
        json: { requestId: id, response: { ...response, clientExtensionResults: {} } },
      }),
    ),
  );
  return { session, passkey: secret ? { id: response.id, secret } : undefined };
}

export async function list(token: string) {
  return data(await unwrap(keys.$get({}, { headers: header(token) })));
}

export async function add(token: () => string, password: string, name: string) {
  const { options, id } = data(
    await unwrap(keys.options.$post({ json: { password } }, { headers: header(token()) })),
  );
  const response = await startRegistration({
    optionsJSON: {
      ...(options as PublicKeyCredentialCreationOptionsJSON),
      extensions: { ...(options as PublicKeyCredentialCreationOptionsJSON).extensions, prf: {} },
    } as PublicKeyCredentialCreationOptionsJSON,
  });
  data(
    await unwrap(
      keys.verify.$post({ json: { requestId: id, name, response } }, { headers: header(token()) }),
    ),
  );
}

export async function remove(token: string, password: string, id: string) {
  data(await unwrap(keys.remove.$post({ json: { password, id } }, { headers: header(token) })));
}
