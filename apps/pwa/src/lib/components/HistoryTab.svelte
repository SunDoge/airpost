<script lang="ts">
  import { Bell, ChevronDown, Copy, ExternalLink, LockKeyhole, Search, SlidersHorizontal } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import MessageDetail from './MessageDetail.svelte';
  import { Button } from './ui/button';
  import { Input } from './ui/input';
  import { Badge } from './ui/badge';
  import type { WebPushState } from '../webpush-state.svelte';
  import type { HistoryQuery } from '../api/history';

  let { appState }: { appState: WebPushState } = $props();
  const priorityNames = ['最低', '低', '普通', '高', '紧急'];
  const clock = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit',minute:'2-digit',hour12:false});
  const calendar = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric'});
  const initial = untrack(() => appState.historyQuery);
  let text = $state('');
  let topic = $state(initial.topic ?? '');
  let priority = $state(initial.priority ?? '');
  let kind = $state(initial.encrypted ?? '');
  let from = $state(localDate(initial.since));
  let to = $state(localDate(initial.until, -1));
  let expanded = $state(!!Object.keys(initial).length);
  let keyword = $derived(text.trim().toLowerCase());
  let count = $derived([topic,priority,kind,from,to].filter(Boolean).length);
  let topics = $derived([...new Set<string>([
    ...appState.userTopics.map(t=>t.name), ...appState.historyList.map(m=>m.topic),topic
  ].filter(Boolean))].sort());
  let now = $state(Date.now());
  let visible = $derived(appState.historyList.filter(m=>m.expires_at==null || m.expires_at*1000>now));
  let results = $derived(visible.filter(m => !keyword ||
    [m.topic, m.tags, m.title, m.summary, m.encrypted ? '' : m.body, m.url].some(value=>value?.toLowerCase().includes(keyword))));
  let selectedId = $state('');
  let selected = $derived(visible.find(row=>row.id===selectedId));
  let scanning = $state(false);
  let invalid = $derived(!!from && !!to && from > to);

  onMount(() => {
    return () => { scanning=false; };
  });

  // Recompute results at the next expiry or midnight, not on every clock tick.
  $effect(() => {
    const tomorrow = new Date(now);
    tomorrow.setHours(24,0,0,0);
    let next = tomorrow.getTime();
    for (const row of visible) {
      if (row.expires_at) next = Math.min(next, row.expires_at * 1000);
    }
    const timer = setTimeout(() => { now=Date.now(); }, Math.max(0,next-Date.now()));
    return () => clearTimeout(timer);
  });

  function localDate(seconds?:string, offset=0) {
    if (!seconds) return '';
    const date = new Date(Number(seconds)*1000);
    date.setDate(date.getDate()+offset);
    return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
  }

  function midnight(value:string, offset=0) {
    const date = new Date(`${value}T00:00:00`);
    date.setDate(date.getDate()+offset);
    return String(date.getTime()/1000);
  }

  function apply() {
    scanning=false;
    if (invalid) return;
    const query: HistoryQuery = {};
    if (topic) query.topic=topic;
    if (priority) query.priority=priority;
    if (kind==='0'||kind==='1') query.encrypted=kind;
    if (from) query.since=midnight(from);
    if (to) query.until=midnight(to,1);
    void appState.filterHistory(query);
  }

  function reset() {
    topic=priority=kind=from=to=text='';
    apply();
  }

  async function searchEarlier() {
    scanning=true;
    const term=keyword;
    try {
      while(scanning && term===keyword && appState.historyCursor && !appState.historyLoading) {
        await appState.fetchHistory(true);
        if(appState.historyError) break;
      }
    } finally {
      scanning=false;
    }
  }

  function day(timestamp:number) {
    const date=calendar.format(timestamp*1000);
    return date===calendar.format(now)?'今天':date;
  }

  async function copy(body:string) {
    try {
      await navigator.clipboard.writeText(body);
      appState.showToast('已复制正文');
    } catch {
      appState.showToast('复制失败，请长按正文手动复制。');
    }
  }
</script>

<section aria-label="查询历史" class="panel gap-3 p-4 sm:p-4">
  <div class="flex items-center gap-2">
    <div class="relative min-w-0 flex-1">
      <Search class="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"/>
      <Input class="h-10 pl-9" type="search" aria-label="搜索历史" placeholder="搜索消息、主题或标签" bind:value={text}/>
    </div>
    <Button class="h-10 px-3" variant={count ? 'secondary':'outline'} aria-expanded={expanded}
      onclick={()=>expanded=!expanded}><SlidersHorizontal/>筛选{count ? ' · '+count : ''}</Button>
  </div>
  {#if expanded}
    <div class="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
      <label>主题<select bind:value={topic} onchange={()=>queueMicrotask(apply)}>
        <option value="">全部主题</option>
        {#each topics as item}<option value={item}>{item}</option>{/each}
      </select></label>
      <label>优先级<select bind:value={priority} onchange={()=>queueMicrotask(apply)}>
        <option value="">所有优先级</option>
        {#each priorityNames as name,i}<option value={String(i+1)}>{name}</option>{/each}
      </select></label>
      <label class="col-span-2 sm:col-span-1">消息类型<select bind:value={kind} onchange={()=>queueMicrotask(apply)}>
        <option value="">所有消息</option><option value="0">普通消息</option><option value="1">加密消息</option>
      </select></label>
      <label>开始日期<Input type="date" bind:value={from} onchange={()=>queueMicrotask(apply)}/></label>
      <label>结束日期<Input type="date" bind:value={to} onchange={()=>queueMicrotask(apply)}/></label>
    </div>
    {#if invalid}<p class="text-destructive" role="alert">结束日期不能早于开始日期。</p>{/if}
  {/if}
  <div class="row">
    <small aria-live="polite">{keyword ? '匹配 '+results.length+' 条 · ' : ''}已加载 {visible.length} 条{appState.historyCursor ? ' · 还有更早消息' : ''}</small>
    {#if count || text}<Button variant="link" size="sm" class="h-auto p-0" onclick={reset}>清除筛选</Button>{/if}
  </div>
  {#if keyword}
    <small>关键词仅在本机搜索，未解锁的消息无法搜索正文。</small>
    {#if scanning}
      <Button variant="outline" onclick={()=>scanning=false}>停止搜索</Button>
    {:else if appState.historyCursor}
      <Button variant="outline" disabled={appState.historyLoading || invalid} onclick={searchEarlier}>搜索全部更早消息</Button>
    {/if}
  {/if}
</section>

{#if appState.historyError}
  <div class="row" role="alert">
    <p>未能加载云端历史，请检查网络。</p>
    <Button variant="outline" onclick={()=>appState.fetchHistory(!!appState.historyCursor)}>重试</Button>
  </div>
{/if}
<section class="min-w-0" aria-label="消息列表" aria-busy={appState.historyLoading}>
  {#each results as msg,i (msg.id)}
    {@const date=day(msg.created_at)}
    {#if i===0 || day(results[i-1].created_at)!==date}
      <h2 class="mb-2 flex items-center gap-3 text-sm text-muted-foreground {i?'mt-6':''}">
        {date}<span class="h-px flex-1 bg-border"></span>
      </h2>
    {/if}
    <article class="relative mb-2 hover:border-primary/60 grid min-w-0 grid-cols-[3rem_minmax(0,1fr)] gap-3 rounded-xl border bg-card px-3 py-4 [overflow-wrap:anywhere] sm:px-5">
      <button class="absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
        aria-label={`查看详情 · ${msg.title || msg.topic}`} aria-haspopup="dialog"
        onclick={()=>selectedId=msg.id}></button>
      <time class="pt-0.5 text-center font-mono text-sm font-medium text-muted-foreground"
        datetime={new Date(msg.created_at*1000).toISOString()} title={new Date(msg.created_at*1000).toLocaleString()}>
        {clock.format(msg.created_at*1000)}
      </time>
      <div class="min-w-0 space-y-2 border-l pl-3">
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span class="max-w-full font-semibold text-primary">#{msg.topic}</span>
          {#if msg.priority!==3}
            <span class={msg.priority>=4?'font-semibold text-destructive':'text-muted-foreground'}>{priorityNames[msg.priority-1]}</span>
          {/if}
          {#if msg.e2ee || msg.encrypted}
            <span class="inline-flex items-center gap-1 text-muted-foreground"><LockKeyhole class="size-3"/>{msg.encrypted?'未解锁':'端到端加密'}</span>
          {/if}
          {#if !msg.encrypted}
            <Button variant="ghost" size="icon" class="relative ml-auto -my-1.5 size-8 text-muted-foreground" aria-label="复制正文" onclick={()=>copy(msg.body)}><Copy/></Button>
          {/if}
        </div>
        {#if msg.title}<h3 class="text-base font-semibold leading-snug">{msg.title}</h3>{/if}
        <p class="line-clamp-3 whitespace-pre-wrap text-foreground">{msg.summary || msg.body}</p>
        {#if msg.tags}
          <div class="flex flex-wrap gap-1">
            {#each msg.tags.split(',').map(t=>t.trim()).filter(Boolean) as tag}
              <Badge class="max-w-full whitespace-normal" variant="secondary">{tag}</Badge>
            {/each}
          </div>
        {/if}
        {#if msg.url && /^https?:\/\//i.test(msg.url)}
          <a class="relative block text-primary underline underline-offset-4" href={msg.url} target="_blank" rel="noopener noreferrer">
            {msg.url} <ExternalLink class="inline size-3"/>
          </a>
        {/if}
      </div>
    </article>
  {:else}
    {#if !appState.historyLoading && !appState.historyError}
      <div class="space-y-3 py-7 text-center">
        <Bell class="mx-auto text-muted-foreground"/>
        <p>{keyword || count ? '已加载的消息中没有匹配项' : '暂无消息，发送通知后可在这里查看。'}</p>
      </div>
    {/if}
  {/each}
  {#if appState.historyLoading}
    <p class="py-4 text-center" role="status">正在加载历史消息…</p>
  {:else if appState.historyCursor && !appState.historyError && !scanning}
    <Button class="mt-3 w-full" variant="outline" disabled={invalid} onclick={()=>appState.fetchHistory(true)}><ChevronDown/>加载更早消息</Button>
  {/if}
</section>

{#if selected}
  <MessageDetail msg={selected} close={()=>selectedId=''}/>
{/if}
