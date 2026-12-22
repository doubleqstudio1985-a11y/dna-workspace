// Nhận thông báo đẩy. Không lưu cache để người dùng luôn thấy dữ liệu mới.
self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || "DNA workspace", { body: d.body || "", icon: "/icon-192.png", data: { url: d.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((l) => (l.length ? l[0].focus().then((c) => c.navigate(url)) : self.clients.openWindow(url))));
});
