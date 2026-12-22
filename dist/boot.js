'use strict';

const assetPath = path => {
  const version = window.PAD_ASSETS?.[path];
  return version ? path + '?v=' + version : path;
};

function runScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load ' + src));
    document.head.append(script);
  });
}

async function runScriptResponse(response) {
  const url = URL.createObjectURL(await response.blob());
  try {
    await runScript(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadAssetVersions() {
  if (!/^https?:$/.test(location.protocol)) return runScript('asset-versions.js');
  const response = await fetch('asset-versions.js', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Could not load the asset versions');
  await runScriptResponse(response);
}

async function loadPadData(path) {
  const src = assetPath(path);
  if (src === path || !('caches' in window) || !/^https?:$/.test(location.protocol)) return runScript(src);
  try {
    const request = new Request(new URL(src, location.href));
    const name = 'pad-tier-data:' + new URL('.', location.href).pathname;
    const cache = await caches.open(name);
    let response = await cache.match(request);
    if (!response) {
      response = await fetch(request);
      if (!response.ok) throw new Error('Could not fetch ' + path);
      try {
        await cache.put(request, response.clone());
        const pathname = new URL(request.url).pathname;
        const old = (await cache.keys()).filter(key => key.url !== request.url && new URL(key.url).pathname === pathname);
        await Promise.all(old.map(key => cache.delete(key)));
      } catch {
        // Continue reading the response when persistent storage is unavailable.
      }
    }
    await runScriptResponse(response);
  } catch {
    await runScript(src);
  }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('media-cache.js').catch(() => {});
loadAssetVersions().catch(() => {})
  .then(() => loadPadData('assets/catalog.js')).catch(() => {})
  .then(() => runScript(assetPath('app.js')));
