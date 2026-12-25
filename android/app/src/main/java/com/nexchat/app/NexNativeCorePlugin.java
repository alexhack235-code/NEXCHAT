package com.nexchat.app;

import android.content.BroadcastReceiver;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.os.BatteryManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "NexNativeCore")
public class NexNativeCorePlugin extends Plugin {
    private static final boolean C_CORE_LOADED;
    private static final boolean RUST_CORE_LOADED;
    private static final String LOAD_ERROR;

    static {
        boolean cOk = false;
        boolean rOk = false;
        StringBuilder errs = new StringBuilder();
        try {
            System.loadLibrary("nexium_c_core");
            cOk = true;
        } catch (Throwable t) {
            errs.append("c_core:").append(t.getMessage()).append(";");
        }
        try {
            System.loadLibrary("nexium_rust_android");
            rOk = true;
        } catch (Throwable t) {
            errs.append("rust_core:").append(t.getMessage()).append(";");
        }
        C_CORE_LOADED = cOk;
        RUST_CORE_LOADED = rOk;
        LOAD_ERROR = errs.toString();
    }

    private ComponentCallbacks2 trimCallbacks;
    private BroadcastReceiver powerReceiver;
    private volatile String lastPowerPolicyJson = "{\"charging\":false,\"coolChargeMode\":false,\"allowMaintenance\":false,\"source\":\"init\"}";

    // C NDK + ARM64 NEON/ASM native exports (libnexium_c_core.so)
    private static native String nativeGetCCoreVersion();
    private static native boolean nativeIsNeonEnabled();
    private static native int nativeBoostThreadPriority(int niceVal);
    private static native String nativeGetCpuProfileJson();
    private static native String nativeGetKernelTelemetryJson();
    private static native int[] nativeComputeWaveformPeaksNeon(float[] samples, int barCount);
    private static native int nativeEvaluatePowerPolicyArm64(int acOnline, int batteryPct, int tempDeciC);

    // Rust NDK native exports (libnexium_rust_android.so)
    private static native String nativeGetRustCoreVersion();
    private static native String nativeSha256Hex(String input);
    private static native String nativeSealLocalEnvelope(String plaintext, String keyHex, String aad);
    private static native String nativeOpenLocalEnvelope(String packetHex, String keyHex, String aad);
    private static native int nativeJournalInit(String vaultDir);
    private static native int nativeJournalAppend(String vaultDir, String chatId, String msgId, String payloadJson, long ttlMs);
    private static native String nativeJournalReadWindowJson(String vaultDir, String chatId, int limit);
    private static native int nativeJournalDeleteMessage(String vaultDir, String chatId, String msgId);
    private static native int nativeJournalPurgeExpired(String vaultDir);
    private static native int nativeJournalWipeAll(String vaultDir);
    private static native String nativeEvaluatePowerAndMaintain(String vaultDir, int acOnline, int batteryPct, int tempDeciC);

    private String getVaultBaseDir() {
        return getContext().getFilesDir().getAbsolutePath();
    }

    private JSObject dispatchNativePowerEvaluation(Intent batteryIntent) {
        if (batteryIntent == null) {
            try {
                batteryIntent = getContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            } catch (Throwable ignored) {}
        }
        int plugged = batteryIntent != null ? batteryIntent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) : 0;
        int status = batteryIntent != null ? batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1) : -1;
        int acOnline = (plugged != 0 || status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL) ? 1 : 0;
        int level = batteryIntent != null ? batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) : -1;
        int scale = batteryIntent != null ? batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
        int pct = (level >= 0 && scale > 0) ? Math.min(100, (level * 100) / scale) : 255;
        int tempDeciC = batteryIntent != null ? batteryIntent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1) : -1;

        int asmFlags = C_CORE_LOADED ? nativeEvaluatePowerPolicyArm64(acOnline, pct, tempDeciC) : 0;
        String policyJson = RUST_CORE_LOADED
            ? nativeEvaluatePowerAndMaintain(getVaultBaseDir(), acOnline, pct, tempDeciC)
            : "{\"charging\":" + (acOnline != 0) + ",\"batteryPct\":" + pct + ",\"tempDeciC\":" + tempDeciC + ",\"coolChargeMode\":" + (((asmFlags & 6) != 0)) + ",\"allowMaintenance\":" + (((asmFlags & 8) != 0)) + ",\"source\":\"android-arm64-asm\"}";
        lastPowerPolicyJson = policyJson;
        try {
            JSObject obj = new JSObject(policyJson);
            obj.put("arm64AsmMask", asmFlags);
            return obj;
        } catch (JSONException ignored) {
            return new JSObject();
        }
    }

    @Override
    public void load() {
        super.load();
        if (RUST_CORE_LOADED) {
            try {
                nativeJournalInit(getVaultBaseDir());
                nativeJournalPurgeExpired(getVaultBaseDir());
            } catch (Throwable ignored) {}
        }

        powerReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                JSObject payload = dispatchNativePowerEvaluation(intent);
                notifyListeners("powerPolicyChange", payload, false);
            }
        };
        try {
            IntentFilter pFilter = new IntentFilter();
            pFilter.addAction(Intent.ACTION_BATTERY_CHANGED);
            pFilter.addAction(Intent.ACTION_POWER_CONNECTED);
            pFilter.addAction(Intent.ACTION_POWER_DISCONNECTED);
            Intent sticky = getContext().registerReceiver(powerReceiver, pFilter);
            dispatchNativePowerEvaluation(sticky);
        } catch (Throwable ignored) {}

        trimCallbacks = new ComponentCallbacks2() {
            @Override
            public void onTrimMemory(int level) {
                JSObject data = new JSObject();
                data.put("level", level);
                data.put("critical", level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW);
                if (C_CORE_LOADED) {
                    try {
                        data.put("telemetry", new JSObject(nativeGetKernelTelemetryJson()));
                    } catch (Throwable ignored) {}
                }
                notifyListeners("trimMemory", data, false);
            }

            @Override
            public void onConfigurationChanged(Configuration newConfig) {}

            @Override
            public void onLowMemory() {
                onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_COMPLETE);
            }
        };
        try {
            getContext().registerComponentCallbacks(trimCallbacks);
        } catch (Throwable ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        if (trimCallbacks != null) {
            try {
                getContext().unregisterComponentCallbacks(trimCallbacks);
            } catch (Throwable ignored) {}
            trimCallbacks = null;
        }
        if (powerReceiver != null) {
            try {
                getContext().unregisterReceiver(powerReceiver);
            } catch (Throwable ignored) {}
            powerReceiver = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ready", C_CORE_LOADED && RUST_CORE_LOADED);
        ret.put("cCoreLoaded", C_CORE_LOADED);
        ret.put("rustCoreLoaded", RUST_CORE_LOADED);
        ret.put("loadError", LOAD_ERROR);
        ret.put("vaultDir", getVaultBaseDir());
        if (C_CORE_LOADED) {
            ret.put("cCoreVersion", nativeGetCCoreVersion());
            ret.put("neonEnabled", nativeIsNeonEnabled());
            try {
                ret.put("telemetry", new JSObject(nativeGetKernelTelemetryJson()));
            } catch (JSONException ignored) {}
        }
        if (RUST_CORE_LOADED) {
            ret.put("rustCoreVersion", nativeGetRustCoreVersion());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getCpuProfile(PluginCall call) {
        if (!C_CORE_LOADED) {
            call.reject("C NDK core not loaded: " + LOAD_ERROR);
            return;
        }
        try {
            call.resolve(new JSObject(nativeGetCpuProfileJson()));
        } catch (Exception ex) {
            call.reject("CPU profile parse error: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void boostThreadPriority(PluginCall call) {
        if (!C_CORE_LOADED) {
            call.reject("C NDK core not loaded: " + LOAD_ERROR);
            return;
        }
        int niceVal = call.getInt("nice", -4);
        JSObject ret = new JSObject();
        ret.put("appliedNice", nativeBoostThreadPriority(niceVal));
        call.resolve(ret);
    }

    @PluginMethod
    public void getKernelTelemetry(PluginCall call) {
        if (!C_CORE_LOADED) {
            call.reject("C NDK core not loaded: " + LOAD_ERROR);
            return;
        }
        try {
            call.resolve(new JSObject(nativeGetKernelTelemetryJson()));
        } catch (Exception ex) {
            call.reject("Telemetry parse error: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void sha256Hex(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        String input = call.getString("input", "");
        JSObject ret = new JSObject();
        ret.put("hash", nativeSha256Hex(input));
        call.resolve(ret);
    }

    @PluginMethod
    public void sealLocalEnvelope(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        String plaintext = call.getString("plaintext", "");
        String keyHex = call.getString("keyHex", "");
        String aad = call.getString("aad", "nexchat-v1");
        if (keyHex.isEmpty()) {
            call.reject("keyHex is required");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("packetHex", nativeSealLocalEnvelope(plaintext, keyHex, aad));
        call.resolve(ret);
    }

    @PluginMethod
    public void openLocalEnvelope(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        String packetHex = call.getString("packetHex", "");
        String keyHex = call.getString("keyHex", "");
        String aad = call.getString("aad", "nexchat-v1");
        String out = nativeOpenLocalEnvelope(packetHex, keyHex, aad);
        if (out.startsWith("ERR:")) {
            call.reject(out);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("plaintext", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void journalAppend(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        String chatId = call.getString("chatId", "");
        String msgId = call.getString("msgId", "");
        String payloadJson = call.getString("payloadJson", "{}");
        Long ttlMsRaw = call.getLong("ttlMs", 7L * 24L * 3600L * 1000L);
        long ttlMs = ttlMsRaw != null ? ttlMsRaw : 0L;
        int ok = nativeJournalAppend(getVaultBaseDir(), chatId, msgId, payloadJson, ttlMs);
        if (ok < 0) {
            call.reject("Failed appending native journal");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void journalReadWindow(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        String chatId = call.getString("chatId", "");
        int limit = call.getInt("limit", 50);
        String jsonStr = nativeJournalReadWindowJson(getVaultBaseDir(), chatId, limit);
        try {
            JSObject ret = new JSObject();
            ret.put("items", new JSArray(jsonStr));
            call.resolve(ret);
        } catch (JSONException ex) {
            call.reject("Failed decoding journal items: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void journalDeleteMessage(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        String chatId = call.getString("chatId", "");
        String msgId = call.getString("msgId", "");
        int removed = nativeJournalDeleteMessage(getVaultBaseDir(), chatId, msgId);
        JSObject ret = new JSObject();
        ret.put("removed", removed);
        call.resolve(ret);
    }

    @PluginMethod
    public void journalPurgeExpired(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        int purged = nativeJournalPurgeExpired(getVaultBaseDir());
        JSObject ret = new JSObject();
        ret.put("purged", purged);
        call.resolve(ret);
    }

    @PluginMethod
    public void journalWipeAll(PluginCall call) {
        if (!RUST_CORE_LOADED) {
            call.reject("Rust core not loaded: " + LOAD_ERROR);
            return;
        }
        int wiped = nativeJournalWipeAll(getVaultBaseDir());
        JSObject ret = new JSObject();
        ret.put("wiped", wiped == 1);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPowerPolicy(PluginCall call) {
        call.resolve(dispatchNativePowerEvaluation(null));
    }

    @PluginMethod
    public void computeWaveformPeaksNeon(PluginCall call) {
        if (!C_CORE_LOADED) {
            call.reject("C NDK core not loaded: " + LOAD_ERROR);
            return;
        }
        JSArray arr = call.getArray("samples");
        int barCount = call.getInt("barCount", 40);
        int len = arr != null ? arr.length() : 0;
        float[] samples = new float[len];
        for (int i = 0; i < len; i++) {
            try {
                samples[i] = (float) arr.getDouble(i);
            } catch (JSONException ignored) {
                samples[i] = 0.0f;
            }
        }
        int[] bars = nativeComputeWaveformPeaksNeon(samples, barCount);
        JSArray outArr = new JSArray();
        if (bars != null) {
            for (int v : bars) outArr.put(v);
        }
        JSObject ret = new JSObject();
        ret.put("bars", outArr);
        ret.put("neonEnabled", nativeIsNeonEnabled());
        call.resolve(ret);
    }
}
