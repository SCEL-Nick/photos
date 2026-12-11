// SC Photos: keeps the app screens on the phone so it opens fast, even with weak signal.
var CACHE = 'scphotos-v8';
var FILES = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
  self.skipWaiting();
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }));
  self.clients.claim();
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  // Network first so updates show up; fall back to the saved copy with no signal.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (r) {
    var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); return r;
  }).catch(function () { return caches.match(e.request); }));
});

// Android: send waiting photos in the background when signal returns,
// even if the app is closed. (iPhones send them next time the app opens.)
var API = 'https://script.google.com/macros/s/AKfycbz7eJkH9JxGsBU5AzgSMip7JEKRxXXx8gsLOWNqCqAC4JLNeAlntTXJ-ZUBRpbTHCtm/exec';
function openDb() {
  return new Promise(function (ok, bad) {
    var r = indexedDB.open('scphotos', 1);
    r.onupgradeneeded = function () { r.result.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = function () { ok(r.result); };
    r.onerror = function () { bad(r.error); };
  });
}
function allItems(d) {
  return new Promise(function (ok) {
    var q = d.transaction('outbox').objectStore('outbox').getAll();
    q.onsuccess = function () { ok(q.result || []); }; q.onerror = function () { ok([]); };
  });
}
function delItem(d, id) {
  return new Promise(function (ok) {
    var tx = d.transaction('outbox', 'readwrite'); tx.objectStore('outbox').delete(id);
    tx.oncomplete = ok; tx.onerror = ok;
  });
}
function sendAll() {
  return openDb().then(function (d) {
    return allItems(d).then(function (items) {
      return items.reduce(function (p, item) {
        return p.then(function () {
          return fetch(API, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(item.type === 'note'
              ? { action: 'saveNote', uid: item.uid, pin: item.pin, jobId: item.jobId, note: item.note || '' }
              : { action: 'uploadPhoto', uid: item.uid, pin: item.pin, jobId: item.jobId, dataUrl: item.dataUrl, note: item.note || '' }) })
            .then(function (r) { return r.json(); })
            .then(function (res) {
              if (res.ok || /PIN|not allowed|Empty note/i.test(res.error || '')) return delItem(d, item.id);
              throw new Error(res.error);
            });
        });
      }, Promise.resolve());
    });
  });
}
self.addEventListener('sync', function (e) {
  if (e.tag === 'scphotos-upload') e.waitUntil(sendAll());
});
