<script lang="ts">
  import { Input } from '$lib/components/ui/input';
  import { Button } from '$lib/components/ui/button';
  import { Switch } from '$lib/components/ui/switch';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Badge } from '$lib/components/ui/badge';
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
  const tokenPart = ' -H "Authorization: Bearer $AIRPOST_TOKEN"';
  let curlCommand = $derived.by(() => {
    const baseUrl = window.location.origin;
    const topic = appState.sendTopic || 'default';

    const payload = {
      summary: appState.sendSummary.trim() || undefined,
      title: appState.sendTitle || undefined,
      body: appState.draftBody || 'Hello from terminal!',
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

<form
  class="panel"
  onsubmit={(e) => {
    e.preventDefault();
    appState.triggerPush();
  }}
>
  <label>
    目标主题
    <select bind:value={appState.sendTopic} disabled={!appState.userTopics.length}>
      {#each appState.userTopics as topic}
        <option value={topic.name}>{topic.name}</option>
      {:else}
        <option value="default">default</option>
      {/each}
    </select>
  </label>
  <div class="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
    <label>标题<Input placeholder="可选" bind:value={appState.sendTitle} /></label>
    <label>正文格式
      <select class="h-9 py-1" bind:value={appState.sendFormat}>
        <option value="text">纯文本</option>
        <option value="markdown">Markdown</option>
        <option value="json">JSON</option>
        <option value="code">代码</option>
      </select>
    </label>
  </div>
  {#if appState.sendFormat === 'code'}
    <label>代码语言<Input maxlength={40} placeholder="例如 python（可选）" bind:value={appState.sendLanguage} /></label>
  {/if}
  <label>
    正文<Textarea
      class={appState.sendFormat === "json" || appState.sendFormat === "code" ? "min-h-36 font-mono" : "min-h-28"}
      required
      placeholder="输入推送内容…"
      bind:value={appState.sendBody}
    />
  </label>
  {#if appState.sendFormat === 'json' && appState.sendBody && !appState.draftBody}
    <p role="alert" class="text-destructive">请输入有效的 JSON，例如 {"{\"status\":\"ok\"}"}。</p>
  {/if}
  <label>通知摘要<Input placeholder="可选，显示在锁屏通知中" bind:value={appState.sendSummary} /></label>
  <div class="grid gap-4 sm:grid-cols-2">
    <label>
      跳转链接<Input type="url" placeholder="留空时打开 Airpost 消息历史" bind:value={appState.sendUrl} />
    </label>
    <label>标签<Input placeholder="用逗号分隔多个标签" bind:value={appState.sendTags} /></label>
  </div>
  <div class="row">
    <label for="priority">优先级</label>
    <Badge variant="secondary">{getPriorityBadge(appState.sendPriority).label}</Badge>
    <input
      id="priority"
      type="range"
      class="min-w-0 flex-1 accent-primary"
      min="1"
      max="5"
      bind:value={appState.sendPriority}
    />
  </div>
  <div class="row border-t pt-4">
    <label for="encrypted">端到端加密 (E2EE)</label>
    <Switch id="encrypted" bind:checked={appState.sendEncrypted} />
  </div>
  <p>
    {appState.sendEncrypted
      ? '标题、正文、摘要和链接在本机加密。开启密钥同步后，各设备解锁即可阅读。主题和标签仍对服务器可见。'
      : '普通推送的内容对服务器可见。'}
  </p>
  <Button type="submit" class="h-11" disabled={appState.isSending || !appState.sendBody.trim() || !appState.draftBody}>
    {appState.isSending ? '正在发送…' : '立即发送'}
  </Button>
  {#if appState.sendStatus.message}
    <div role="status" class={appState.sendStatus.success ? 'text-primary' : 'text-destructive'}>
      {appState.sendStatus.message}
    </div>
  {/if}
</form>

<section class="panel">
  {#if appState.sendEncrypted}
    <h2>加密推送集成</h2>
    <p>请使用 <code>@airpost/sdk</code> 的 <code>sendEncrypted()</code> 方法在发送端加密。</p>
  {:else}
    <h2>curl 命令行集成</h2>
    <p>在设置中创建推送 Token，并将它设为终端环境变量 <code>AIRPOST_TOKEN</code>。复制的命令不含密钥。</p>
    {#if !appState.draftBody && appState.sendFormat === 'json'}
      <p>填写有效的 JSON 后可复制命令。</p>
    {:else}
    <pre>{curlCommand}</pre>
    <Button variant="outline" onclick={() => copyText(curlCommand)}>
      {isCopied ? '已复制' : '复制命令'}
    </Button>
    {/if}
  {/if}
</section>
