<script lang="ts">
  import { Trash2 } from '@lucide/svelte';
  import KeySync from './KeySync.svelte';
  import Passkeys from './Passkeys.svelte';
  import { Input } from '$lib/components/ui/input';
  import { Button } from '$lib/components/ui/button';
  import { Badge } from '$lib/components/ui/badge';
  import { formatDate } from '../utils';
  import type { WebPushState } from '../webpush-state.svelte';

  interface Props {
    appState: WebPushState;
  }

  let { appState }: Props = $props();

  // Settings local state
  let newTokenName = $state('');
  let tokenTopic = $state('default');
  let generatedToken = $state('');
  let isCopied = $state(false);
  let copiedInvitationCode = $state('');

  async function handleCreateToken() {
    if (!newTokenName.trim()) {
      appState.showDialog('提示', '⚠️ 请输入 Token 标识名称！例如 HomeAssistant');
      return;
    }
    const res = await appState.generateApiToken(newTokenName, tokenTopic || null);
    if (res.success && res.token) {
      generatedToken = res.token;
    }
  }

  function copyToken() {
    navigator.clipboard.writeText(generatedToken);
    isCopied = true;
    setTimeout(() => {
      isCopied = false;
    }, 2000);
  }

  function copyInvitationCode(code: string) {
    navigator.clipboard.writeText(code);
    copiedInvitationCode = code;
    setTimeout(() => {
      if (copiedInvitationCode === code) {
        copiedInvitationCode = '';
      }
    }, 2000);
  }
</script>

<section class="panel">
  <div class="row">
    <h2>{appState.user?.username}</h2>
    <Badge variant="secondary">{appState.user?.role === 'admin' ? '管理员' : '普通用户'}</Badge>
  </div>
  {#if appState.user?.role !== 'admin'}<p class="rounded-lg bg-muted p-3 text-xs leading-5">
      为同步多台设备，服务器保留 30
      天推送记录，过期后隐藏并在后续访问时清理。管理员可查看普通消息内容、设备订阅信息、主题和发送时间。敏感内容请使用端到端加密或自行部署。
    </p>{/if}
  <Button variant="outline" onclick={() => appState.logout()}>退出登录</Button>
</section>

<Passkeys {appState} />
{#key appState.keyRevision}
  <KeySync {appState} />
{/key}

<section class="panel">
  <h2>推送 Token</h2>
  <p>仅允许向所选主题发送普通或加密推送，并读取加密所需的公钥。删除主题会撤销绑定到它的 Token。</p>
  {#each appState.apiTokensList as tok}
    <div class="row border-t pt-3">
      <div>{tok.name}<br /><small>{tok.topic ?? "全部主题"} · 创建于 {formatDate(tok.created_at)}</small></div>
      <Button
        variant="ghost"
        class="text-destructive"
        onclick={() => appState.revokeApiToken(tok.id)}
      >
        撤销
      </Button>
    </div>
  {:else}
    <p>暂无推送 Token</p>
  {/each}
  {#if generatedToken}
    <strong>新 Token 仅显示一次，请立即保存。</strong>
    <pre>{generatedToken}</pre>
    <Button onclick={copyToken}>{isCopied ? '已复制' : '复制 Token'}</Button>
    <Button
      variant="outline"
      onclick={() => {
        generatedToken = '';
        newTokenName = '';
        tokenTopic = 'default';
      }}
    >
      完成
    </Button>
  {:else}
    <form
      class="grid gap-3"
      onsubmit={(e) => {
        e.preventDefault();
        handleCreateToken();
      }}
    >
      <label>允许推送的主题
        <select bind:value={tokenTopic}>
          {#each appState.userTopics as topic}
            <option value={topic.name}>{topic.name}</option>
          {:else}
            <option value="default">default</option>
          {/each}
          <option value="">全部主题</option>
        </select>
      </label>
      <Input aria-label="Token 名称" placeholder="如 HomeAssistant" maxlength={80} bind:value={newTokenName} />
      <Button type="submit">新增 Token</Button>
    </form>
  {/if}
</section>

{#if appState.user?.role === 'admin'}
  <section class="panel">
    <h2>邀请码管理</h2>
    <p>将一次性邀请码发给朋友，用于注册此实例。</p>
    <Button onclick={() => appState.generateInvitationCode()}>生成邀请码</Button>
    {#each appState.invitationCodesList as inv}
      <div class="row border-t pt-4">
        <div>
          <code>{inv.code}</code><br />
          {#if inv.status !== 'pending'}
            <small>
              已被 {inv.recipient_username || '未知用户'} 使用 · {formatDate(inv.used_at || 0)}
            </small>
          {:else}
            <small>创建于 {formatDate(inv.created_at)}</small>
          {/if}
        </div>
        {#if inv.status === 'pending'}
          <div class="flex">
            <Button variant="ghost" onclick={() => copyInvitationCode(inv.code)}>
              {copiedInvitationCode === inv.code ? '已复制' : '复制'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="删除邀请码"
              class="text-destructive"
              onclick={() => appState.revokeInvitationCode(inv.code)}
            >
              <Trash2 />
            </Button>
          </div>
        {/if}
      </div>
    {:else}
      <p>暂无邀请码</p>
    {/each}
  </section>
{/if}

<section class="panel">
  <h2>连接与偏好</h2>
  <label>
    设备名称<Input
      bind:value={appState.deviceName}
      maxlength={80}
      onblur={() => appState.saveCurrentDeviceName()}
    />
  </label>
  <label>订阅主题（逗号分隔）<Input bind:value={appState.topics} /></label>
  <label>
    外观
    <select bind:value={appState.themeMode}>
      <option value="auto">跟随系统</option>
      <option value="light">浅色</option>
      <option value="dark">深色</option>
    </select>
  </label>
</section>
<p class="text-center text-xs">Airpost {__APP_VERSION__} · 偏好设置保存在此浏览器</p>
