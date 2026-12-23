// Keep all tenant data and scripts off the offline cache.
self.addEventListener("fetch", (event) => {
  const r = event.request;
  if (
    r.mode !== "navigate" ||
    r.method !== "GET" ||
    new URL(r.url).pathname !== "/"
  )
    return;
  event.respondWith(
    fetch(r).catch(
      () =>
        new Response(
          '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pillar offline</title><h1>Pillar is offline</h1><p>Reconnect to access your workspace.</p><a href="/">Try again</a></html>',
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
              "Content-Security-Policy": "default-src \'none\'",
            },
          },
        ),
    ),
  );
});
