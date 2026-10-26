import * as v from 'valibot';

// 单个接收设备的加密信封（发送端用接收设备公钥加密后的产物）
export const encryptedRecipientSchema = v.object({
  device_id: v.pipe(v.string('device_id must be a string'), v.uuid()),
  iv: v.pipe(v.string('iv must be a string'), v.maxLength(64)),
  ct: v.pipe(v.string('ct must be a string'), v.maxLength(16384)),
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
  // 临时 ECDH 公钥（JWK JSON 字符串），所有 recipients 共用
  epk: v.optional(v.pipe(v.string(), v.maxLength(2048))),
  // 每设备一份密文信封
  recipients: v.optional(v.pipe(v.array(encryptedRecipientSchema), v.maxLength(100))),
});

export const sendQuerySchema = v.object({
  topic: v.optional(v.string()),
});
