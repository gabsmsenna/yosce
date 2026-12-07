/* The build injects the cache name and the URLs of its local assets. */
const CACHE = '__CACHE_NAME__'
const ASSETS = /* __PRECACHE__ */ []

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(name => name.startsWith('easy-osce-shell-') && name !== CACHE)
      .map(name => caches.delete(name))))
    .then(() => self.clients.claim()))
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match('/index.html')))
  } else if (ASSETS.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache =>
      cache.match(url.pathname, { ignoreVary: true })).then(hit => hit ?? fetch(request)))
  }
})
