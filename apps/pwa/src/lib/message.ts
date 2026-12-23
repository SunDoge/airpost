import type { MessageBody } from '@airpost/sdk';

export type BodyType = Exclude<MessageBody, string>['type'];

export function composeBody(type: BodyType, source: string, language: string): MessageBody {
  switch (type) {
    case 'text':
      return source;
    case 'json':
      return { type, content: JSON.parse(source) };
    case 'code':
      return { type, content: source, language: language.trim() || undefined };
    case 'markdown':
      return { type, content: source };
  }
}

// Only explicitly typed content is eligible for rich rendering. Treat unknown
// types as data even when received from an independently implemented HPKE sender.
export function displayBody(input: unknown, summary?: unknown) {
  const fields = { summary: typeof summary === 'string' ? summary : undefined };
  if (typeof input === 'string') return { ...fields, format: 'text' as const, body: input };
  if (input && typeof input === 'object' && 'type' in input && 'content' in input) {
    const { type, content } = input;
    if (type === 'json')
      return { ...fields, format: 'json' as const, body: JSON.stringify(content) };
    if (typeof content === 'string') {
      if (type === 'markdown' || type === 'text') return { ...fields, format: type, body: content };
      if (type === 'code')
        return {
          ...fields,
          format: type,
          body: content,
          language:
            'language' in input && typeof input.language === 'string' ? input.language : undefined,
        };
    }
  }
  return { ...fields, format: 'json' as const, body: JSON.stringify(input ?? null) };
}

export function notificationText(message: { body: string; summary?: string; format?: string }) {
  if (message.summary?.trim()) return message.summary;
  if (message.format === 'json') return '收到 JSON 数据，点击查看详情';
  if (message.format === 'code') return '收到代码片段，点击查看详情';
  if (message.format !== 'markdown') return message.body;
  return (
    message.body
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}(?:#{1,6}|>|[-+*])\s+/gm, '')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160) || '收到 Markdown 消息'
  );
}
