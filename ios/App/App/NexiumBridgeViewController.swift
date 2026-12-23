import UIKit
import WebKit
import Capacitor

class NexiumBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(NexNativeCorePlugin())
        if let wv = webView {
            wv.scrollView.contentInsetAdjustmentBehavior = .automatic
            wv.allowsBackForwardNavigationGestures = false
        }
    }
}
