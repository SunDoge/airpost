<script lang="ts">
  import { Trash2 } from '@lucide/svelte';
  import { liveQuery } from 'dexie';
  import { db } from '../db';
  import HistoryRetention from './HistoryRetention.svelte';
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
  let creating = $state(false);
  let localIds = $state<string[]>([]);
  let revealed = $state<{ id: string; token: string }>();
  $effect(() => {
    const uid = appState.user?.id;
    if (!uid) return;
    const subscription = liveQuery(() => db.pushTokens.where('userId').equals(uid).primaryKeys())
      .subscribe({
        next(ids) {
          localIds = ids;
          if (revealed && !ids.includes(revealed.id)) revealed = undefined;
        },
        error() { localIds = []; }
      });
    return () => subscription.unsubscribe();
  });
  let copiedInvitationCode = $state('');

  async function handleCreateToken() {
    if (!newTokenName.trim()) {
      appState.showDialog('提示', '⚠️ 请输入 Token 标识名称！例如 HomeAssistant');
      return;
    }
    if (creating) return;
    creating = true;
    revealed = undefined;
    try {
      const res = await appState.generateApiToken(newTokenName, tokenTopic || null);
      if (res.success && res.token) {
        if (res.saved && res.id && appState.apiTokensList.some(t => t.id === res.id)) {
          revealed = { id: res.id, token: res.token };
          newTokenName = '';
          tokenTopic = 'default';
        } else {
          generatedToken = res.token;
        }
      }
    } finally {
      creating = false;
    }
  }

  async function readToken(id: string, copy: boolean) {
    if (!copy && revealed?.id === id) {
      revealed = undefined;
      return;
    }
    const entry = await db.pushTokens.get(id).catch(() => undefined);
    if (!entry || entry.userId !== appState.user?.id) {
      appState.showToast('此浏览器未保存该 Token');
      return;
    }
    if (copy) await copyToken(entry.token);
    else revealed = { id, token: entry.token };
  }

  async function copyToken(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      appState.showToast('Token 已复制');
    } catch {
      appState.showToast('复制失败，请手动复制。');
    }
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
      普通消息和加密消息默认一直保存，可在设置中分别开启自动删除。管理员可查看普通消息内容、设备订阅信息、主题和发送时间。敏感内容请使用端到端加密或自行部署。
    </p>{/if}
  <Button variant="outline" onclick={() => appState.logout()}>退出登录</Button>
</section>

<HistoryRetention {appState} />
<Passkeys {appState} />
{#key appState.keyRevision}
  <KeySync {appState} />
{/key}

<section class="panel">
  <h2>推送 Token</h2>
  <p>仅允许向所选主题发送普通或加密推送，并读取加密所需的公钥。删除主题会撤销绑定到它的 Token。</p>
  <p>新 Token 会以明文保存在当前浏览器。退出登录、切换账号或清除站点数据后，本机副本会被删除。</p>
  {#each appState.apiTokensList as tok (tok.id)}
    <div class="grid min-w-0 gap-2 border-t pt-3">
      <div class="row">
        <div class="min-w-0 break-all">{tok.name}<br /><small>{tok.topic ?? "全部主题"} · 创建于 {formatDate(tok.created_at)}</small></div>
        <Button variant="ghost" size="sm" class="text-destructive"
          onclick={() => appState.revokeApiToken(tok.id)}>撤销</Button>
      </div>
      {#if localIds.includes(tok.id)}
        <div class="flex gap-2">
          <Button variant="outline" size="sm" onclick={() => readToken(tok.id, false)}>
            {revealed?.id === tok.id ? '隐藏' : '查看 Token'}
          </Button>
          <Button variant="outline" size="sm" onclick={() => readToken(tok.id, true)}>复制</Button>
        </div>
        {#if revealed && revealed.id === tok.id}<pre>{revealed.token}</pre>{/if}
      {:else}
        <small>本机未保存</small>
      {/if}
    </div>
  {:else}
    <p>暂无推送 Token</p>
  {/each}
  {#if generatedToken}
    <strong>暂时无法从列表查看，请立即复制并保存。</strong>
    <pre>{generatedToken}</pre>
    <Button onclick={() => copyToken(generatedToken)}>复制 Token</Button>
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
      <Button type="submit" disabled={creating}>新增 Token</Button>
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
