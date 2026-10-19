<script lang="ts">
import { loginSchema, registerSchema } from '@webpush-worker/shared';
import {
  Badge,
  Block,
  BlockTitle,
  Button,
  List,
  ListInput,
  ListItem,
  Preloader,
  Segmented,
  SegmentedButton,
} from 'konsta/svelte';
import { onMount } from 'svelte';
import { safeParse } from 'valibot';
import { getSetupStatus } from '../api/auth';
import type { WebPushState } from '../webpush-state.svelte';

interface Props {
  appState: WebPushState;
}

let { appState }: Props = $props();

// Auth form state
let authUsername = $state('');
let authPassword = $state('');
let authInvitationCode = $state('');
let isLoginMode = $state(true); // true = login, false = register
let submitted = $state(false); // 首次提交后才显示错误
let isSubmitting = $state(false);

const authValidation = $derived(
  isLoginMode
    ? safeParse(loginSchema, { username: authUsername, password: authPassword })
    : safeParse(registerSchema, {
        username: authUsername,
        password: authPassword,
        code: authInvitationCode || undefined,
      }),
);

function fieldError(field: string): string | null {
  if (!submitted || authValidation.success) return null;
  return authValidation.issues.find((i) => i.path?.[0]?.key === field)?.message ?? null;
}

// Check if first user registration (setup status)
let hasUsers = $state(true);

// Turnstile state
let turnstileContainer = $state<HTMLElement | null>(null);
let turnstileToken = $state('');
let turnstileWidgetId = $state<string | null>(null);

function renderTurnstile() {
  if (
    typeof window !== 'undefined' &&
    (window as any).turnstile &&
    turnstileContainer &&
    appState.turnstileSiteKey
  ) {
    if (turnstileWidgetId !== null) {
      (window as any).turnstile.reset(turnstileWidgetId);
      turnstileToken = '';
    } else {
      turnstileWidgetId = (window as any).turnstile.render(turnstileContainer, {
        sitekey: appState.turnstileSiteKey,
        callback: (token: string) => {
          turnstileToken = token;
        },
        'error-callback': () => {
          console.error('Turnstile widget error');
        },
      });
    }
  }
}

let isScriptLoaded = $state(typeof window !== 'undefined' && !!(window as any).turnstile);

// Render Turnstile when container, sitekey, and script are resolved
$effect(() => {
  const container = turnstileContainer;
  const mode = isLoginMode;
  const siteKey = appState.turnstileSiteKey;
  const loaded = isScriptLoaded;

  if (container && siteKey && loaded) {
    renderTurnstile();
  }
});

onMount(async () => {
  try {
    const result = await getSetupStatus();
    if (result.code === 'ok') {
      hasUsers = result.data.hasUsers;
      appState.turnstileSiteKey = result.data.turnstileSiteKey;
    }
  } catch (err) {
    console.error('获取注册配置状态失败:', err);
  }
});

function resetTurnstile() {
  if (turnstileWidgetId !== null && (window as any).turnstile) {
    (window as any).turnstile.reset(turnstileWidgetId);
    turnstileToken = '';
  }
}

async function handleAuth() {
  submitted = true;
  if (!authValidation.success || isSubmitting) return;

  isSubmitting = true;
  try {
    if (isLoginMode) {
      const res = await appState.login(authUsername, authPassword, turnstileToken);
      if (res.success) {
        authUsername = '';
        authPassword = '';
        submitted = false;
      } else {
        resetTurnstile();
      }
    } else {
      if (hasUsers && !authInvitationCode.trim()) {
        appState.showDialog('提示', '⚠️ 请输入注册邀请码！');
        return;
      }
      const res = await appState.register(
        authUsername,
        authPassword,
        authInvitationCode,
        turnstileToken,
      );
      if (res.success) {
        authUsername = '';
        authPassword = '';
        authInvitationCode = '';
        submitted = false;
        hasUsers = true;
      } else {
        resetTurnstile();
      }
    }
  } finally {
    isSubmitting = false;
  }
}
</script>

<svelte:head>
  {#if appState.turnstileSiteKey}
    <link rel="preconnect" href="https://challenges.cloudflare.com" />
    <script
      src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      async
      defer
      onload={() => {
        isScriptLoaded = true;
      }}
    ></script>
  {/if}
</svelte:head>

<!-- ================= AUTH PANEL ================= -->
<BlockTitle>用户注册与登录</BlockTitle>
<Block class="mb-3!">
  <Segmented strong rounded>
    <SegmentedButton active={isLoginMode} onclick={() => { isLoginMode = true; submitted = false; }}>
      登录
    </SegmentedButton>
    <SegmentedButton active={!isLoginMode} onclick={() => { isLoginMode = false; submitted = false; }}>
      注册
    </SegmentedButton>
  </Segmented>
</Block>

<List strong inset>
  <ListInput
    label="用户名"
    type="text"
    autocomplete="username"
    placeholder="请输入用户名"
    bind:value={authUsername}
    error={fieldError('username') ?? undefined}
  />
  <ListInput
    label="密码"
    type="password"
    autocomplete={isLoginMode ? 'current-password' : 'new-password'}
    placeholder="请输入密码"
    bind:value={authPassword}
    error={fieldError('password') ?? undefined}
  />
  {#if !isLoginMode && hasUsers}
    <ListInput
      label="邀请码"
      type="text"
      placeholder="管理员提供的一次性邀请码"
      bind:value={authInvitationCode}
    />
  {/if}
</List>

    <!-- First-user admin notice (no invitation code required) -->
    {#if !isLoginMode && !hasUsers}
  <List strong inset>
    <ListItem title="初始化实例" text="首位注册者将成为管理员，无需邀请码。">
      {#snippet after()}<Badge>管理员</Badge>{/snippet}
    </ListItem>
  </List>
    {/if}

    {#if !isLoginMode && hasUsers}
      <List strong inset>
        <ListItem title="信任管理员模型">
          {#snippet after()}
            <Badge class="bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[9px] px-1.5">
              隐私
            </Badge>
          {/snippet}
          {#snippet text()}
            <span class="text-amber-500 text-[11px] leading-relaxed">
              本实例由管理员运营。为同步多设备历史，通知内容会在服务器保存 30 天，过期后不再展示并在后续访问时清理。管理员在技术上可以访问通知内容、设备订阅信息、主题和发送时间等数据，请勿发送敏感信息；如需完全控制数据，建议自行部署专属实例。
            </span>
          {/snippet}
        </ListItem>
      </List>
    {/if}

    <!-- Turnstile Widget Container -->
    {#if appState.turnstileSiteKey}
      <Block class="flex justify-center">
        <div bind:this={turnstileContainer}></div>
      </Block>
    {/if}

  <Block>
    <Button large rounded onclick={handleAuth} disabled={isSubmitting} aria-busy={isSubmitting}>
      {#if isSubmitting}<Preloader class="mr-2" />{/if}
      {isLoginMode ? '登录' : '创建账户'}
    </Button>
  </Block>
