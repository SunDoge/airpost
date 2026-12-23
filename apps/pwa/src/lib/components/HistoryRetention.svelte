<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from './ui/button';
  import { getRetention, setRetention, type RetentionDays } from '../api/history';
  import type { WebPushState } from '../webpush-state.svelte';
  import { db } from '../db';

  let { appState }: { appState: WebPushState } = $props();
  const options = [null, 7, 30, 90, 180, 365] as const;
  let plain = $state<RetentionDays>(null);
  let encrypted = $state<RetentionDays>(null);
  let saved = $state<[RetentionDays, RetentionDays]>();
  let busy = $state(false);
  let error = $state('');
  let changed = $derived(saved && (plain !== saved[0] || encrypted !== saved[1]));

  async function load() {
    error = '';
    try {
      const result = await getRetention(appState.sessionToken);
      if (result.code !== 'ok') throw new Error();
      plain = result.data.plain_history_days as RetentionDays;
      encrypted = result.data.encrypted_history_days as RetentionDays;
      saved = [plain, encrypted];
    } catch {
      error = '无法读取保留期限，请检查网络后重试。';
    }
  }

  onMount(() => { void load(); });

  function apply() {
    if (!saved || busy) return;
    const shorter = (next: RetentionDays, prev: RetentionDays) =>
      next !== null && (prev === null || next < prev);
    if (shorter(plain, saved[0]) || shorter(encrypted, saved[1])) {
      appState.showConfirm('缩短消息保留期限？',
        '已有消息也按发送时间计算。超期消息将立即隐藏，每日清理时删除，之后延长期限也无法恢复。', save);
    } else void save();
  }

  async function save() {
    busy = true;
    error = '';
    const uid = appState.user?.id;
    try {
      const result = await setRetention(appState.sessionToken, plain, encrypted);
      if (!('code' in result) || result.code !== 'ok') throw new Error();
      if (uid !== appState.user?.id) return;
      saved = [plain, encrypted];
      appState.showToast('已保存消息保留期限');
      appState.historyList = [];
      appState.historyCursor = null;
      await db.transaction('rw', db.active, db.notifications, async () => {
        if ((await db.active.get('session'))?.userId === uid) await db.notifications.clear();
      });
      await appState.fetchHistory();
    } catch {
      error = '更新失败，请重新加载后确认保留期限。';
    } finally {
      busy = false;
    }
  }
</script>

<section class="panel">
  <h2>消息保留期限</h2>
  {#if saved}
    <div class="grid grid-cols-2 gap-3">
      <label>普通消息
        <select bind:value={plain} disabled={busy}>
          {#each options as days}<option value={days}>{days ? days + ' 天' : '一直保存'}</option>{/each}
        </select>
      </label>
      <label>加密消息
        <select bind:value={encrypted} disabled={busy}>
          {#each options as days}<option value={days}>{days ? days + ' 天' : '一直保存'}</option>{/each}
        </select>
      </label>
    </div>
    <p>期限从发送时算起，也适用于已有消息。到期后立即隐藏，每天凌晨 3 点（香港时间）分批删除。加密消息需在本机解密，请妥善保管密钥。</p>
    {#if changed}<Button disabled={busy} onclick={apply}>{busy ? '正在保存…' : '保存保留期限'}</Button>{/if}
  {:else if !error}
    <p role="status">正在读取保留期限…</p>
  {/if}
  {#if error}
    <p role="alert">{error}</p>
    <Button variant="outline" onclick={load}>重新加载</Button>
  {/if}
</section>
