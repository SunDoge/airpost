<script lang="ts">
  import { ChevronRight, Copy, ExternalLink } from '@lucide/svelte';
  import * as Dialog from './ui/dialog';
  import { Button } from './ui/button';
  import type { PushNotification } from '../db';

  let { msg, close }: { msg: PushNotification; close: () => void } = $props();
  let feedback = $state('');
  const date = (seconds: number) => new Date(seconds * 1000).toLocaleString('zh-CN', { hour12: false });
  const priority = ['最低', '低', '普通', '高', '紧急'];

  function pretty(source: string) {
    try {
      return JSON.stringify(JSON.parse(source), null, 2);
    } catch {
      return null;
    }
  }

  function markdown(node: HTMLElement, source: string) {
    let active = true;
    node.textContent = source;
    import('../markdown').then(({ renderMarkdown }) => {
      if (!active) return;
      const fragment = renderMarkdown(source);
      if (fragment) node.replaceChildren(fragment);
    }).catch(() => { /* Keep the original text if the module is unavailable offline. */ });
    return { destroy() { active = false; } };
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      feedback = `${label}已复制`;
    } catch {
      feedback = '无法访问剪贴板，请手动复制。';
    }
  }
</script>

{#snippet jsonPanel(label: string, content: string)}
  <details class="group min-w-0 border-t">
    <summary class="flex cursor-pointer list-none items-center gap-2 py-3 font-medium">
      <ChevronRight class="size-4 group-open:rotate-90" />{label}
    </summary>
    <pre class="max-h-80 overflow-auto select-text">{pretty(content) ?? content}</pre>
    <Button variant="ghost" size="sm" class="my-1" onclick={() => copy(content, label)}>
      <Copy/>复制{label}
    </Button>
  </details>
{/snippet}

<Dialog.Root open={true} onOpenChange={(open) => { if (!open) close(); }}>
  <Dialog.Content class="max-h-[88dvh] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto bg-card p-5 [overflow-wrap:anywhere] sm:max-w-xl">
    <Dialog.Header class="pr-6 text-left">
      <Dialog.Title>{msg.title || '消息详情'}</Dialog.Title>
      <Dialog.Description>{date(msg.created_at)} · #{msg.topic}</Dialog.Description>
    </Dialog.Header>
    <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>{priority[msg.priority-1] ?? msg.priority}优先级</span>
      <span>{msg.encrypted ? '未解锁' : msg.e2ee ? '端到端加密' : '普通消息'}</span>
      {#if !msg.encrypted}<span>{msg.format === 'markdown' ? 'Markdown' : msg.format === 'json' ? 'JSON' : msg.format === 'code' ? msg.language || '代码' : '纯文本'}</span>{/if}
      {#if msg.expires_at}<span>{date(msg.expires_at)} 到期</span>{/if}
    </div>
    {#if msg.summary}<p class="rounded-md bg-muted px-3 py-2 text-sm">通知摘要 · {msg.summary}</p>{/if}
    <div class="min-w-0 border-t pt-4 text-[15px] leading-7">
      {#if !msg.encrypted && msg.format === 'markdown'}
        {#key msg.body}<div class="markdown" use:markdown={msg.body}></div>{/key}
      {:else if !msg.encrypted && msg.format === 'code'}
        <pre class="select-text overflow-x-auto whitespace-pre"><code>{msg.body}</code></pre>
      {:else if !msg.encrypted && msg.format === 'json'}
        {@const formatted = pretty(msg.body)}
        {#if formatted === null}<p class="mb-2 text-xs">JSON 格式无效，已显示原文。</p>{/if}
        <pre class="select-text">{formatted ?? msg.body}</pre>
      {:else}
        <div class="whitespace-pre-wrap">{msg.body}</div>
      {/if}
    </div>
    {#if msg.tags}<small>标签 · {msg.tags}</small>{/if}
    {#if msg.url && /^https?:\/\//i.test(msg.url)}
      <a class="text-primary underline" href={msg.url} target="_blank" rel="noopener noreferrer">
        {msg.url} <ExternalLink class="inline size-3"/>
      </a>
    {/if}
    <div class="flex flex-wrap items-center gap-2">
      {#if !msg.encrypted}
        <Button variant="outline" size="sm" onclick={() => copy(msg.body, '正文')}><Copy/>复制正文</Button>
      {/if}
      <small role="status">{feedback}</small>
    </div>
    <div>
      {@render jsonPanel('原始 JSON', msg.raw ?? JSON.stringify(msg))}
      {#if msg.decryptedJson}
        {@render jsonPanel('解密后的 JSON', msg.decryptedJson)}
      {/if}
    </div>
  </Dialog.Content>
</Dialog.Root>

<style>
  .markdown { overflow-x: auto; }
  .markdown :global(:is(h1,h2,h3,h4,h5,h6)) { font-weight: 650; line-height: 1.4; margin-block: 1em .35em; }
  .markdown :global(h1) { font-size: 1.35em; }
  .markdown :global(h2) { font-size: 1.18em; }
  .markdown :global(p) { color: inherit; }
  .markdown :global(:is(p,ul,ol,pre,blockquote,table,hr)) { margin-block: .65em; }
  .markdown :global(ul) { list-style: disc; padding-left: 1.4em; }
  .markdown :global(ol) { list-style: decimal; padding-left: 1.4em; }
  .markdown :global(a[href]) { color: var(--primary); text-decoration: underline; }
  .markdown :global(blockquote) { border-left: 3px solid var(--primary); padding-left: .9em; color: var(--muted-foreground); }
  .markdown :global(code) { background: var(--muted); padding: .12em .3em; border-radius: 4px; font-size: .9em; }
  .markdown :global(pre) { white-space: pre; overflow-x: auto; user-select: text; }
  .markdown :global(table) { border-collapse: collapse; font-size: .9em; }
  .markdown :global(:is(td,th)) { border: 1px solid var(--border); padding: .3em .6em; }
  .markdown :global(th) { background: var(--muted); }
  .markdown :global(> :first-child) { margin-top: 0; }
</style>
