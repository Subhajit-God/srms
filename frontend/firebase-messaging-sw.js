// Receives push messages while the admin page is closed. Shows only the generic text sent by the server.
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js', 'js/firebase-config.js');
if (self.FIREBASE_CONFIG) { firebase.initializeApp(self.FIREBASE_CONFIG); firebase.messaging(); }   // FCM displays notification-type messages itself
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l.length ? l[0].focus() : self.clients.openWindow('admin.html'))); });
