importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyC682G6lxNunqEupi9RqoJ-ja4OIbzzZkI",
  authDomain: "head-count-15560.firebaseapp.com",
  projectId: "head-count-15560",
  storageBucket: "head-count-15560.firebasestorage.app",
  messagingSenderId: "900206588141",
  appId: "1:900206588141:web:7e2f8ee24cf749facfdce4"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'UN Safety Alert';
  const body = payload.notification?.body || 'Please submit your headcount status.';
  const unreadCount = Number(payload.data?.unreportedCount || 1);

  if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
    self.navigator.setAppBadge(unreadCount).catch(() => {});
  }

  return self.registration.showNotification(title, {
    body,
    icon: '/icons/un-headcount.png',
    badge: '/icons/un-headcount.png',
    data: payload.data || {}
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      return clients.openWindow('/');
    })
  );
});
