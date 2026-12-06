let deferredPrompt;
let installPromptShown = false;
window.nexchatInstallReady = false;

window.addEventListener('beforeinstallprompt', (e) => {
  console.log('beforeinstallprompt event fired');
  e.preventDefault();
  deferredPrompt = e;
  window.nexchatInstallReady = true;
  console.log('Deferred prompt saved, showing install prompt');
  showInstallPrompt();
});

window.addEventListener('appinstalled', () => {
  console.log('NEXCHAT installed as PWA successfully');
  deferredPrompt = null;
  removeInstallPrompt();
  localStorage.removeItem('nexchat_install_dismissed');
  localStorage.setItem('nexchat_installed', 'true');
});

window.addEventListener('load', () => {
  if (window.navigator.standalone === true) {
    console.log('App is running in standalone mode (already installed)');
    localStorage.setItem('nexchat_installed', 'true');
  }
});

function showInstallPrompt() {
  const dismissedTime = localStorage.getItem('nexchat_install_dismissed_time');
  if (dismissedTime && Date.now() - parseInt(dismissedTime) < 86400000) {
    console.log('Install prompt dismissed recently, waiting...');
    return;
  }
  
  if (installPromptShown) return;
  
  const banner = document.createElement('div');
  banner.id = 'pwa-install-banner';
  banner.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    background: linear-gradient(135deg, #00ff66 0%, #00cc52 100%);
    color: #0a0f1a;
    padding: 16px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    z-index: 10000;
    box-shadow: 0 4px 12px rgba(0, 255, 102, 0.3);
    font-weight: 600;
    font-size: 14px;
  `;
  
  const message = document.createElement('span');
  message.innerHTML = '<img src="/favicons/favicon.ico" style="width:18px;height:18px;vertical-align:middle;margin-right:8px;" /> Install NEXCHAT as an app for faster access & offline support';
  
  const buttonContainer = document.createElement('div');
  buttonContainer.style.cssText = 'display: flex; gap: 10px;';
  
  const installBtn = document.createElement('button');
  installBtn.textContent = 'Install';
  installBtn.style.cssText = `
    background: #0a0f1a;
    color: #00ff66;
    border: none;
    padding: 8px 16px;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    font-size: 14px;
    transition: all 0.3s ease;
  `;
  installBtn.onmouseover = () => installBtn.style.transform = 'scale(1.05)';
  installBtn.onmouseout = () => installBtn.style.transform = 'scale(1)';
  installBtn.onclick = handleInstall;
  
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '×';
  closeBtn.style.cssText = `
    background: transparent;
    color: #0a0f1a;
    border: none;
    font-size: 20px;
    cursor: pointer;
    padding: 0 5px;
    transition: all 0.3s ease;
  `;
  closeBtn.onmouseover = () => closeBtn.style.opacity = '0.7';
  closeBtn.onmouseout = () => closeBtn.style.opacity = '1';
  closeBtn.onclick = dismissInstall;
  
  buttonContainer.appendChild(installBtn);
  buttonContainer.appendChild(closeBtn);
  
  banner.appendChild(message);
  banner.appendChild(buttonContainer);
  document.body.insertBefore(banner, document.body.firstChild);
  
  if (document.body.firstElementChild) {
    document.body.firstElementChild.style.marginTop = '60px';
  }
  
  installPromptShown = true;
}

async function handleInstall() {
  if (!deferredPrompt) {
    console.warn('No deferred prompt available');
    alert('Install prompt is not ready yet. Please refresh the page or use your browser menu to add NEXCHAT to your home screen.');
    return;
  }
  
  console.log('Showing install prompt');
  deferredPrompt.prompt();
  const result = await deferredPrompt.userChoice;
  
  if (result.outcome === 'accepted') {
    console.log('User accepted install prompt');
    localStorage.removeItem('nexchat_install_dismissed_time');
  } else {
    console.log('User dismissed install prompt');
  }
  
  deferredPrompt = null;
  window.nexchatInstallReady = false;
  removeInstallPrompt();
}

function openAppInstallModal() {
  const modal = document.getElementById('nexAppInstallModal');
  if (!modal) {
    if (deferredPrompt) return handleInstall();
    return;
  }
  modal.style.display = 'flex';
  const directBox = document.getElementById('pwaDirectInstallBox');
  if (directBox) {
    directBox.style.display = deferredPrompt ? 'block' : 'none';
  }
}

function promptInstallNexchat() {
  if (deferredPrompt) {
    return handleInstall();
  }
  openAppInstallModal();
}

window.openAppInstallModal = openAppInstallModal;
window.promptInstallNexchat = promptInstallNexchat;

function setupAppInstallModalListeners() {
  const modal = document.getElementById('nexAppInstallModal');
  if (!modal || modal.dataset.bound) return;
  modal.dataset.bound = 'true';

  const closeBtn = document.getElementById('closeAppInstallModalBtn');
  const dismissBtn = document.getElementById('btnDismissAppInstallModal');
  const execBtn = document.getElementById('btnExecutePwaInstall');

  const hide = () => { modal.style.display = 'none'; };
  if (closeBtn) closeBtn.onclick = hide;
  if (dismissBtn) dismissBtn.onclick = hide;
  modal.onclick = (e) => { if (e.target === modal) hide(); };

  if (execBtn) {
    execBtn.onclick = () => {
      hide();
      handleInstall();
    };
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupAppInstallModalListeners);
} else {
  setupAppInstallModalListeners();
}

function dismissInstall() {
  const dismissTime = Date.now();
  localStorage.setItem('nexchat_install_dismissed_time', dismissTime.toString());
  removeInstallPrompt();
  installPromptShown = false;
  console.log('Install prompt dismissed, will show again after 24 hours');
}

function removeInstallPrompt() {
  const banner = document.getElementById('pwa-install-banner');
  if (banner) {
    banner.style.animation = 'slideUp 0.3s ease';
    setTimeout(() => banner.remove(), 300);
  }
  const firstElement = document.body.firstElementChild;
  if (firstElement && firstElement.style.marginTop) {
    firstElement.style.marginTop = '0';
  }
}

let __nexReloadingForDeploy = false;
let __nexLastVersionCheck = 0;

async function forcePurgeCachesAndReload(newBuildId) {
  if (__nexReloadingForDeploy) return;
  try {
    if (newBuildId && sessionStorage.getItem('nex_reloaded_for_build') === newBuildId) {
      return;
    }
    __nexReloadingForDeploy = true;
    if (newBuildId) {
      sessionStorage.setItem('nex_reloaded_for_build', newBuildId);
      localStorage.setItem('nex_deployed_build_id', newBuildId);
    }
  } catch (_) {
    __nexReloadingForDeploy = true;
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k).catch(() => {})));
    }
  } catch (_) {}

  window.location.reload();
}

async function checkDeployedBuildVersion(force = false) {
  const now = Date.now();
  if (!force && now - __nexLastVersionCheck < 20000) return;
  __nexLastVersionCheck = now;

  try {
    const resp = await fetch(`/version.json?t=${now}`, { cache: 'no-store' });
    if (!resp.ok) return;
    const data = await resp.json().catch(() => null);
    const serverBuildId = data && data.buildId;
    if (!serverBuildId) return;

    const inlineBuildId = typeof window !== 'undefined' ? window.__NEX_BUILD_ID__ : '';
    const isStampedInline = Boolean(inlineBuildId && !String(inlineBuildId).includes('__NEX_BUILD_ID'));
    let prevStored = '';
    try { prevStored = localStorage.getItem('nex_deployed_build_id') || ''; } catch (_) {}

    if (isStampedInline && inlineBuildId !== serverBuildId) {
      await forcePurgeCachesAndReload(serverBuildId);
      return;
    }

    if (prevStored && prevStored !== serverBuildId) {
      await forcePurgeCachesAndReload(serverBuildId);
      return;
    }

    try { localStorage.setItem('nex_deployed_build_id', serverBuildId); } catch (_) {}
  } catch (_) {}
}

if ('serviceWorker' in navigator) {
  const startedWithController = Boolean(navigator.serviceWorker.controller);
  let controllerTransitionCount = 0;

  const getCurrentInlineBuildId = () => {
    const id = typeof window !== 'undefined' ? window.__NEX_BUILD_ID__ : '';
    return id && !String(id).includes('__NEX_BUILD_ID') ? String(id) : '';
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    controllerTransitionCount++;
    // Ignore initial Service Worker claim when the page loaded without a controller;
    // only reload when replacing an existing controller with a newer worker.
    if (startedWithController || controllerTransitionCount > 1) {
      checkDeployedBuildVersion(true);
    }
  });

  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SW_ACTIVATED') {
      const rawVersion = String(event.data.version || '');
      const swVersion = rawVersion.replace(/^nexchat-/, '');
      const inlineBuildId = getCurrentInlineBuildId();
      if (swVersion && inlineBuildId && swVersion !== inlineBuildId) {
        forcePurgeCachesAndReload(swVersion);
      } else if (startedWithController && rawVersion && !inlineBuildId) {
        forcePurgeCachesAndReload(rawVersion);
      }
    }
  });

  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(reg => {
      reg.update().catch(() => {});
      setInterval(() => {
        if (document.visibilityState === 'visible') {
          reg.update().catch(() => {});
          checkDeployedBuildVersion(false);
        }
      }, 5 * 60 * 1000);
    })
    .catch(err => {
      console.warn('[NEXCHAT PWA] Service Worker registration failed:', err);
    });
}

if (typeof window !== 'undefined') {
  checkDeployedBuildVersion(true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkDeployedBuildVersion(false);
    }
  });
}
