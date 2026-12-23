<script lang="ts">
  import { loginSchema, registerSchema } from '@airpost/shared';
  import { Input } from '$lib/components/ui/input';
  import { Button } from '$lib/components/ui/button';
  import { Label } from '$lib/components/ui/label';
  import * as Card from '$lib/components/ui/card';
  import * as Tabs from '$lib/components/ui/tabs';
  import { ArrowRight, Fingerprint } from '@lucide/svelte';
  import { supported, signIn, passkeyError } from '../api/passkeys';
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

  async function loginWithPasskey() {
    if (isSubmitting) return;
    isSubmitting = true;
    try {
      const {session,passkey} = await signIn(turnstileToken);
      await appState.acceptLogin(session,passkey);
    } catch (error) {
      resetTurnstile();
      appState.showDialog('通行密钥登录失败', passkeyError(error));
    } finally {
      isSubmitting = false;
    }
  }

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
          size: 'flexible',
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
<div class="w-full max-w-[400px]">
  <header class="mb-7 text-center">
    <img src="/favicon.svg" class="mx-auto mb-4 size-16 rounded-2xl shadow-sm" alt="" />
    <h1 class="text-3xl font-bold tracking-tight">Airpost</h1>
    <p class="mt-2">自托管的 Web 推送服务</p>
  </header>
  <Card.Root class="gap-5 sm:py-7">
    <Card.Header>
      <Tabs.Root
        value={isLoginMode ? 'login' : 'register'}
        onValueChange={(v) => {
          isLoginMode = v === 'login';
          submitted = false;
        }}
      >
        <Tabs.List class="h-11 w-full" aria-label="账户">
          <Tabs.Trigger value="login">登录</Tabs.Trigger>
          <Tabs.Trigger value="register">注册</Tabs.Trigger>
        </Tabs.List>
      </Tabs.Root>
    </Card.Header>
    <Card.Content>
      <form
        class="grid gap-5"
        onsubmit={(e) => {
          e.preventDefault();
          handleAuth();
        }}
      >
        <div class="grid gap-2">
          <Label for="username">用户名</Label>
          <Input
            id="username"
            class="h-11"
            autocomplete="username"
            placeholder="请输入用户名"
            bind:value={authUsername}
            aria-invalid={!!fieldError('username')}
          />
          {#if fieldError('username')}<span role="alert" class="text-destructive">
              {fieldError('username')}
            </span>{/if}
        </div>

        <div class="grid gap-2">
          <Label for="password">密码</Label>
          <Input
            id="password"
            class="h-11"
            type="password"
            autocomplete={isLoginMode ? 'current-password' : 'new-password'}
            placeholder="请输入密码"
            bind:value={authPassword}
            aria-invalid={!!fieldError('password')}
          />
          {#if fieldError('password')}<span role="alert" class="text-destructive">
              {fieldError('password')}
            </span>{/if}
        </div>
        {#if !isLoginMode && hasUsers}
          <div class="grid gap-2">
            <Label for="code">邀请码</Label>
            <Input
              id="code"
              class="h-11"
              placeholder="请输入一次性邀请码"
              bind:value={authInvitationCode}
              aria-invalid={!!fieldError('code')}
            />
            {#if fieldError('code')}<span role="alert" class="text-destructive">
                {fieldError('code')}
              </span>{/if}
          </div>
          <p class="rounded-lg bg-muted p-3 text-xs leading-5">
            为同步多台设备，服务器保留 30
            天推送记录，过期后隐藏并在后续访问时清理。管理员可查看普通消息内容、设备订阅信息、主题和发送时间。敏感内容请使用端到端加密或自行部署。
          </p>
        {:else if !isLoginMode}
          <p>首位注册用户将成为管理员，无需邀请码。</p>
        {/if}
        {#if appState.turnstileSiteKey}
          <div class="flex justify-center" bind:this={turnstileContainer}></div>
        {/if}
        <Button type="submit" class="h-11" disabled={isSubmitting} aria-busy={isSubmitting}>
          {isSubmitting ? '提交中…' : isLoginMode ? '登录' : '创建账户'}
          <ArrowRight />
        </Button>
      </form>
      {#if isLoginMode && supported && hasUsers}
        <Button
          variant="outline"
          class="mt-3 h-11 w-full"
          disabled={isSubmitting}
          onclick={loginWithPasskey}
        >
          <Fingerprint /> 使用通行密钥登录
        </Button>
      {/if}
    </Card.Content>
  </Card.Root>
</div>
