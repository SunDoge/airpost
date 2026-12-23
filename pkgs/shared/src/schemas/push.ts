import * as v from 'valibot';

// 单个接收设备的加密信封（发送端用接收设备公钥加密后的产物）
export const encryptedRecipientSchema = v.strictObject({
  device_id: v.pipe(v.string('device_id must be a string'), v.uuid()),
  enc: v.pipe(v.string(), v.regex(/^B[A-P][A-Za-z0-9_-]{85}$/)),
  ct: v.pipe(v.string('ct must be a string'), v.regex(/^[A-Za-z0-9_-]{22,16384}$/)),
});

export const sendSchema = v.object({
  title: v.optional(v.string()),
  body: v.optional(v.string()),
  url: v.optional(v.string()),
  priority: v.optional(v.union([v.number(), v.string()])),
  tags: v.optional(v.string()),
  timestamp: v.optional(v.string()),
  sign: v.optional(v.string()),
  // ===== E2EE 端到端加密推送 =====
  // 为 true 时服务端只透传密文：标题/正文/链接必须由客户端加密后放入 recipients
  encrypted: v.optional(v.boolean()),
  v: v.optional(v.literal(2)),
  // 每设备一份密文信封
  recipients: v.optional(v.pipe(v.array(encryptedRecipientSchema), v.maxLength(100))),
});

export const sendQuerySchema = v.object({
  topic: v.optional(v.string()),
});
