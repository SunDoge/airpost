<script lang="ts">
  import { AlertCircle, AlertTriangle, Bell, ExternalLink, HelpCircle, Info } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Badge } from '$lib/components/ui/badge';
  import { formatDate, getPriorityBadge } from '../utils';
  import type { WebPushState } from '../webpush-state.svelte';

  interface Props {
    appState: WebPushState;
  }

  let { appState }: Props = $props();

  // Filter states
  let searchQuery = $state('');
  let selectedTopic = $state('');
  let selectedPriority = $state('all');

  // Extract unique topics from history dynamically
  let uniqueTopics = $derived.by(() => {
    const topics = new Set<string>();
    for (const msg of appState.historyList) {
      if (msg.topic) {
        topics.add(msg.topic);
      }
    }
    return Array.from(topics).sort();
  });

  // Reactively filter history
  let filteredHistory = $derived.by(() => {
    return appState.historyList.filter((msg: any) => {
      // 1. Text Search (title or body)
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const titleMatch = (msg.title || '').toLowerCase().includes(q);
        const bodyMatch = (msg.body || '').toLowerCase().includes(q);
        const tagsMatch = (msg.tags || '').toLowerCase().includes(q);
        if (!titleMatch && !bodyMatch && !tagsMatch) {
          return false;
        }
      }

      // 2. Topic Filter
      if (selectedTopic !== '') {
        if (msg.topic !== selectedTopic) {
          return false;
        }
      }

      // 3. Priority Filter
      if (selectedPriority !== 'all') {
        if (msg.priority !== Number(selectedPriority)) {
          return false;
        }
      }

      return true;
    });
  });

  function getPriorityIcon(prio: number) {
    switch (prio) {
      case 1:
        return { icon: HelpCircle, color: 'text-slate-400', bg: 'bg-slate-500/10' };
      case 2:
        return { icon: Info, color: 'text-emerald-400', bg: 'bg-emerald-500/10' };
      case 3:
        return { icon: Bell, color: 'text-blue-400', bg: 'bg-blue-500/10' };
      case 4:
        return { icon: AlertTriangle, color: 'text-amber-400', bg: 'bg-amber-500/10' };
      case 5:
        return { icon: AlertCircle, color: 'text-red-400', bg: 'bg-red-500/10' };
      default:
        return { icon: Bell, color: 'text-blue-400', bg: 'bg-blue-500/10' };
    }
  }
</script>

<section class="panel">
  <div class="row">
    <h2>消息历史</h2>
    <small>最近 50 条 · 云端保留 30 天</small>
  </div>
  <Input
    type="search"
    aria-label="搜索历史"
    placeholder="搜索标题、正文或标签"
    bind:value={searchQuery}
  />
  <div class="grid grid-cols-2 gap-3">
    <select aria-label="主题" bind:value={selectedTopic}>
      <option value="">所有主题</option>
      {#each uniqueTopics as topic}<option value={topic}>#{topic}</option>{/each}
    </select>
    <select aria-label="优先级" bind:value={selectedPriority}>
      <option value="all">所有优先级</option>
      {#each ['最低', '低', '普通', '高', '紧急'] as label, i}<option value={String(i + 1)}>
          {i + 1} · {label}
        </option>{/each}
    </select>
  </div>
  {#each filteredHistory as msg}
    {@const meta = getPriorityIcon(msg.priority)}
    {@const Icon = meta.icon}
    <article class="flex gap-3 border-t pt-5">
      <div class="grid size-9 shrink-0 place-items-center rounded-lg {meta.bg} {meta.color}">
        <Icon size={18} />
      </div>
      <div class="min-w-0 flex-1 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" class="max-w-full whitespace-normal">#{msg.topic}</Badge>
          <Badge variant="outline">{getPriorityBadge(msg.priority).label}</Badge>
          {#if msg.encrypted}<Badge>加密</Badge>{/if}
          <small class="ml-auto">{formatDate(msg.created_at)}</small>
        </div>
        <h3 class="font-semibold">{msg.title || '通知推送'}</h3>
        <p class="whitespace-pre-wrap">{msg.body}</p>
        {#if msg.tags}
          <div class="flex flex-wrap gap-1">
            {#each msg.tags.split(',') as tag}<Badge
                variant="secondary"
                class="max-w-full whitespace-normal"
              >
                {tag.trim()}
              </Badge>{/each}
          </div>
        {/if}
        {#if msg.url && /^https?:\/\//i.test(msg.url)}
          <a
            class="block text-primary underline underline-offset-4"
            href={msg.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {msg.url}
            <ExternalLink class="inline size-3" />
          </a>
        {/if}
      </div>
    </article>
  {:else}
    <div class="space-y-3 py-7 text-center">
      <Bell class="mx-auto text-muted-foreground" />
      {#if appState.historyList.length}
        <p>没有匹配的消息</p>
        <Button
          variant="outline"
          onclick={() => {
            searchQuery = '';
            selectedTopic = '';
            selectedPriority = 'all';
          }}
        >
          清除筛选条件
        </Button>
      {:else}
        <p>暂无消息，发送通知后可在这里查看。</p>
      {/if}
    </div>
  {/each}
</section>
