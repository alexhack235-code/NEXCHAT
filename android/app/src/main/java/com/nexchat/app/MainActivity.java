package com.nexchat.app;

import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    public static final class NexEditionBridge {
        @JavascriptInterface
        public String getEdition() {
            return BuildConfig.NEXCHAT_EDITION;
        }

        @JavascriptInterface
        public int getEditionLevel() {
            return BuildConfig.NEXCHAT_EDITION_LEVEL;
        }

        @JavascriptInterface
        public boolean isGyroEnabled() {
            return BuildConfig.NEXCHAT_GYRO_ENABLED;
        }

        @JavascriptInterface
        public boolean isSuperEnabled() {
            return BuildConfig.NEXCHAT_SUPER_PRIVILEGES;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        if (webView != null) {
            // Allow AndroidManifest hardwareAccelerated window compositing without redundant offscreen FBO layer
            webView.setLayerType(View.LAYER_TYPE_NONE, null);
            webView.addJavascriptInterface(new NexEditionBridge(), "NexAndroidEdition");

            WebSettings settings = webView.getSettings();
            // Permit automated Web Audio, procedural speech, and tactical SFX playback
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            settings.setAllowFileAccess(true);
            settings.setAllowContentAccess(true);

            // Performance optimizations for low-end devices
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        }
    }
}
