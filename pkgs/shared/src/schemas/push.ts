import * as v from 'valibot';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

// The HTTP JSON decoder already guarantees JSON-compatible values. Preserve arbitrary
// object keys (including keys named "type") without treating them as message markup.
const jsonValue = v.custom<JsonValue>((value) => value !== undefined);
const text = v.pipe(v.string(), v.nonEmpty());
export const messageBodySchema = v.union([
  text,
  v.variant('type', [
    v.strictObject({ type: v.literal('text'), content: text }),
    v.strictObject({ type: v.literal('markdown'), content: text }),
    v.strictObject({ type: v.literal('json'), content: jsonValue }),
    v.strictObject({
      type: v.literal('code'),
      content: text,
      language: v.optional(v.pipe(v.string(), v.maxLength(40))),
    }),
  ]),
]);
export type MessageBody = v.InferOutput<typeof messageBodySchema>;

// 单个接收设备的加密信封（发送端用接收设备公钥加密后的产物）
export const encryptedRecipientSchema = v.strictObject({
  device_id: v.pipe(v.string('device_id must be a string'), v.uuid()),
  enc: v.pipe(v.string(), v.regex(/^B[A-P][A-Za-z0-9_-]{85}$/)),
  ct: v.pipe(v.string('ct must be a string'), v.regex(/^[A-Za-z0-9_-]{22,16384}$/)),
});

export const sendSchema = v.object({
  summary: v.optional(v.string()),
  title: v.optional(v.string()),
  body: v.optional(messageBodySchema),
  url: v.optional(v.string()),
  priority: v.optional(v.union([v.number(), v.string()])),
  tags: v.optional(
    v.union([v.string(), v.array(v.pipe(v.string(), v.nonEmpty(), v.regex(/^[^,]+$/)))]),
  ),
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
