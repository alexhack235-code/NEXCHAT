# NEXCHAT Workspace Engineering Rules

## 1. Unbundled Root Scripts & Capacitor Plugins
- `scripts/prepare_dist.js` copies root `auth.js` directly to `dist/auth.js` without Vite bundling. Never use bare npm module specifiers (e.g., `@capacitor/...`) inside `auth.js`; access native bridges through `window.Capacitor?.Plugins` and Firebase v9.23.0 via the existing `gstatic.com` CDN imports.
- Do not mix conflicting animation engines on the same DOM container, and avoid `display: none` inline overrides on class-driven sheets (`.open`, `.is-open`).

## 2. Touch, Modal & Drag Reliability
- Class-driven sheets (`#mobileMoreSheet`, `#fabActionSheet`, `#nexGroupFarmModal`) must clear `inert`, `hidden`, `aria-hidden="true"`, and inline `display: none` synchronously when opened (`nex-mobile-audit-runtime.js` contract).
- Every `setPointerCapture` drag interaction must attach `pointercancel` and `lostpointercapture` cleanup handlers so interrupted gestures never leave pointer state locked.
- Always wrap `disabled = true` async button actions in `try / finally` recovery.

## 3. Android Signing & Native OAuth (`nexotech.nexapp`)
- `android/variables.gradle` must keep `rgcfaIncludeGoogle = true` for `@capacitor-firebase/authentication` Google Credential Manager support.
- Release builds sign against `android/keystore.properties` and `android/app/google-services.json` (`nexotech.nexapp`); never commit `keystore.properties`, keystores, or `email-config.json`.
- Test Google/GitHub native OAuth against Release-signed builds (`dist-apk/NEXCHAT-release.apk`), not unsigned debug builds.

## 4. Local-First Privacy & Email Routing
- Never turn Firebase/Supabase into permanent storage for chat history, voice notes, stickers, or call logs; keep relay items ephemeral (delete after delivery, max 7d message TTL, 24h Status TTL) and delete all local state on app uninstall.
- Transactional vs admin email routing: `nexchatlab@gmail.com` handles registration welcomes, developer badges, moderation warnings, and Reels waitlist alerts using clean full-width, glow-free `2027` templates.

## 5. Modular Feature Plugin Rule (Read Docs First)
- Before building or attaching any new chat/UI feature, ALWAYS read `README.md` (Section "Feature Plugin Architecture") alongside `src/features/registry.js` and `src/features/plugin-host.js`.
- Attach new features as standalone lazy-loaded ES modules under `src/features/<feature-name>/index.js` registered in `src/features/registry.js` and consuming `NexPluginHost` (`on`, `emit`, `register`, `mountSlot`, `api`). Never add new feature code directly into `chat.js` or `chat2.js` (and do not create a `chat3.js`).
