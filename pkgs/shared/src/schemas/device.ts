import * as v from 'valibot';

export const subscribeSchema = v.object({
  name: v.pipe(v.string('name must be a string'), v.trim(), v.minLength(1), v.maxLength(80)),
  endpoint: v.string('endpoint must be a string'),
  subscription: v.any(),
  topics: v.string(),
  // E2EE 身份公钥（EC P-256 JWK JSON 字符串），用于端到端加密推送
  e2eePublicKey: v.optional(v.pipe(v.string(), v.maxLength(1024))),
});

export const listDevicesQuerySchema = v.object({
  topic: v.optional(v.string()),
});

export const renameDeviceSchema = v.object({
  name: v.pipe(v.string('name must be a string'), v.trim(), v.minLength(1), v.maxLength(80)),
});

export const deleteSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
});
