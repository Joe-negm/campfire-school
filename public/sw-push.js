self.addEventListener('push', (event) => {
  let data = {
    title: 'School Notification',
    body: '',
    url: '/',
    tag: 'school-alert',
    dir: 'auto',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    schoolName: '',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch {
      try {
        data.body = event.data.text();
      } catch {
        // Ignore unparseable push payload
      }
    }
  }

  const title = data.title || data.schoolName || 'School Notification';
  const icon = data.icon || '/pwa-192x192.png';
  const badge = data.badge || icon;
  const options = {
    body: data.body || '',
    icon,
    badge,
    tag: data.tag || 'school-alert',
    dir: data.dir || 'auto',
    renotify: true,
    vibrate: [120, 60, 120],
    data: { url: data.url || '/' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const absoluteTarget = new URL(targetUrl, self.location.origin).href;
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if (targetUrl !== '/' && client.url !== absoluteTarget && 'navigate' in client) {
            return client.navigate(absoluteTarget).then(() => client.focus()).catch(() => client.focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteTarget);
      }
      return undefined;
    }),
  );
});
