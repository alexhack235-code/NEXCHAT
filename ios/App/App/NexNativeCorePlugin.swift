import Foundation
import UIKit
import Capacitor

@objc(NexNativeCorePlugin)
public class NexNativeCorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NexNativeCorePlugin"
    public let jsName = "NexNativeCore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCpuProfile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "boostThreadPriority", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getKernelTelemetry", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sha256Hex", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sealLocalEnvelope", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openLocalEnvelope", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "journalAppend", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "journalReadWindow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "journalDeleteMessage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "journalPurgeExpired", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "journalWipeAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "computeWaveformPeaksNeon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stickerTrieClear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stickerTrieInsert", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stickerTrieQuery", returnType: CAPPluginReturnPromise)
    ]

    private var memObserver: NSObjectProtocol?

    private func takeRustString(_ ptr: UnsafeMutablePointer<CChar>?) -> String {
        guard let ptr = ptr else { return "" }
        let out = String(cString: ptr)
        nexium_free_string(ptr)
        return out
    }

    private func vaultBaseDir() -> String {
        let fm = FileManager.default
        let appSup = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.temporaryDirectory
        var nexDir = appSup.appendingPathComponent("NEXCHAT", isDirectory: true)
        if !fm.fileExists(atPath: nexDir.path) {
            try? fm.createDirectory(at: nexDir, withIntermediateDirectories: true)
        }
        var rv = URLResourceValues()
        rv.isExcludedFromBackup = true
        try? nexDir.setResourceValues(rv)
        return nexDir.path
    }

    private func collectHardwareTelemetry() -> [String: Any] {
        var cores: UInt32 = 1
        var pageSize: UInt32 = 16384
        var totalRamMb: UInt64 = 0
        var availRamMb: UInt64 = 0
        var footprintKb: UInt64 = 0
        var memLoadPct: UInt32 = 0

        nex_ios_query_hardware(
            &cores,
            &pageSize,
            &totalRamMb,
            &availRamMb,
            &footprintKb,
            &memLoadPct
        )

        let tier: String
        let lowEnd: Bool
        if totalRamMb > 0 && totalRamMb <= 3200 || cores <= 4 {
            tier = "low"
            lowEnd = true
        } else if totalRamMb >= 5500 && cores >= 6 {
            tier = "flagship"
            lowEnd = false
        } else {
            tier = "mid"
            lowEnd = false
        }

        let arch: String
        #if arch(arm64)
        arch = "arm64-ios"
        #elseif arch(x86_64)
        arch = "x86_64-ios-sim"
        #else
        arch = "ios-unknown"
        #endif

        return [
            "arch": arch,
            "pid": Int(ProcessInfo.processInfo.processIdentifier),
            "cpuCores": Int(cores),
            "neon": nex_ios_is_neon_enabled() == 1,
            "totalRamMb": totalRamMb,
            "availRamMb": availRamMb,
            "appFootprintKb": footprintKb,
            "memoryLoadPct": Int(memLoadPct),
            "pageSizeBytes": Int(pageSize),
            "rdtsc": nex_ios_read_cycle_counter(),
            "tier": tier,
            "recommendedLowEnd": lowEnd
        ]
    }

    override public func load() {
        super.load()
        let vault = vaultBaseDir()
        _ = vault.withCString { nexium_journal_init($0) }
        _ = vault.withCString { nexium_journal_purge_expired($0) }
        _ = nex_ios_boost_qos(1)

        memObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didReceiveMemoryWarningNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self = self else { return }
            let vaultDir = self.vaultBaseDir()
            let purged = vaultDir.withCString { nexium_journal_purge_expired($0) }
            var data: [String: Any] = [
                "level": 80,
                "critical": true,
                "purged": Int(purged)
            ]
            data["telemetry"] = self.collectHardwareTelemetry()
            self.notifyListeners("trimMemory", data: data, retainUntilConsumed: false)
        }
    }

    deinit {
        if let obs = memObserver {
            NotificationCenter.default.removeObserver(obs)
        }
    }

    @objc func getCapabilities(_ call: CAPPluginCall) {
        let cVerPtr = nex_ios_c_core_version()
        let cVer = cVerPtr != nil ? String(cString: cVerPtr!) : "NEXIUM-IOS-ASM"
        let rVer = takeRustString(nexium_engine_version())
        call.resolve([
            "ready": true,
            "platform": "ios-native",
            "cCoreLoaded": true,
            "rustCoreLoaded": true,
            "asmLoaded": true,
            "neonEnabled": nex_ios_is_neon_enabled() == 1,
            "cCoreVersion": cVer,
            "rustCoreVersion": rVer,
            "vaultDir": vaultBaseDir(),
            "telemetry": collectHardwareTelemetry()
        ])
    }

    @objc func getCpuProfile(_ call: CAPPluginCall) {
        call.resolve(collectHardwareTelemetry())
    }

    @objc func boostThreadPriority(_ call: CAPPluginCall) {
        let nice = call.getInt("nice") ?? -4
        let applied = nex_ios_boost_qos(nice <= 0 ? 1 : 0)
        call.resolve([
            "appliedQos": Int(applied),
            "active": nice <= 0
        ])
    }

    @objc func getKernelTelemetry(_ call: CAPPluginCall) {
        call.resolve(collectHardwareTelemetry())
    }

    @objc func sha256Hex(_ call: CAPPluginCall) {
        let input = call.getString("input") ?? ""
        let hash = input.withCString { takeRustString(nexium_sha256_hex($0)) }
        call.resolve(["hash": hash])
    }

    @objc func sealLocalEnvelope(_ call: CAPPluginCall) {
        let plaintext = call.getString("plaintext") ?? ""
        let keyHex = call.getString("keyHex") ?? ""
        let aad = call.getString("aad") ?? "nexchat-v1"
        if keyHex.isEmpty {
            call.reject("keyHex is required")
            return
        }
        let pkt = plaintext.withCString { ptPtr in
            keyHex.withCString { kPtr in
                aad.withCString { aPtr in
                    takeRustString(nexium_seal_envelope(ptPtr, kPtr, aPtr))
                }
            }
        }
        call.resolve(["packetHex": pkt])
    }

    @objc func openLocalEnvelope(_ call: CAPPluginCall) {
        let pkt = call.getString("packetHex") ?? ""
        let keyHex = call.getString("keyHex") ?? ""
        let aad = call.getString("aad") ?? "nexchat-v1"
        let out = pkt.withCString { pPtr in
            keyHex.withCString { kPtr in
                aad.withCString { aPtr in
                    takeRustString(nexium_open_envelope(pPtr, kPtr, aPtr))
                }
            }
        }
        if out.hasPrefix("ERR:") {
            call.reject(out)
            return
        }
        call.resolve(["plaintext": out])
    }

    @objc func journalAppend(_ call: CAPPluginCall) {
        let vault = vaultBaseDir()
        let chatId = call.getString("chatId") ?? ""
        let msgId = call.getString("msgId") ?? ""
        let payloadJson = call.getString("payloadJson") ?? "{}"
        let ttlMs = Int64(call.getInt("ttlMs") ?? (7 * 24 * 3600 * 1000))
        let rc = vault.withCString { vPtr in
            chatId.withCString { cPtr in
                msgId.withCString { mPtr in
                    payloadJson.withCString { pPtr in
                        nexium_journal_append(vPtr, cPtr, mPtr, pPtr, ttlMs)
                    }
                }
            }
        }
        if rc < 0 {
            call.reject("Failed appending native journal")
            return
        }
        call.resolve(["ok": true])
    }

    @objc func journalReadWindow(_ call: CAPPluginCall) {
        let vault = vaultBaseDir()
        let chatId = call.getString("chatId") ?? ""
        let limit = Int32(call.getInt("limit") ?? 50)
        let jsonStr = vault.withCString { vPtr in
            chatId.withCString { cPtr in
                takeRustString(nexium_journal_read_window_json(vPtr, cPtr, limit))
            }
        }
        guard let data = jsonStr.data(using: .utf8),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [Any] else {
            call.resolve(["items": []])
            return
        }
        call.resolve(["items": arr])
    }

    @objc func journalDeleteMessage(_ call: CAPPluginCall) {
        let vault = vaultBaseDir()
        let chatId = call.getString("chatId") ?? ""
        let msgId = call.getString("msgId") ?? ""
        let removed = vault.withCString { vPtr in
            chatId.withCString { cPtr in
                msgId.withCString { mPtr in
                    nexium_journal_delete_message(vPtr, cPtr, mPtr)
                }
            }
        }
        call.resolve(["removed": Int(removed)])
    }

    @objc func journalPurgeExpired(_ call: CAPPluginCall) {
        let vault = vaultBaseDir()
        let purged = vault.withCString { nexium_journal_purge_expired($0) }
        call.resolve(["purged": Int(purged)])
    }

    @objc func journalWipeAll(_ call: CAPPluginCall) {
        let vault = vaultBaseDir()
        let wiped = vault.withCString { nexium_journal_wipe_all($0) }
        call.resolve(["wiped": wiped == 1])
    }

    @objc func computeWaveformPeaksNeon(_ call: CAPPluginCall) {
        let rawSamples = call.getArray("samples", Float.self) ?? []
        let barCount = max(1, min(256, call.getInt("barCount") ?? 40))
        var outBars = [Int32](repeating: 16, count: barCount)
        rawSamples.withUnsafeBufferPointer { sBuf in
            outBars.withUnsafeMutableBufferPointer { bBuf in
                nex_ios_compute_waveform_peaks(
                    sBuf.baseAddress,
                    Int32(sBuf.count),
                    Int32(barCount),
                    bBuf.baseAddress
                )
            }
        }
        call.resolve([
            "bars": outBars.map { Int($0) },
            "neonEnabled": nex_ios_is_neon_enabled() == 1
        ])
    }

    @objc func stickerTrieClear(_ call: CAPPluginCall) {
        nexium_sticker_trie_clear()
        call.resolve(["ok": true])
    }

    @objc func stickerTrieInsert(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        let tagsCsv = call.getString("tagsCsv") ?? ""
        let isFav: Int32 = (call.getBool("isFav") ?? false) ? 1 : 0
        let score = Int32(max(0, call.getInt("recentScore") ?? 0))
        id.withCString { idPtr in
            tagsCsv.withCString { tagsPtr in
                nexium_sticker_trie_insert(idPtr, tagsPtr, isFav, score)
            }
        }
        call.resolve(["ok": true])
    }

    @objc func stickerTrieQuery(_ call: CAPPluginCall) {
        let prefix = call.getString("prefix") ?? ""
        let offset = Int32(max(0, call.getInt("offset") ?? 0))
        let limit = Int32(max(1, call.getInt("limit") ?? 20))
        let jsonStr = prefix.withCString { pPtr in
            takeRustString(nexium_sticker_trie_query_json(pPtr, offset, limit))
        }
        guard let data = jsonStr.data(using: .utf8),
              let ids = try? JSONSerialization.jsonObject(with: data) as? [String] else {
            call.resolve(["ids": []])
            return
        }
        call.resolve(["ids": ids])
    }
}
