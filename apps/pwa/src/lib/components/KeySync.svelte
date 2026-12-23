<script lang="ts">
  import { LockKeyhole } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { Button } from './ui/button';
  import { Input } from './ui/input';
  import { db } from '../db';
  import { bindPasskey, loadVault, recover, recoveryCode, setupVault, type Vault } from '../account-keys';
  import type { WebPushState } from '../webpush-state.svelte';

  let { appState }: { appState: WebPushState } = $props();
  let vault = $state<Vault>();
  let unlocked = $state(false);
  let busy = $state(false);
  let error = $state('');
  let code = $state('');
  let password = $state('');
  let saved = $state(false);
  let binding = $state('');

  async function load() {
    const result = await loadVault(appState.sessionToken);
    const account = result.account;
    unlocked = !!account && (await db.e2eeKeys.get(`account:${account.user_id}`))?.keyId === account.key_id;
    vault = result;
  }

  onMount(() => {
    load().catch(() => { error = '无法读取同步设置。'; });
  });

  function reset(id = '') {
    binding = id;
    code = password = error = '';
    saved = false;
  }

  async function submit() {
    const uid = appState.user?.id;
    if (busy || !uid || !vault) return;
    busy = true;
    error = '';
    try {
      if (!vault.account) {
        if (!saved || !password) return;
        await setupVault(appState.sessionToken, uid, password, code);
      } else if (binding) {
        await bindPasskey(appState.sessionToken, vault.account, binding, code);
      } else {
        await recover(vault.account, code);
      }
      reset();
      vault = undefined;
      await load();
      await appState.fetchHistory();
    } catch (e) {
      error = e instanceof Error && e.name === 'Error' ? e.message :
        '操作未完成，请检查恢复码并重试。';
    } finally {
      password = '';
      busy = false;
    }
  }
</script>

<section class="panel">
  <h2 class="flex items-center gap-2"><LockKeyhole class="size-5 text-primary" />加密消息同步</h2>
  {#if error}<p role="alert" class="text-destructive">{error}</p>{/if}
  {#if !vault}
    {#if error}
      <Button variant="outline" onclick={() => appState.keyRevision++}>重试</Button>
    {:else}
      <p role="status">正在读取同步设置…</p>
    {/if}
  {:else if !vault.account}
    <p>开启后，新加密消息可在多台设备解锁。旧消息仍需原设备密钥。当前版本开启后无法关闭或重置。</p>
    {#if code}
      <p>将恢复码保存到密码管理器。恢复码仅显示一次，丢失恢复码和已绑定的通行密钥后，登录密码也无法恢复加密消息。</p>
      <code class="select-all break-all rounded-lg bg-muted p-3">{code}</code>
      <label class="flex items-center gap-2"><input type="checkbox" bind:checked={saved} />我已保存恢复码</label>
      <Input type="password" autocomplete="current-password" aria-label="确认账户密码" placeholder="当前密码" bind:value={password} />
      <div class="row">
        <Button variant="outline" disabled={busy} onclick={() => reset()}>取消</Button>
        <Button disabled={busy || !saved || !password} onclick={submit}>确认开启</Button>
      </div>
    {:else}
      <Button variant="outline" onclick={() => code = recoveryCode()}>生成恢复码</Button>
    {/if}
  {:else}
    <p>{unlocked ? '此设备已解锁' : '此设备尚未解锁'} · 退出登录会清除本机同步密钥和消息缓存。</p>
    {#if !unlocked || binding}
      <Input type="password" autocomplete="off" aria-label="恢复码" placeholder="输入恢复码" bind:value={code} />
      <div class="row">
        {#if binding}<Button variant="outline" disabled={busy} onclick={() => reset()}>取消</Button>{/if}
        <Button disabled={busy || !code.trim()} onclick={submit}>{binding ? '验证并绑定' : '解锁加密消息'}</Button>
      </div>
    {/if}
    <p>绑定支持 PRF 的通行密钥后，用它登录可自动解锁。移除通行密钥无法远程清除已解锁设备上的密钥。</p>
    {#each vault.credentials.filter(key => key.rp_id === location.hostname) as key}
      <div class="row border-t pt-3">
        <span>{key.name}</span>
        {#if key.master_wrap}
          <small>已绑定</small>
        {:else}
          <Button variant="outline" disabled={busy || binding === key.id} onclick={() => reset(key.id)}>绑定通行密钥</Button>
        {/if}
      </div>
    {/each}
  {/if}
</section>
