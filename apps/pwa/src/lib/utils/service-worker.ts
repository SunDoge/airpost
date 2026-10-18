export async function getSWRegistration(): Promise<ServiceWorkerRegistration> {
  if (!window.isSecureContext) {
    throw new Error(
      '当前页面非安全上下文（Service Worker 要求使用 HTTPS 或 localhost/127.0.0.1 访问）。如果您正在使用局域网 IP（如 192.168.x.x）进行测试，请改用 localhost 访问，或通过配置 HTTPS 证书、使用内网穿透（如 ngrok）以及设置 Chrome flags 豁免该 IP。',
    );
  }

  if (!('serviceWorker' in navigator)) {
    throw new Error('此浏览器不支持 Service Worker');
  }

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    if (registrations.length > 0) {
      return registrations[0];
    }

    const readyPromise = navigator.serviceWorker.ready;
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), 2000),
    );
    return await Promise.race([readyPromise, timeoutPromise]);
  } catch (err: any) {
    const errMsg = err.message || '';
    if (
      err.name === 'SecurityError' ||
      errMsg.includes('insecure') ||
      errMsg.includes('SecurityError')
    ) {
      throw new Error(
        '无法激活推送服务: 浏览器安全策略限制。如果您正在使用"无痕模式/隐私窗口"，或者浏览器设置了"阻止所有 Cookie/第三方网站数据"，浏览器将禁用 Service Worker。请尝试使用普通窗口访问，并允许网站 Cookie 及本地存储。',
      );
    }

    console.warn('Service Worker ready state timed out, attempting manual registration...', err);
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', {
        type: 'module',
      });
      console.log('Manual Service Worker registration successful:', registration);
      return registration;
    } catch (regErr: any) {
      console.error('Manual Service Worker registration failed:', regErr);
      const regMsg = regErr.message || '';
      if (
        regErr.name === 'SecurityError' ||
        regMsg.includes('insecure') ||
        regMsg.includes('SecurityError')
      ) {
        throw new Error(
          '无法激活推送服务: 浏览器安全策略限制。如果您正在使用"无痕模式/隐私窗口"，或者浏览器设置了"阻止所有 Cookie/第三方网站数据"，浏览器将禁用 Service Worker。请尝试使用普通窗口访问，并允许网站 Cookie 及本地存储。',
        );
      }
      throw new Error(`无法激活推送服务: ${regErr.message || 'Service Worker 注册失败'}`);
    }
  }
}
