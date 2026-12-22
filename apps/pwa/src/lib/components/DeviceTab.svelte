<script lang="ts">
  import { Pencil, Trash2 } from '@lucide/svelte';
  import { createTopicSchema } from '@airpost/shared';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Badge } from '$lib/components/ui/badge';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { safeParse } from 'valibot';
  import { formatDate } from '../utils';
  import type { WebPushState } from '../webpush-state.svelte';

  interface Props {
    appState: WebPushState;
  }

  let { appState }: Props = $props();

  // Local form state for new topic
  let newTopicName = $state('');
  let topicTouched = $state(false);
  let editingDeviceId = $state<string | null>(null);
  let editingDeviceName = $state('');

  const deviceStatus = $derived.by(() => {
    if (appState.isRegisteredOnServer) {
      return { title: '推送已就绪', text: '此浏览器已注册，可以接收通知。', badge: '已启用' };
    }
    if (appState.subscriptionJson) {
      return { title: '等待同步', text: '本地授权已完成，请绑定到当前账户。', badge: '未同步' };
    }
    return { title: '尚未启用', text: '注册此浏览器后即可接收推送。', badge: '未注册' };
  });

  const topicValidation = $derived(safeParse(createTopicSchema, { name: newTopicName.trim() }));
  const topicError = $derived(
    topicTouched && !topicValidation.success ? (topicValidation.issues[0]?.message ?? null) : null,
  );

  async function handleCreateTopic() {
    topicTouched = true;
    if (!topicValidation.success) return;
    const cleanName = newTopicName.trim();
    const success = await appState.createTopic(cleanName);
    if (success) {
      newTopicName = '';
      topicTouched = false;
      if (!appState.selectedTopics.includes(cleanName)) {
        appState.selectedTopics = [...appState.selectedTopics, cleanName];
        if (appState.isRegisteredOnServer) {
          await appState.subscribeDevice();
        }
      }
    }
  }
</script>

<section class="panel">
  <div class="row">
    <h2>{deviceStatus.title}</h2>
    <Badge variant="secondary">{deviceStatus.badge}</Badge>
  </div>
  <p>{deviceStatus.text}</p>
  <dl class="grid grid-cols-[auto_1fr] gap-3 [&_dt]:text-muted-foreground [&_dd]:text-right">
    <dt>通知权限</dt>
    <dd>
      {appState.permission === 'granted'
        ? '已允许'
        : appState.permission === 'denied'
          ? '已拒绝，请在浏览器设置中开启'
          : '尚未授权'}
    </dd>
    <dt>设备名称</dt>
    <dd>{appState.deviceName}</dd>
    <dt>订阅主题</dt>
    <dd>{appState.selectedTopics.join(', ') || '无'}</dd>
  </dl>
  {#if appState.isRegisteredOnServer}
    <Button variant="outline" class="text-destructive" onclick={() => appState.unsubscribeDevice()}>
      注销此设备
    </Button>
  {:else}
    <Button onclick={() => appState.subscribeDevice()}>注册并允许推送</Button>
  {/if}
</section>

<section class="panel">
  <h2>主题订阅</h2>
  {#each appState.userTopics as topic}
    <div class="row">
      <label class="flex flex-1 cursor-pointer items-center gap-3 py-2">
        <Checkbox
          aria-label={topic.name}
          checked={appState.selectedTopics.includes(topic.name)}
          onCheckedChange={async (checked) => {
            appState.selectedTopics = checked
              ? [...appState.selectedTopics, topic.name]
              : appState.selectedTopics.filter((t) => t !== topic.name);
            if (appState.isRegisteredOnServer) await appState.subscribeDevice();
          }}
        />
        {topic.name}
      </label>
      {#if topic.name === 'default'}
        <Badge variant="secondary">默认</Badge>
      {:else}
        <Button
          variant="ghost"
          class="text-destructive"
          onclick={() => appState.deleteTopic(topic.name)}
        >
          删除
        </Button>
      {/if}
    </div>
  {:else}
    <p>暂无主题，创建后即可分类发送通知。</p>
  {/each}
  <form
    class="row"
    onsubmit={(e) => {
      e.preventDefault();
      handleCreateTopic();
    }}
  >
    <Input
      aria-label="新建主题"
      placeholder="如 home-assistant"
      bind:value={newTopicName}
      oninput={() => (topicTouched = true)}
    />
    <Button type="submit" variant="outline">添加主题</Button>
  </form>
  {#if topicError}<span role="alert" class="text-destructive">{topicError}</span>
  {:else}<small>仅允许字母、数字、下划线和中划线</small>{/if}
</section>

<section class="panel">
  <h2>已配对设备 · {appState.devicesList.length}</h2>
  {#each appState.devicesList as dev}
    <div class="row border-t pt-4">
      <div class="min-w-0">
        <div class="mb-1 flex flex-wrap items-center gap-2 font-medium">
          {dev.name}
          {#if dev.endpoint === appState.localEndpoint}<Badge variant="secondary">本机</Badge>{/if}
          {#if dev.e2ee_public_key}<Badge variant="outline">E2EE</Badge>{/if}
        </div>
        <small>注册于 {formatDate(dev.created_at)} · 最近活跃 {formatDate(dev.last_seen_at)}</small>
      </div>
      <div class="flex">
        <Button
          variant="ghost"
          size="icon"
          aria-label="重命名设备"
          onclick={() => {
            editingDeviceId = dev.id;
            editingDeviceName = dev.name;
          }}
        >
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="text-destructive"
          aria-label="删除设备"
          onclick={() => appState.deleteRemoteDevice(dev.id)}
        >
          <Trash2 />
        </Button>
      </div>
    </div>
    {#if editingDeviceId === dev.id}
      <div class="flex gap-2">
        <Input aria-label="设备名称" bind:value={editingDeviceName} maxlength={80} />
        <Button
          onclick={async () => {
            if (await appState.renameDevice(dev.id, editingDeviceName)) editingDeviceId = null;
          }}
        >
          保存
        </Button>
        <Button variant="outline" onclick={() => (editingDeviceId = null)}>取消</Button>
      </div>
    {/if}
  {:else}
    <p>注册当前浏览器后，它会显示在这里。</p>
  {/each}
</section>
