<script lang="ts">
  import { Fingerprint } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { Button } from './ui/button';
  import { Input } from './ui/input';
  import * as Dialog from './ui/dialog';
  import * as api from '../api/passkeys';
  import { formatDate } from '../utils';
  import type { WebPushState } from '../webpush-state.svelte';

  let { appState }: { appState: WebPushState } = $props();
  type Keys = Awaited<ReturnType<typeof api.list>>;
  let keys = $state<Keys>([]);
  let removing = $state<Keys[number] | null>(null);
  let name = $state('');
  let password = $state('');
  let open = $state(false);
  let busy = $state(false);
  let loading = $state(true);
  let failed = $state(false);
  let error = $state('');

  async function load() {
    loading = true;
    try {
      keys = await api.list(appState.sessionToken);
      failed = false;
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void load();
  });

  function edit(key: Keys[number] | null) {
    removing = key;
    name = appState.deviceName.slice(0, 80);
    password = error = '';
    open = true;
  }

  async function submit() {
    if (busy) return;
    busy = true;
    error = '';
    try {
      if (removing) {
        await api.remove(appState.sessionToken, password, removing.id);
      } else {
        await api.add(() => appState.sessionToken, password, name.trim());
      }
      appState.keyRevision++;
      open = false;
      appState.showToast(removing ? '通行密钥已移除' : '通行密钥已添加');
      await load();
    } catch (e) {
      error = api.passkeyError(e);
    } finally {
      busy = false;
      password = '';
    }
  }
</script>

<section class="panel">
  <h2 class="flex items-center gap-2"><Fingerprint class="size-5 text-primary" />通行密钥</h2>
  <p>使用面容、指纹或设备 PIN 登录。你仍可以用密码登录。</p>
  {#if loading}
    <p role="status">正在读取通行密钥…</p>
  {:else if failed}
    <p role="alert">无法读取通行密钥。</p>
    <Button variant="outline" onclick={load}>重试</Button>
  {:else}
    {#each keys as key}
      <div class="row border-t pt-3">
        <div>
          {key.name}<br />
          <small>
            {key.rp_id} · {key.last_used_at
              ? '上次使用 ' + formatDate(key.last_used_at)
              : '添加于 ' + formatDate(key.created_at)}
          </small>
        </div>
        <Button variant="ghost" class="text-destructive" onclick={() => edit(key)}>移除</Button>
      </div>
    {/each}
    {#if api.supported}
      <Button variant="outline" onclick={() => edit(null)}>添加通行密钥</Button>
    {:else}
      <p>请通过 HTTPS 在支持通行密钥的浏览器中添加。</p>
    {/if}
  {/if}
</section>

<Dialog.Root
  {open}
  onOpenChange={(value) => {
    if (!busy) {
      open = value;
      password = '';
    }
  }}
>
  <Dialog.Content showCloseButton={false}>
    <Dialog.Header>
      <Dialog.Title>{removing ? '移除' : '添加'}通行密钥</Dialog.Title>
      <Dialog.Description class="break-all">
        {removing
          ? '移除后将无法再用「' + removing.name + '」登录此账户。'
          : '请先验证当前密码，然后按设备提示操作。'}
      </Dialog.Description>
    </Dialog.Header>
    <form
      class="grid gap-5"
      onsubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {#if !removing}
        <label>密钥名称<Input bind:value={name} required maxlength={80} disabled={busy} /></label>
      {/if}
      <label>
        当前密码<Input
          type="password"
          autocomplete="current-password"
          required
          bind:value={password}
          disabled={busy}
        />
      </label>
      {#if error}<p class="text-destructive" role="alert">{error}</p>{/if}
      <Dialog.Footer>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onclick={() => {
            open = false;
            password = '';
          }}
        >
          取消
        </Button>
        <Button
          type="submit"
          variant={removing ? 'destructive' : 'default'}
          disabled={busy || (!removing && !name.trim())}
        >
          {busy ? '验证中…' : removing ? '确认移除' : '继续'}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
