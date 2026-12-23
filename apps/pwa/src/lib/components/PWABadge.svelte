<script lang="ts">
  import { useRegisterSW } from 'virtual:pwa-register/svelte';
  import { CircleCheck, RefreshCw } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button';

  // 每小时检查一次更新 (60 * 60 * 1000 毫秒)
  const period = 60 * 60 * 1000;

  function registerPeriodicSync(swUrl: string, r: ServiceWorkerRegistration) {
    if (period <= 0) return;

    setInterval(async () => {
      if ('onLine' in navigator && !navigator.onLine) return;

      const resp = await fetch(swUrl, {
        cache: 'no-store',
        headers: {
          cache: 'no-store',
          'cache-control': 'no-cache',
        },
      });

      if (resp?.status === 200) await r.update();
    }, period);
  }

  const { offlineReady, needRefresh, updateServiceWorker } = useRegisterSW({
    onRegisteredSW(swUrl, r) {
      if (period <= 0) return;
      if (r?.active?.state === 'activated') {
        registerPeriodicSync(swUrl, r);
      } else if (r?.installing) {
        r.installing.addEventListener('statechange', (e) => {
          const sw = e.target as ServiceWorker;
          if (sw.state === 'activated') registerPeriodicSync(swUrl, r);
        });
      }
    },
  });

  function close() {
    offlineReady.set(false);
    needRefresh.set(false);
  }

  let toast = $derived($offlineReady || $needRefresh);
</script>

{#if toast}
  <div class="notice row bottom-[calc(5rem+env(safe-area-inset-bottom))]" role="status">
    {#if $needRefresh}<RefreshCw /> 新版本已就绪
      <Button size="sm" onclick={() => updateServiceWorker(true)}>立即刷新</Button>
    {:else}<CircleCheck /> 离线缓存已就绪{/if}
    <Button variant="ghost" size="sm" onclick={close}>关闭</Button>
  </div>
{/if}
