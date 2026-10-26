<script lang="ts">
import { Pencil, Trash2 } from '@lucide/svelte';
import { createTopicSchema } from '@webpush-worker/shared';
import {
  Badge,
  BlockTitle,
  Button,
  Checkbox,
  List,
  ListButton,
  ListInput,
  ListItem,
} from 'konsta/svelte';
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

<!-- ================= 1. LOCAL DEVICE STATUS ================= -->
<BlockTitle>本机推送控制台</BlockTitle>
<List strong inset>
  <ListItem title={deviceStatus.title} text={deviceStatus.text}>
    {#snippet after()}
      <Badge>{deviceStatus.badge}</Badge>
    {/snippet}
  </ListItem>
  <ListItem title="通知权限" after={appState.permission.toUpperCase()} />
  <ListItem title="设备名称" after={appState.deviceName} />
  <ListItem title="订阅主题" after={appState.selectedTopics.length > 0 ? appState.selectedTopics.join(', ') : '无'} />
  {#if appState.isRegisteredOnServer}
    <ListButton
      onclick={() => appState.unsubscribeDevice()}
      colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}
    >注销此设备</ListButton>
  {:else}
    <ListButton onclick={() => appState.subscribeDevice()}>注册并允许推送</ListButton>
  {/if}
</List>

<!-- ================= 2. TOPICS SUBSCRIPTION & MANAGEMENT ================= -->
<BlockTitle>主题订阅</BlockTitle>
<List strong inset>
  {#if appState.userTopics.length > 0}
    {#each appState.userTopics as topic}
      <ListItem title={topic.name}>
          {#snippet media()}
            <Checkbox
              checked={appState.selectedTopics.includes(topic.name)}
              onchange={async (e) => {
                const input = e.currentTarget as unknown as HTMLInputElement;
                if (input.checked) {
                  if (!appState.selectedTopics.includes(topic.name)) {
                    appState.selectedTopics = [...appState.selectedTopics, topic.name];
                  }
                } else {
                  appState.selectedTopics = appState.selectedTopics.filter(t => t !== topic.name);
                }
                // 如果设备已经在云端注册，自动同步到服务器
                if (appState.isRegisteredOnServer) {
                  await appState.subscribeDevice();
                }
              }}
            />
          {/snippet}
          {#snippet after()}
            <div class="flex items-center gap-2">
              {#if topic.name === 'default'}
                <Badge colors={{ bg: 'bg-indigo-500/10 text-indigo-400' }} class="text-2xs border border-indigo-500/20">
                  默认
                </Badge>
              {:else}
                <Button
                  small
                  clear
                  onclick={() => appState.deleteTopic(topic.name)}
                  colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}
                >
                  删除
                </Button>
              {/if}
            </div>
          {/snippet}
      </ListItem>
    {/each}
  {:else}
    <ListItem title="暂无推送主题" text="创建一个主题后即可分类发送通知。" />
  {/if}
  <ListInput
    label="新建主题"
    type="text"
    placeholder="如 home-assistant"
    bind:value={newTopicName}
    error={topicError ?? undefined}
    info="仅允许字母、数字、下划线和中划线"
    clearButton={newTopicName.length > 0}
    onClear={() => { newTopicName = ''; topicTouched = false; }}
    oninput={() => { topicTouched = true; }}
    onkeydown={(e) => { if (e.key === 'Enter') handleCreateTopic(); }}
  />
  <ListButton onclick={handleCreateTopic}>添加主题</ListButton>
</List>

<!-- ================= 3. PAIRED DEVICES LIST ================= -->
<BlockTitle>云端已配对设备 ({appState.devicesList.length})</BlockTitle>
{#if appState.devicesList.length === 0}
  <List strong inset>
    <ListItem title="暂无已配对设备" text="注册当前浏览器后，它会显示在这里。" />
  </List>
{:else}
  <List strong inset>
    {#each appState.devicesList as dev}
      {@const isSelf = dev.endpoint === appState.localEndpoint}
      <ListItem
        title={dev.name}
        text={`注册: ${formatDate(dev.created_at)} · 最近活跃: ${formatDate(dev.last_seen_at)}`}
      >
        {#snippet after()}
          <div class="flex items-center gap-1">
            {#if dev.e2ee_public_key}
              <Badge colors={{ bg: 'bg-emerald-500/10 text-emerald-400' }} class="text-2xs border border-emerald-500/20" title="已生成端到端加密密钥">🔒 E2EE</Badge>
            {/if}
            {#if isSelf}<span class="text-xs text-slate-400">本机</span>{/if}
            <Button small clear aria-label="重命名设备" onclick={() => { editingDeviceId = dev.id; editingDeviceName = dev.name; }}><Pencil size="16" /></Button>
            <Button small clear aria-label="删除设备" onclick={() => appState.deleteRemoteDevice(dev.id)} colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}><Trash2 size="16" /></Button>
          </div>
        {/snippet}
      </ListItem>
      {#if editingDeviceId === dev.id}
        <div class="flex gap-2 px-4 pb-3">
          <input class="min-w-0 flex-1 rounded border border-slate-300 bg-transparent px-2 py-1" bind:value={editingDeviceName} maxlength="80" />
          <Button small onclick={async () => { if (await appState.renameDevice(dev.id, editingDeviceName)) editingDeviceId = null; }}>保存</Button>
          <Button small outline onclick={() => editingDeviceId = null}>取消</Button>
        </div>
      {/if}
    {/each}
  </List>
{/if}
