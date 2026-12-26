import { NexPluginHost } from './plugin-host.js';

/**
 * NEXCHAT Lazy Feature Plugin Registry
 *
 * Add all new chat features here instead of modifying chat.js or chat2.js.
 * Put each feature inside `src/features/<feature-name>/index.js` exporting
 * `init(host, context)` (and optional `open(host, context)`).
 *
 * Supported UI slots:
 *   - 'chatHeader' | 'composerAttach' | 'messageMenu' | 'updatesTab' | 'settingsSection'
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
export const FEATURE_PLUGINS = [];

let _registryBooted = false;

export function initFeatureRegistry(host = NexPluginHost) {
  if (_registryBooted) return host;
  _registryBooted = true;
  for (const manifest of FEATURE_PLUGINS) {
    host.register(manifest);
  }
  host.emit('app:pluginsReady', { count: FEATURE_PLUGINS.length });
  return host;
}
