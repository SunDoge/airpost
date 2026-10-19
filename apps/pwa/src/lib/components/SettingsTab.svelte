<script lang="ts">
import { Check, Key, Trash2 } from '@lucide/svelte';
import {
  Badge,
  BlockFooter,
  BlockTitle,
  Button,
  List,
  ListButton,
  ListInput,
  ListItem,
} from 'konsta/svelte';
import { formatDate } from '../utils';
import type { WebPushState } from '../webpush-state.svelte';

interface Props {
  appState: WebPushState;
}

let { appState }: Props = $props();

// Settings local state
let newTokenName = $state('');
let generatedToken = $state('');
let isCopied = $state(false);
let copiedInvitationCode = $state('');

async function handleCreateToken() {
  if (!newTokenName.trim()) {
    appState.showDialog('提示', '⚠️ 请输入 Token 标识名称！例如 HomeAssistant');
    return;
  }
  const res = await appState.generateApiToken(newTokenName);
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

<!-- ================= 1. USER CENTER ================= -->
<BlockTitle>用户中心</BlockTitle>
<List strong inset>
  <ListItem
    title={`当前已登录: ${appState.user?.username}`}
    after={appState.user?.role === 'admin' ? '管理员' : '普通用户'}
  />
  <ListButton
    onclick={() => appState.logout()}
    colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}
  >退出当前登录</ListButton>
</List>

{#if appState.user?.role !== 'admin'}
  <BlockTitle>隐私声明</BlockTitle>
  <List strong inset>
    <ListItem title="信任管理员模型">
      {#snippet after()}
        <Badge class="bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[9px] px-1.5">
          隐私
        </Badge>
      {/snippet}
      {#snippet text()}
        <span class="text-amber-500 text-sm leading-relaxed">
          本实例由管理员运营。为同步多设备历史，通知内容会在服务器保存 30 天，过期后不再展示并在后续访问时清理。管理员在技术上可以访问通知内容、设备订阅信息、主题和发送时间等数据，请勿发送敏感信息；如需完全控制数据，建议自行部署专属实例。
        </span>
      {/snippet}
    </ListItem>
  </List>
{/if}

<!-- ================= 1.5. API TOKEN MANAGEMENT ================= -->
<BlockTitle>API Token 管理</BlockTitle>
<List strong inset>
  <ListItem title="外部集成凭证" text="用于终端、自动化脚本或 Webhook，可随时撤销。" />
  {#if appState.apiTokensList.length > 0}
    {#each appState.apiTokensList as tok}
      <ListItem
        title={tok.name}
        subtitle={`创建于: ${formatDate(tok.created_at)}`}
      >
        {#snippet after()}
          <Button
            clear small
            onclick={() => appState.revokeApiToken(tok.id)}
            colors={{ textIos: 'text-red-400', textMaterial: 'text-red-400' }}
          >
            撤销
          </Button>
        {/snippet}
      </ListItem>
    {/each}
  {:else}
    <ListItem title="暂无 API Token" text="创建后即可从外部服务发送通知。" />
  {/if}
</List>

{#if generatedToken}
  <!-- New token one-time display -->
  <List strong inset>
    <ListItem title="新 Token 仅显示一次" text="请立即复制并保存在安全的位置。">
      {#snippet footer()}
        <pre class="mt-3 max-h-36 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-3 font-mono text-xs text-emerald-400 select-all">{generatedToken}</pre>
      {/snippet}
    </ListItem>
    <ListButton onclick={copyToken}>{isCopied ? '已复制' : '复制 Token'}</ListButton>
    <ListButton onclick={() => { generatedToken = ''; newTokenName = ''; }}>完成</ListButton>
  </List>
{:else}
  <List strong inset>
    <ListInput
      label="新 Token 标识名称"
      type="text"
      placeholder="输入新 Token 标识，如 HomeAssistant"
      bind:value={newTokenName}
      clearButton={newTokenName.length > 0}
      onClear={() => newTokenName = ''}
    />
    <ListButton onclick={handleCreateToken}>新增 Token</ListButton>
  </List>
{/if}

<!-- ================= 2. INVITATION CODE CONSOLE (ADMIN ONLY) ================= -->
{#if appState.user?.role === 'admin'}
  <BlockTitle>邀请码管理 (管理员)</BlockTitle>
  <List strong inset>
    <ListItem title="邀请使用说明">
      {#snippet after()}
        <Badge class="bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-[9px] px-1.5">
          邀请
        </Badge>
      {/snippet}
      {#snippet text()}
        <span class="text-slate-400 text-sm leading-relaxed">
          生成一次性邀请码，分发给信任您运营此实例的朋友注册，支持撤销。普通用户注册与设置页会展示隐私声明，并建议完全隐私需求自行部署。
        </span>
      {/snippet}
    </ListItem>
    <ListButton onclick={() => appState.generateInvitationCode()}>生成新注册邀请码</ListButton>
  </List>

  {#if appState.invitationCodesList.length > 0}
    <List strong inset>
      {#each appState.invitationCodesList as inv}
        {@const isUsed = inv.status !== 'pending'}
        <ListItem
          title={inv.code}
          titleWrapClass="font-mono {isUsed ? 'line-through opacity-50' : ''}"
          onclick={() => !isUsed && copyInvitationCode(inv.code)}
          class={isUsed ? '' : 'cursor-pointer'}
        >
          {#snippet media()}
            <div class="w-8 h-8 rounded-full flex items-center justify-center {isUsed ? 'bg-slate-800 text-slate-500' : 'bg-emerald-500/10 text-emerald-400'}">
              {#if isUsed}
                <Check size="15" />
              {:else}
                <Key size="15" />
              {/if}
            </div>
          {/snippet}
          {#snippet text()}
            {#if isUsed}
              <span>已被 {inv.recipient_username || '未知用户'} 使用 · {formatDate(inv.used_at || 0)}</span>
            {:else}
              <span>创建于 {formatDate(inv.created_at)} · 点击复制</span>
            {/if}
          {/snippet}
          {#snippet after()}
            <div class="flex items-center gap-1">
              {#if copiedInvitationCode === inv.code}
                <span class="text-[9px] text-emerald-400">已复制!</span>
              {/if}
              {#if !isUsed}
                <Button
                  clear small inline
                  onclick={(e) => { e.stopPropagation(); appState.revokeInvitationCode(inv.code); }}
                  colors={{ textIos: 'text-red-400', textMaterial: 'text-red-400' }}
                  class="p-2!"
                  aria-label="删除邀请码"
                >
                  <Trash2 size="15" />
                </Button>
              {/if}
            </div>
          {/snippet}
        </ListItem>
      {/each}
    </List>
  {:else}
    <List strong inset>
      <ListItem title="暂无邀请码" text="需要添加受信任成员时再生成。" />
    </List>
  {/if}
{/if}

<!-- ================= 3. CONFIGURATION SETTINGS ================= -->
<BlockTitle>连接设置</BlockTitle>
<List strong inset>
  <ListInput
    label="推送鉴权 Token (CURL 命令使用)"
    type="password"
    placeholder="填入 wpt_ 开头的长期 Token"
    bind:value={appState.apiToken}
  />
  <ListInput
    label="设备名称"
    type="text"
    placeholder="如 iPhone 15, Chrome-PC"
    bind:value={appState.deviceName}
    maxlength="80"
    onblur={() => appState.saveCurrentDeviceName()}
  />
  <ListInput
    label="订阅 Topics (逗号分隔)"
    type="text"
    placeholder="default, alert, server"
    bind:value={appState.topics}
  />
</List>

<BlockTitle>偏好设置</BlockTitle>
<List strong inset>
  <ListInput
    label="UI 主题风格"
    type="select"
    bind:value={appState.themeMode}
  >
    <option value="auto">自动检测 (系统默认)</option>
    <option value="ios">iOS 风格</option>
    <option value="material">Material (Android) 风格</option>
  </ListInput>
</List>

<BlockFooter class="justify-center text-center">
  <div class="text-center">
    WebPush Console PWA {__APP_VERSION__}<br />
    配置将保存在您的本地浏览器中 (LocalStorage)。
  </div>
</BlockFooter>
