<script lang="ts">
import {
  Badge,
  Block,
  BlockTitle,
  Button,
  List,
  ListButton,
  ListInput,
  ListItem,
  Preloader,
  Range,
  Toggle,
} from 'konsta/svelte';
import { getPriorityBadge } from '../utils';
import type { WebPushState } from '../webpush-state.svelte';

interface Props {
  appState: WebPushState;
}

let { appState }: Props = $props();

// Copy helper
let isCopied = $state(false);
function copyText(text: string) {
  navigator.clipboard.writeText(text);
  isCopied = true;
  setTimeout(() => {
    isCopied = false;
  }, 2000);
}

// Reactive Derived Values for real-time curl preview
let curlCommand = $derived.by(() => {
  const baseUrl = window.location.origin;
  const tokenPart = appState.apiToken ? ` -H "Authorization: Bearer ${appState.apiToken}"` : '';
  const topic = appState.sendTopic || 'default';

  const payload = {
    title: appState.sendTitle || undefined,
    body: appState.sendBody || 'Hello from terminal!',
    url: appState.sendUrl || undefined,
    priority: appState.sendPriority !== 3 ? appState.sendPriority : undefined,
    tags: appState.sendTags || undefined,
  };

  const jsonStr = JSON.stringify(payload, null, 2);

  return `curl -X POST -H "Content-Type: application/json"${tokenPart} \\
  -d '${jsonStr.replace(/'/g, "'\\''")}' \\
  ${baseUrl}/api/push/${topic}`;
});
</script>

<BlockTitle>发送推送测试消息</BlockTitle>
<List strong inset>
  <ListInput
    label="目标主题 (Topic)"
    type="select"
    dropdown
    bind:value={appState.sendTopic}
    disabled={appState.userTopics.length === 0}
  >
    {#if appState.userTopics.length === 0}
      <option value="default">default</option>
    {:else}
      {#each appState.userTopics as topic}
        <option value={topic.name}>{topic.name}</option>
      {/each}
    {/if}
  </ListInput>
  <ListInput
    label="推送标题 (Title)"
    type="text"
    placeholder="通知框的大标题 (可选)"
    bind:value={appState.sendTitle}
  />
  <ListInput
    label="推送正文 (Message) *"
    type="textarea"
    placeholder="请输入想要发送的推送正文..."
    bind:value={appState.sendBody}
    inputClass="h-24"
  />
  <ListInput
    label="点击跳转链接 (Click URL)"
    type="url"
    placeholder="https://example.com (可选)"
    bind:value={appState.sendUrl}
  />
  <ListInput
    label="标签/Emoji (Tags)"
    type="text"
    placeholder="warning, server_up (逗号分隔)"
    bind:value={appState.sendTags}
  />

  <!-- Priority slider -->
  <ListItem title="优先级 (Priority)">
    {#snippet after()}
      <div class="flex items-center gap-2">
        <Badge class={getPriorityBadge(appState.sendPriority).class}>
          {getPriorityBadge(appState.sendPriority).label}
        </Badge>
        <Range
          bind:value={appState.sendPriority}
          min={1}
          max={5}
          step={1}
          class="w-24"
        />
      </div>
    {/snippet}
  </ListItem>

  <!-- E2EE toggle -->
  <ListItem title="端到端加密 (E2EE)">
    {#snippet after()}
      <Toggle
        checked={appState.sendEncrypted}
        onchange={(e) => {
          const input = e.currentTarget as unknown as HTMLInputElement;
          appState.sendEncrypted = input.checked;
        }}
      />
    {/snippet}
    {#snippet footer()}
      <div class="text-[10px] text-slate-500 mt-1">
        {#if appState.sendEncrypted}
          🔐 标题、正文和链接将在本机加密，服务器只存密文。仅订阅该主题且已生成加密密钥的设备能收到。
        {:else}
          服务器可见推送内容。开启后内容将在本机加密（ECDH + AES-256-GCM），仅持有密钥的设备可解密。
        {/if}
      </div>
    {/snippet}
  </ListItem>
</List>

<Block>
  <Button large rounded onclick={() => appState.triggerPush()} disabled={appState.isSending || !appState.sendBody} aria-busy={appState.isSending}>
    {#if appState.isSending}<Preloader class="mr-2" />{/if}
    立即发送
  </Button>
</Block>

<!-- Status Result -->
{#if appState.sendStatus.message}
  <List strong inset>
    <ListItem
      title={appState.sendStatus.success ? '推送已提交' : '推送失败'}
      text={appState.sendStatus.message}
    >
      {#snippet after()}
        <Badge>{appState.sendStatus.success ? '成功' : '失败'}</Badge>
      {/snippet}
    </ListItem>
  </List>
{/if}

<!-- ================= CURL INTEGRATION PREVIEW ================= -->
{#if appState.sendEncrypted}
  <Block class="text-xs text-slate-500">
    🔐 E2EE 模式下推送内容由本机加密，无法用 curl 直接发送。外部集成请使用
    <code class="font-mono">@webpush-worker/sdk</code> 的
    <code class="font-mono">sendEncrypted()</code>。
  </Block>
{/if}
<BlockTitle>CURL 命令行集成</BlockTitle>
<List strong inset>
  <ListItem title="命令预览" text="适用于终端、定时任务和 CI/CD。注意：curl 命令为明文推送。">
    {#snippet footer()}
      <pre class="mt-3 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-3 font-mono text-xs text-emerald-400 select-all">{curlCommand}</pre>
    {/snippet}
  </ListItem>
  <ListButton onclick={() => copyText(curlCommand)}>
    {isCopied ? '已复制' : '复制命令'}
  </ListButton>
</List>
