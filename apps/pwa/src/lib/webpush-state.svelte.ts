import {
  decryptMessage,
  type EncryptedEnvelope,
  encryptMessage,
  fitsPushLimit,
} from '@airpost/sdk';
import { match } from 'ts-pattern';
import { type PasskeySecret, unlockLogin } from './account-keys';
import * as authApi from './api/auth';
import { setTokenRefreshHandler } from './api/client';
import * as deviceApi from './api/devices';
import * as historyApi from './api/history';
import * as invitationApi from './api/invitations';
import * as pushApi from './api/push';
import * as tokenApi from './api/tokens';
import * as topicApi from './api/topics';
import * as vapidApi from './api/vapid';
import { db, type PushNotification, rememberPushToken, setActive } from './db';
import { getDefaultDeviceName } from './device-info';
import { claimLegacyKey, ensureIdentityKey } from './e2ee';
import { loadRecentNotifications, replaceNotifications } from './history-store';
import { type BodyType, composeBody, displayBody } from './message';
import { decodeUserFromToken } from './utils/jwt';
import { urlBase64ToUint8Array } from './utils/push';
import { getSWRegistration } from './utils/service-worker';

export class WebPushState {
  keyRevision = $state(0);
  // Config state (stored in localStorage)

  // sessionToken: 登录后的短期 JWT（15min），仅用于 API 请求鉴权，不对外暴露
  sessionToken = $state(localStorage.getItem('webpush_session_token') || '');
  refreshToken = $state(localStorage.getItem('webpush_refresh_token') || '');

  deviceName = $state(localStorage.getItem('webpush_device_name') || '');
  topics = $state(localStorage.getItem('webpush_topics') || 'default');
  selectedTopics = $state<string[]>([]);

  currentTab = $state(localStorage.getItem('webpush_current_tab') || 'subscribe'); // 'subscribe' | 'send' | 'curl' | 'history'

  // Push status state
  permission = $state('default'); // 'default' | 'granted' | 'denied'
  subscriptionJson = $state<string | null>(null);
  localEndpoint = $state<string | null>(null);
  isRegisteredOnServer = $state(false);
  devicesList = $state<any[]>([]);
  historyList = $state<PushNotification[]>([]);
  historyCursor = $state<string | null>(null);
  historyLoading = $state(false);
  historyError = $state(false);
  historyQuery = $state<historyApi.HistoryQuery>({});
  private historyRequest = 0;
  apiTokensList = $state<any[]>([]);
  invitationCodesList = $state<any[]>([]);
  userTopics = $state<any[]>([]);

  // Send form state
  sendTopic = $state('default');
  sendTitle = $state('');
  sendBody = $state('');
  sendFormat = $state<BodyType>('text');
  sendSummary = $state('');
  sendLanguage = $state('');
  get draftBody() {
    try {
      return composeBody(this.sendFormat, this.sendBody, this.sendLanguage);
    } catch {
      return undefined;
    }
  }
  sendUrl = $state('');
  sendPriority = $state(3); // 1-5
  sendTags = $state('');
  // E2EE 端到端加密推送开关：开启后内容在本地加密，服务端只见密文
  sendEncrypted = $state(localStorage.getItem('webpush_send_encrypted') === '1');
  isSending = $state(false);
  sendStatus = $state({ success: false, message: '' });

  // User Authentication State
  user = $state<{ id: string | null; username: string; role: string; created_at: number } | null>(
    null,
  );
  turnstileSiteKey = $state<string | null>(null);

  // Native mobile configuration
  themeMode = $state(localStorage.getItem('airpost_color_mode') || 'auto');

  // Global Toast / Notification State
  toastOpened = $state(false);
  toastMessage = $state('');
  dialogOpened = $state(false);
  dialogTitle = $state('');
  dialogMessage = $state('');
  dialogConfirmCallback = $state<(() => void) | null>(null);

  private toastTimeout: any = null;

  // VAPID key
  vapidPublicKey = $state(localStorage.getItem('webpush_vapid_public_key') || '');

  constructor() {
    setTokenRefreshHandler({
      getRefreshToken: () => this.refreshToken,
      getSessionToken: () => this.sessionToken,
      refreshAccessToken: () => this.refreshAccessToken(),
    });

    // Watch and persist changes
    $effect(() => {
      localStorage.setItem('webpush_session_token', this.sessionToken);
    });
    $effect(() => {
      localStorage.setItem('webpush_refresh_token', this.refreshToken);
    });
    // Remove the legacy long-lived curl credential from browser storage.
    localStorage.removeItem('webpush_api_token');
    $effect(() => {
      localStorage.setItem('webpush_device_name', this.deviceName);
    });
    $effect(() => {
      localStorage.setItem('webpush_topics', this.topics);
    });
    $effect(() => {
      localStorage.setItem('webpush_current_tab', this.currentTab);
    });
    $effect(() => {
      localStorage.setItem('airpost_color_mode', this.themeMode);
    });
    $effect(() => {
      localStorage.setItem('webpush_send_encrypted', this.sendEncrypted ? '1' : '0');
    });
    // Sync selectedTopics to topics string
    $effect(() => {
      this.topics = this.selectedTopics.join(',');
    });
  }

  showToast(message: string) {
    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
    }
    this.toastMessage = message;
    this.toastOpened = true;
    this.toastTimeout = setTimeout(() => {
      this.toastOpened = false;
    }, 3000);
  }

  showDialog(title: string, message: string) {
    this.dialogTitle = title;
    this.dialogMessage = message;
    this.dialogConfirmCallback = null;
    this.dialogOpened = true;
  }

  showConfirm(title: string, message: string, onConfirm: () => void) {
    this.dialogTitle = title;
    this.dialogMessage = message;
    this.dialogConfirmCallback = onConfirm;
    this.dialogOpened = true;
  }

  // Parse JWT token on PWA client to restore session
  decodeUserFromToken(token: string) {
    this.user = decodeUserFromToken(token);
  }

  async init() {
    if (!this.deviceName.trim() || this.deviceName === 'My Mobile Browser') {
      this.deviceName = await getDefaultDeviceName();
    }

    if ('Notification' in window) {
      this.permission = Notification.permission;
    }

    // Restore selected topics array from local storage
    const savedTopics = localStorage.getItem('webpush_topics') || 'default';
    this.selectedTopics = savedTopics
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    // Restore user session from cached sessionToken if valid
    if (this.sessionToken) {
      this.decodeUserFromToken(this.sessionToken);
    }

    if (!this.user && this.refreshToken) await this.refreshAccessToken();
    await setActive(this.user?.id ?? null);
    await this.loadHistoryFromDexie();

    await this.checkLocalSubscription();
    if (this.sessionToken) {
      await this.refreshData();
    }
  }

  async refreshData() {
    await this.fetchDevices();
    await this.fetchHistory();
    if (this.user) {
      await this.fetchApiTokens();
      await this.fetchTopics();
      if (this.user?.role === 'admin') {
        await this.fetchInvitationCodes();
      }
    }
  }

  // Check if this browser already has a registration
  async checkLocalSubscription() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return;
    }
    try {
      const registration = await getSWRegistration();
      const sub = await registration.pushManager.getSubscription();
      if (sub) {
        this.subscriptionJson = JSON.stringify(sub);
        this.localEndpoint = sub.endpoint;
        this.checkServerRegistration();
      } else {
        this.subscriptionJson = null;
        this.localEndpoint = null;
        this.isRegisteredOnServer = false;
      }
    } catch (err) {
      console.error('检查本地订阅状态失败:', err);
    }
  }

  checkServerRegistration() {
    if (!this.localEndpoint || this.devicesList.length === 0) {
      this.isRegisteredOnServer = false;
      return;
    }
    this.isRegisteredOnServer = this.devicesList.some((d) => d.endpoint === this.localEndpoint);
  }

  async requestPermission() {
    if (!('Notification' in window)) {
      this.showDialog('通知失败', '此浏览器不支持桌面通知');
      return;
    }
    const result = await Notification.requestPermission();
    this.permission = result;
  }

  async subscribeDevice() {
    try {
      if (this.permission !== 'granted') {
        await this.requestPermission();
      }
      if (this.permission !== 'granted') {
        this.showDialog('提示', '⚠️ 无法注册推送：通知权限未被批准！');
        return;
      }

      const registration = await getSWRegistration();
      let sub = await registration.pushManager.getSubscription();

      if (!sub) {
        let pubKey = this.vapidPublicKey;
        if (!pubKey) {
          pubKey = await this.fetchVapidPublicKey();
        }
        if (!pubKey) {
          this.showDialog('提示', '⚠️ 无法获取 VAPID 公钥，请检查后端配置！');
          return;
        }

        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pubKey),
        });
      }

      this.subscriptionJson = JSON.stringify(sub);
      this.localEndpoint = sub.endpoint;

      const subJson = sub.toJSON();

      // 确保 E2EE 身份密钥存在并随订阅上报公钥（旧设备重新订阅即补齐密钥）
      if (!this.user?.id) return;
      const e2eePublicKey = await ensureIdentityKey(this.user.id);

      const result = await deviceApi.subscribeDevice(this.sessionToken, {
        name: this.deviceName,
        endpoint: sub.endpoint,
        subscription: {
          endpoint: sub.endpoint,
          keys: {
            p256dh: subJson.keys?.p256dh || '',
            auth: subJson.keys?.auth || '',
          },
        },
        topics: this.topics,
        e2eePublicKey,
      });

      if (result.code === 'ok') {
        this.isRegisteredOnServer = true;
        this.showToast('🎉 设备订阅注册成功！');
        await this.refreshData();
      } else {
        this.showDialog('订阅失败', `❌ 服务器端订阅失败: ${result.msg}`);
      }
    } catch (err: any) {
      console.error('订阅出错:', err);
      // 清理缓存，以保证下一次重试时重新拉取最新的公钥
      this.vapidPublicKey = '';
      localStorage.removeItem('webpush_vapid_public_key');
      this.showDialog('订阅异常', `❌ 订阅发生异常: ${err.message}`);
    }
  }

  async unsubscribeDevice() {
    if (!this.localEndpoint) return;

    this.showConfirm('注销设备', '确定要注销此设备的推送通知吗？', async () => {
      try {
        const deviceId = this.devicesList.find((d) => d.endpoint === this.localEndpoint)?.id;
        if (!deviceId) {
          this.showDialog('注销失败', '❌ 未找到本机设备记录，请刷新后重试');
          return;
        }

        const result = await deviceApi.deleteDevice(this.sessionToken, deviceId);

        if (result.code === 'ok') {
          const registration = await getSWRegistration();
          const sub = await registration.pushManager.getSubscription();
          if (sub) {
            await sub.unsubscribe();
          }

          this.subscriptionJson = null;
          this.localEndpoint = null;
          this.isRegisteredOnServer = false;

          this.showToast('👋 设备注销成功！');
          await this.refreshData();
        } else {
          this.showDialog('注销失败', `❌ 注销失败: ${result.msg}`);
        }
      } catch (err: any) {
        console.error('注销出错:', err);
        this.showDialog('注销异常', `❌ 注销发生异常: ${err.message}`);
      }
    });
  }

  async fetchDevices() {
    const uid = this.user?.id;
    if (!this.sessionToken) return;
    try {
      const result = await deviceApi.listDevices(this.sessionToken);
      if (result.code === 'ok') {
        if (!uid || this.user?.id !== uid) return;
        this.devicesList = result.data || [];
        await claimLegacyKey(uid, this.devicesList);
        this.checkServerRegistration();
        const localDevice = this.devicesList.find(
          (device) => device.endpoint === this.localEndpoint,
        );
        if (localDevice?.name === 'My Mobile Browser' && this.deviceName !== localDevice.name) {
          await this.renameDevice(localDevice.id, this.deviceName);
        }
      }
    } catch (err) {
      console.error('获取设备列表失败:', err);
    }
  }

  async renameDevice(id: string, name: string) {
    const cleanName = name.trim();
    if (!cleanName) return false;

    try {
      const result = await deviceApi.renameDevice(this.sessionToken, id, cleanName);
      if (result.code !== 'ok') {
        this.showDialog('重命名失败', result.msg);
        return false;
      }

      const device = this.devicesList.find((item) => item.id === id);
      if (device) device.name = cleanName;
      if (device?.endpoint === this.localEndpoint) this.deviceName = cleanName;
      this.showToast('设备名称已更新');
      return true;
    } catch (err: any) {
      this.showDialog('重命名失败', err.message);
      return false;
    }
  }

  async saveCurrentDeviceName() {
    const currentDevice = this.devicesList.find((item) => item.endpoint === this.localEndpoint);
    if (currentDevice && currentDevice.name !== this.deviceName.trim()) {
      await this.renameDevice(currentDevice.id, this.deviceName);
    }
  }

  deleteRemoteDevice(id: string) {
    const device = this.devicesList.find((item) => item.id === id);
    if (!device) return;

    this.showConfirm('删除设备', `确定要删除“${device.name}”吗？`, async () => {
      try {
        const result = await deviceApi.deleteDevice(this.sessionToken, id);
        if (result.code !== 'ok') {
          this.showDialog('删除失败', result.msg);
          return;
        }

        if (device.endpoint === this.localEndpoint) {
          const registration = await getSWRegistration();
          await (await registration.pushManager.getSubscription())?.unsubscribe();
          this.subscriptionJson = null;
          this.localEndpoint = null;
          this.isRegisteredOnServer = false;
        }
        this.devicesList = this.devicesList.filter((item) => item.id !== id);
        this.showToast('设备已删除');
      } catch (err: any) {
        this.showDialog('删除失败', err.message);
      }
    });
  }

  async loadHistoryFromDexie() {
    try {
      const uid = this.user?.id;
      if (!uid) return;
      const rows = await loadRecentNotifications(uid);
      if (this.user?.id === uid) this.historyList = rows;
    } catch (err) {
      console.error('Failed to load history from Dexie:', err);
    }
  }

  filterHistory(query: historyApi.HistoryQuery) {
    this.historyQuery = query;
    this.historyList = [];
    this.historyCursor = null;
    return this.fetchHistory();
  }

  async fetchHistory(more = false) {
    const uid = this.user?.id;
    if (!uid) return;
    if (!this.sessionToken) return;
    if (more && (!this.historyCursor || this.historyLoading)) return;
    const request = ++this.historyRequest;
    this.historyLoading = true;
    this.historyError = false;
    const query = { ...this.historyQuery };
    if (more && this.historyCursor) query.cursor = this.historyCursor;
    try {
      const result = await historyApi.listHistory(this.sessionToken, query);
      if (request !== this.historyRequest || this.user?.id !== uid) return;
      if (!('code' in result) || result.code !== 'ok') throw new Error('History request failed');
      // E2EE 消息在本地解密后再写入 Dexie；无法解密的保留 🔒 占位
      const rows = result.data;
      const [device, account] = await db.e2eeKeys.bulkGet([`device:${uid}`, `account:${uid}`]);
      const decrypted = await Promise.all(
        rows.map(async (row) => {
          if (!row.encrypted)
            return {
              ...row,
              raw: JSON.stringify(row),
              ...displayBody(row.body, 'summary' in row ? row.summary : undefined),
            };
          const secured = { ...row, raw: JSON.stringify(row), e2ee: true, format: 'text' };
          try {
            if (typeof row.body !== 'string') throw new Error('Invalid envelope');
            const envelope: EncryptedEnvelope = JSON.parse(row.body);
            if (envelope.v !== 2)
              return {
                ...secured,
                title: '',
                url: '',
                body: '🔒 不支持旧版加密消息',
                encrypted: 1,
              };
            const identity = envelope.key_id ? account : device;
            if (!identity || identity.keyId !== envelope.key_id)
              return {
                ...secured,
                title: '',
                url: '',
                body: envelope.key_id ? '🔒 请在设置中解锁加密消息' : '🔒 仅原设备可解密',
                encrypted: 1,
              };
            const decryptedJson = await decryptMessage(envelope, identity, row);
            const content = JSON.parse(decryptedJson);
            if (content?.body === undefined) throw new Error('Invalid message body');
            return {
              ...secured,
              decryptedJson,
              ...displayBody(content.body, content.summary),
              title: typeof content.title === 'string' ? content.title : '',
              url: typeof content.url === 'string' ? content.url : '',
              encrypted: 0,
            };
          } catch (err) {
            console.error('解密历史消息失败:', err);
            return {
              ...secured,
              title: '',
              body: '🔒 无法在此设备解密该消息',
              url: '',
              encrypted: 1,
            };
          }
        }),
      );
      if (request !== this.historyRequest || this.user?.id !== uid) return;
      this.historyList = more ? [...this.historyList, ...decrypted] : decrypted;
      this.historyCursor = result.nextCursor ?? null;
      if (!Object.keys(query).length) await replaceNotifications(uid, decrypted).catch(() => {});
    } catch (err) {
      if (request === this.historyRequest) this.historyError = true;
      console.error('获取消息历史失败:', err);
    } finally {
      if (request === this.historyRequest) this.historyLoading = false;
    }
  }

  async triggerPush() {
    const body = this.draftBody;
    if (!body) return;

    this.isSending = true;
    this.sendStatus = { success: false, message: '' };
    const topic = this.sendTopic || 'default';

    try {
      // ===== E2EE 分支：本地加密后只提交密文 =====
      if (this.sendEncrypted) {
        const devicesResult = await pushApi.listRecipientKeys(this.sessionToken, topic);
        if (devicesResult.code !== 'ok') {
          const errorMsg = (devicesResult as any).msg || '未知错误';
          this.sendStatus = { success: false, message: `❌ 获取设备列表失败: ${errorMsg}` };
          return;
        }
        const recipients = ((devicesResult.data as any[]) || [])
          .filter((d) => d.e2ee_public_key)
          .map((d) => ({ deviceId: d.id, publicKeyJwk: d.e2ee_public_key as string }));

        if (recipients.length === 0) {
          this.sendStatus = {
            success: false,
            message:
              '❌ 该主题下没有支持 E2EE 的设备。请在接收设备上重新点击“注册并允许推送”以生成加密密钥。',
          };
          return;
        }

        const meta = { topic, priority: this.sendPriority, tags: this.sendTags || '' };
        const envelope = await encryptMessage(
          JSON.stringify({
            title: this.sendTitle || '',
            body,
            summary: this.sendSummary.trim() || undefined,
            url: this.sendUrl || '',
          }),
          recipients,
          meta,
        );

        // RFC 8291 推送 body ≤ 4096 字节，发送前明确报错而不是静默失败
        if (!fitsPushLimit(envelope, meta)) {
          this.sendStatus = {
            success: false,
            message: '❌ 加密后超出 Web Push 4KB 上限，请缩短正文或标题。',
          };
          return;
        }

        const result = await pushApi.sendEncryptedPush(this.sessionToken, topic, {
          ...envelope,
          priority: this.sendPriority,
          tags: this.sendTags || undefined,
        });

        if (result.code === 'ok') {
          this.sendStatus = {
            success: true,
            message: `🔐 已端到端加密发送给 ${result.data.sent} 台设备。`,
          };
          this.sendTitle = '';
          this.sendBody = '';
          this.sendFormat = 'text';
          this.sendSummary = this.sendLanguage = '';
          this.sendUrl = '';
          this.sendTags = '';
          await this.fetchHistory();
        } else {
          this.sendStatus = { success: false, message: `❌ 发送失败: ${result.msg}` };
        }
        return;
      }

      const result = await pushApi.sendPush(this.sessionToken, topic, {
        title: this.sendTitle || undefined,
        body,
        summary: this.sendSummary.trim() || undefined,
        url: this.sendUrl || undefined,
        priority: this.sendPriority,
        tags: this.sendTags || undefined,
      });

      if (result.code === 'ok') {
        this.sendStatus = {
          success: true,
          message: `🚀 已向 ${result.data.sent} 台设备发起推送。`,
        };

        this.sendTitle = '';
        this.sendBody = '';
        this.sendFormat = 'text';
        this.sendSummary = this.sendLanguage = '';
        this.sendUrl = '';
        this.sendTags = '';
        await this.fetchHistory();
      } else {
        this.sendStatus = { success: false, message: `❌ 发送失败: ${result.msg}` };
      }
    } catch (err: any) {
      this.sendStatus = { success: false, message: `❌ 发送异常: ${err.message}` };
    } finally {
      this.isSending = false;
    }
  }

  async acceptLogin(
    session: {
      token: string;
      refreshToken: string;
      user: NonNullable<WebPushState['user']>;
    },
    passkey?: PasskeySecret,
  ) {
    await setActive(session.user.id);
    this.sessionToken = session.token;
    this.refreshToken = session.refreshToken;
    this.user = session.user;
    try {
      if (passkey) await unlockLogin(session.token, passkey);
      this.showToast('🎉 登录成功！');
    } catch {
      this.showToast('已登录，请在设置中使用恢复码解锁。');
    }
    await this.refreshData();
  }

  async login(username: string, password: string, turnstileToken?: string) {
    try {
      const result = await authApi.login(username, password, turnstileToken);
      return match(result)
        .with({ code: 'ok' }, async (res) => {
          await this.acceptLogin(res.data);
          return { success: true };
        })
        .otherwise((res) => {
          this.showDialog('登录失败', `❌ 登录失败: ${res.msg}`);
          return { success: false, error: res.msg };
        });
    } catch (err: any) {
      console.error('Login error:', err);
      this.showDialog('登录异常', `❌ 登录发生异常: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  async register(username: string, password: string, code?: string, turnstileToken?: string) {
    try {
      const result = await authApi.register(username, password, code, turnstileToken);
      return match(result)
        .with({ code: 'ok' }, async (res) => {
          await this.acceptLogin(res.data);
          return { success: true };
        })
        .otherwise((res) => {
          this.showDialog('注册失败', `❌ 注册失败: ${res.msg}`);
          return { success: false, error: res.msg };
        });
    } catch (err: any) {
      console.error('Register error:', err);
      this.showDialog('注册异常', `❌ 注册发生异常: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  logout() {
    void setActive(null);
    this.historyRequest++;
    this.historyQuery = {};
    this.historyError = this.historyLoading = false;
    this.historyCursor = null;
    this.historyList = [];
    this.devicesList = [];
    this.sessionToken = '';
    this.refreshToken = '';
    this.vapidPublicKey = '';
    localStorage.removeItem('webpush_vapid_public_key');
    this.user = null;
    this.apiTokensList = [];
    this.invitationCodesList = [];
    this.userTopics = [];
    this.showToast('👋 已退出登录！');
  }

  async fetchVapidPublicKey(): Promise<string> {
    try {
      const result = await vapidApi.getVapidPublicKey();
      if (result.code === 'ok' && result.data.publicKey) {
        this.vapidPublicKey = result.data.publicKey;
        localStorage.setItem('webpush_vapid_public_key', this.vapidPublicKey);
        return this.vapidPublicKey;
      }
    } catch (err) {
      console.error('获取 VAPID 公钥失败:', err);
    }
    return '';
  }

  async refreshAccessToken(): Promise<boolean> {
    if (!this.refreshToken) return false;
    try {
      const result = await authApi.refresh(this.refreshToken);
      if (result.code === 'ok') {
        this.sessionToken = result.data.token;
        this.refreshToken = result.data.refreshToken;
        this.decodeUserFromToken(this.sessionToken);
        console.log('🔄 Access Token refreshed successfully.');
        return true;
      } else {
        console.warn('🔄 Token refresh failed, logging out user:', result.msg);
        this.logout();
        return false;
      }
    } catch (err) {
      console.error('🔄 Token refresh error:', err);
      this.logout();
      return false;
    }
  }

  async fetchApiTokens() {
    const uid = this.user?.id;
    if (!this.sessionToken || !uid) return;
    try {
      // Only prune copies that existed before the request, including remote revocations.
      const cached = await db.pushTokens
        .where('userId')
        .equals(uid)
        .primaryKeys()
        .catch(() => []);
      const result = await tokenApi.listTokens(this.sessionToken);
      if (result.code === 'ok' && this.user?.id === uid) {
        this.apiTokensList = result.data || [];
        const active = new Set(this.apiTokensList.map((t) => t.id));
        await db.pushTokens.bulkDelete(cached.filter((id) => !active.has(id)));
      }
    } catch (err) {
      console.error('获取 API Token 列表失败:', err);
    }
  }

  async generateApiToken(name: string, topic: string | null) {
    const uid = this.user?.id;
    if (!uid) return { success: false };
    try {
      const result = await tokenApi.createToken(this.sessionToken, name, topic);
      if (result.code === 'ok') {
        const { id, token } = result.data;
        const saved = await rememberPushToken(uid, id, token).catch(() => false);
        await this.fetchApiTokens();
        if (this.user?.id !== uid) return { success: false };
        this.showToast('🎉 Token 生成成功！');
        return { success: true, token, id, saved };
      } else {
        const errorMsg = (result as any).msg || '未知错误';
        this.showDialog('生成失败', `❌ 生成 Token 失败: ${errorMsg}`);
        return { success: false, error: errorMsg };
      }
    } catch (err: any) {
      console.error('Generate token error:', err);
      this.showDialog('生成异常', `❌ 生成 Token 异常: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  async revokeApiToken(id: string) {
    this.showConfirm(
      '注销 Token',
      '确定要注销此 API Token 吗？使用该 Token 的外部集成将全部失效！',
      async () => {
        try {
          const result = await tokenApi.revokeToken(this.sessionToken, id);
          if (result.code === 'ok') {
            this.apiTokensList = this.apiTokensList.filter((t) => t.id !== id);
            this.showToast('🎉 Token 已注销！');
            await db.pushTokens
              .delete(id)
              .catch(() => this.showToast('本机副本未清除，请清除站点数据。'));
            await this.fetchApiTokens();
          } else {
            this.showDialog('注销失败', `❌ 注销失败: ${result.msg}`);
          }
        } catch (err: any) {
          console.error('Revoke token error:', err);
          this.showDialog('注销异常', `❌ 注销异常: ${err.message}`);
        }
      },
    );
  }

  async fetchInvitationCodes() {
    if (!this.sessionToken || !this.user || this.user.role !== 'admin') return;
    try {
      const result = await invitationApi.listInvitations(this.sessionToken);
      if (result.code === 'ok') {
        this.invitationCodesList = result.data || [];
      }
    } catch (err) {
      console.error('获取邀请码列表失败:', err);
    }
  }

  async generateInvitationCode() {
    try {
      const result = await invitationApi.createInvitation(this.sessionToken);
      if (result.code === 'ok') {
        await this.fetchInvitationCodes();
        this.showToast('🎉 邀请码生成成功！');
      } else {
        this.showDialog('生成失败', `❌ 生成邀请码失败: ${result.msg}`);
      }
    } catch (err: any) {
      console.error('Generate invitation code error:', err);
      this.showDialog('生成异常', `❌ 生成邀请码异常: ${err.message}`);
    }
  }

  async revokeInvitationCode(code: string) {
    this.showConfirm('废销邀请码', '确定要废销此邀请码吗？', async () => {
      try {
        const result = await invitationApi.revokeInvitation(this.sessionToken, code);
        if (result.code === 'ok') {
          this.showToast('🎉 邀请码已废销！');
          await this.fetchInvitationCodes();
        } else {
          this.showDialog('废销失败', `❌ 废销失败: ${result.msg}`);
        }
      } catch (err: any) {
        console.error('Revoke invitation code error:', err);
        this.showDialog('废销异常', `❌ 废销异常: ${err.message}`);
      }
    });
  }

  async fetchTopics() {
    if (!this.sessionToken || !this.user) return;
    try {
      const result = await topicApi.listTopics(this.sessionToken);
      if (result.code === 'ok') {
        this.userTopics = result.data || [];
        const topicNames = this.userTopics.map((topic) => topic.name);
        if (topicNames.length > 0 && !topicNames.includes(this.sendTopic)) {
          this.sendTopic = topicNames.includes('default') ? 'default' : topicNames[0];
        }
      }
    } catch (err) {
      console.error('获取主题列表失败:', err);
    }
  }

  async createTopic(name: string) {
    if (!name.trim()) return false;
    try {
      const result = await topicApi.createTopic(this.sessionToken, name);
      if (result.code === 'ok') {
        this.showToast('🎉 主题创建成功！');
        await this.fetchTopics();
        return true;
      } else {
        this.showDialog('创建失败', `❌ 创建主题失败: ${result.msg}`);
        return false;
      }
    } catch (err: any) {
      console.error('Create topic error:', err);
      this.showDialog('创建异常', `❌ 创建主题异常: ${err.message}`);
      return false;
    }
  }

  async deleteTopic(name: string) {
    if (name === 'default') {
      this.showDialog('提示', '⚠️ 无法删除默认主题 default！');
      return;
    }
    this.showConfirm(
      '删除主题',
      `删除主题 "${name}" 将让所有设备退订，并撤销绑定到该主题的推送 Token。确定删除吗？`,
      async () => {
        try {
          const result = await topicApi.deleteTopic(this.sessionToken, name);
          if (result.code === 'ok') {
            this.showToast(`🎉 主题 "${name}" 已成功删除！`);
            this.selectedTopics = this.selectedTopics.filter((t) => t !== name);
            await Promise.all([this.fetchTopics(), this.fetchApiTokens()]);
            if (this.sendTopic === name) {
              this.sendTopic = this.userTopics.some((topic) => topic.name === 'default')
                ? 'default'
                : (this.userTopics[0]?.name ?? 'default');
            }
          } else {
            this.showDialog('删除失败', `❌ 删除主题失败: ${result.msg}`);
          }
        } catch (err: any) {
          console.error('Delete topic error:', err);
          this.showDialog('删除异常', `❌ 删除主题异常: ${err.message}`);
        }
      },
    );
  }
}
