<script lang="ts">
  import { History, RefreshCw, Send, Settings, Smartphone, X } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Dialog from '$lib/components/ui/dialog';
  import { onMount } from 'svelte';
  // Import split components
  import AuthTab from './lib/components/AuthTab.svelte';
  import DeviceTab from './lib/components/DeviceTab.svelte';
  import HistoryTab from './lib/components/HistoryTab.svelte';
  import PWABadge from './lib/components/PWABadge.svelte';
  import SendTab from './lib/components/SendTab.svelte';
  import SettingsTab from './lib/components/SettingsTab.svelte';
  // Import state controller
  import { WebPushState } from './lib/webpush-state.svelte';

  const appState = new WebPushState();

  let historyVisit = $state(0);

  function showHistory() {
    appState.historyQuery = {};
    appState.historyCursor = null;
    appState.currentTab = 'history';
    historyVisit++;
    window.scrollTo(0, 0);
  }

  function onHashChange() {
    if (location.hash !== '#history') return;
    history.replaceState(history.state, '', location.pathname + location.search);
    showHistory();
    return true;
  }

  onMount(() => {
    onHashChange();
    appState.init();
    function refreshHistory() {
      void appState.loadHistoryFromDexie().then(() => appState.fetchHistory());
    }
    function onNavigation() {
      if (onHashChange()) refreshHistory();
    }
    function onMessage(event: MessageEvent) {
      if (event.data?.type !== 'OPEN_HISTORY') return;
      showHistory();
      refreshHistory();
    }
    navigator.serviceWorker?.addEventListener('message', onMessage);
    window.addEventListener('hashchange', onNavigation);
    function onStorage(event: StorageEvent) {
      if (event.key === 'webpush_session_token' && event.newValue !== appState.sessionToken) {
        window.location.reload();
      }
    }
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('hashchange', onNavigation);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  });

  const tabs = [
    { id: 'subscribe', label: '设备', icon: Smartphone, view: DeviceTab },
    { id: 'send', label: '推送', icon: Send, view: SendTab },
    { id: 'history', label: '历史', icon: History, view: HistoryTab },
    { id: 'settings', label: '设置', icon: Settings, view: SettingsTab },
  ];
  const active = $derived(tabs.find((t) => t.id === appState.currentTab) ?? tabs[0]);

  $effect(() => {
    const mode = appState.themeMode;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () =>
      document.documentElement.classList.toggle(
        'dark',
        mode === 'dark' || (mode === 'auto' && media.matches),
      );
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  });
</script>

{#if appState.user}
  <header class="sticky top-0 z-20 border-b bg-card pt-[env(safe-area-inset-top)]">
    <div class="row mx-auto h-16 max-w-4xl px-5">
      <div class="flex items-center gap-2 text-xl font-bold tracking-tight">
        <img src="/favicon.svg" alt="" class="size-9 rounded-xl" />Airpost
      </div>
      <nav
        aria-label="主导航"
        class="fixed inset-x-0 bottom-0 flex justify-around border-t bg-card pt-1 pb-[calc(env(safe-area-inset-bottom)+4px)] sm:static sm:gap-1 sm:border-0 sm:p-0"
      >
        {#each tabs as tab}
          <Button
            variant={active === tab ? 'secondary' : 'ghost'}
            class="h-14 sm:h-10 flex-1 flex-col gap-1 px-3 text-xs aria-[current=page]:text-primary sm:flex-row sm:gap-2 sm:text-sm"
            aria-current={active === tab ? 'page' : undefined}
            onclick={() => {
              appState.currentTab = tab.id;
              window.scrollTo(0, 0);
            }}
          >
            <tab.icon class="size-5 sm:size-4" />{tab.label}
          </Button>
        {/each}
      </nav>
      <Button
        size="icon"
        variant="outline"
        onclick={() => appState.refreshData()}
        aria-label="刷新数据"
      >
        <RefreshCw />
      </Button>
    </div>
  </header>
  <main
    class="mx-auto grid max-w-2xl grid-cols-1 gap-5 px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pt-10"
  >
    <h1 class="text-2xl font-semibold">{active.label}</h1>
    {#key historyVisit}
      <active.view {appState} />
    {/key}
  </main>
{:else}
  <main class="grid min-h-dvh place-items-center px-4 py-[calc(2rem+env(safe-area-inset-top))]">
    <AuthTab {appState} />
  </main>
{/if}

{#if appState.toastOpened}
  <div role="status" class="notice row top-[calc(env(safe-area-inset-top)+4.5rem)] sm:left-auto sm:right-5 sm:translate-x-0">
    {appState.toastMessage}
    <Button
      variant="ghost"
      size="icon"
      aria-label="关闭"
      onclick={() => (appState.toastOpened = false)}
    >
      <X />
    </Button>
  </div>
{/if}

<Dialog.Root bind:open={appState.dialogOpened}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>{appState.dialogTitle}</Dialog.Title>
      <Dialog.Description class="whitespace-pre-wrap break-all">
        {appState.dialogMessage}
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      {#if appState.dialogConfirmCallback}
        <Button variant="outline" onclick={() => (appState.dialogOpened = false)}>取消</Button>
        <Button
          onclick={() => {
            appState.dialogOpened = false;
            appState.dialogConfirmCallback?.();
          }}
        >
          确认
        </Button>
      {:else}
        <Button onclick={() => (appState.dialogOpened = false)}>知道了</Button>
      {/if}
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
<PWABadge />
