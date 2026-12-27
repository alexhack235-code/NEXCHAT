import { NexPluginHost } from './plugin-host.js';

/**
 * NEXCHAT Lazy Feature Plugin Registry
 *
 * Add all new chat features here instead of modifying chat.js or chat2.js.
 * Put each feature inside `src/features/<feature-name>/index.js` exporting
 * `init(host, context)` (and optional `open(host, context)`).
 *
 * Supported UI slots:
 *   - 'chatHeader' | 'composerAttach' | 'messageMenu' | 'updatesTab' | 'settingsSection' | 'runtimePerf'
 *
 * Example descriptor:
 *   {
 *     id: 'my-new-feature',
 *     slot: 'composerAttach',
 *     label: 'My Feature',
 *     order: 50,
 *     load: () => import('./my-new-feature/index.js')
 *   }
 */
export const FEATURE_PLUGINS = [
  {
    id: 'nexium-fps-boost',
    slot: 'runtimePerf',
    label: 'Nexium Engine FPS & Scroll Pacer',
    order: 10,
    autoBootAfterPaint: true,
    load: () => import('./nexium-fps-boost/index.js')
  }
];

let _registryBooted = false;

function _schedulePostPaintBoot(host) {
  const autoEntries = FEATURE_PLUGINS.filter((m) => m && m.autoBootAfterPaint && m.id);
  if (!autoEntries.length) return;
  const run = () => {
    for (const entry of autoEntries) {
      Promise.resolve(host.load(entry.id)).catch(() => {});
    }
  };
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 1500 });
  } else if (typeof setTimeout === 'function') {
    setTimeout(run, 180);
  }
}

export function initFeatureRegistry(host = NexPluginHost) {
  if (_registryBooted) return host;
  _registryBooted = true;
  for (const manifest of FEATURE_PLUGINS) {
    host.register(manifest);
  }
  host.emit('app:pluginsReady', { count: FEATURE_PLUGINS.length });
  _schedulePostPaintBoot(host);
  return host;
}
