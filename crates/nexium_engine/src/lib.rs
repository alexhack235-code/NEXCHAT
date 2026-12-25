pub use nexium_abi as abi;
pub use nexium_hal_gpu as hal_gpu;
pub use nexium_input as input;
pub use nexium_layout as layout;
pub use nexium_pixel as pixel;
pub use nexium_text as text;

pub mod crypto;
pub mod desktop_host;
pub mod ffi;
pub mod journal;
pub mod physics;
pub mod power;
pub mod sticker_trie;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_aead_roundtrip() {
        let pkt = crypto::seal_hex("hello nexchat", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff", "aad1");
        let pt = crypto::open_hex(&pkt, "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff", "aad1").unwrap();
        assert_eq!(pt, "hello nexchat");
        assert!(crypto::open_hex(&pkt, "wrongkey", "aad1").is_err());
    }

    #[test]
    fn test_sticker_trie_prefix() {
        let mut trie = sticker_trie::StickerTrie::new();
        trie.insert("stk_1", "smile happy yellow", false, 2);
        trie.insert("stk_2", "smirk cool", true, 1);
        trie.insert("stk_3", "fire flame", false, 5);
        let res = trie.query_prefix("smi", 0, 15);
        assert_eq!(res, vec!["stk_2", "stk_1"]);
    }

    #[test]
    fn test_native_trie_25k_scale() {
        let mut trie = sticker_trie::StickerTrie::new();
        for i in 0..25_000u32 {
            let tag = if i % 10 == 0 {
                "smile happy yellow"
            } else if i % 7 == 0 {
                "smirk cool neon"
            } else {
                "fire hype star"
            };
            trie.insert(&format!("stk_{i}"), tag, i == 24_990, i % 40);
        }
        let page0 = trie.query_prefix("smi", 0, 20);
        assert_eq!(page0.len(), 20);
        assert_eq!(page0[0], "stk_24990");
        let page1 = trie.query_prefix("smi", 20, 15);
        assert_eq!(page1.len(), 15);
    }

    struct MockHost;
    impl desktop_host::HostBridge for MockHost {
        fn platform_name(&self) -> &'static str { "linux-native" }
        fn rust_core_version(&self) -> &'static str { "TEST-RUST" }
        fn c_core_version(&self) -> &'static str { "TEST-ASM" }
        fn audit_tag(&self) -> &'static str { "TEST" }
        fn vault_dir(&self) -> String { ".".to_string() }
        fn query_cpu_profile(&self) -> desktop_host::CpuHardwareSnapshot {
            let (tier, low) = desktop_host::classify_tier(8192, 8);
            desktop_host::CpuHardwareSnapshot {
                arch: "x86_64-linux", pid: 42, cpu_cores: 8, sse2: true, neon: false,
                aes_ni: true, avx: true, avx2: true, total_ram_mb: 8192, avail_ram_mb: 4096,
                memory_load_pct: 50, page_size_bytes: 4096, rdtsc: 99, tier, recommended_low_end: low,
            }
        }
        fn set_foreground_boost(&self, _active: bool) -> i32 { -4 }
        fn trim_working_set(&self) -> bool { true }
        fn compute_waveform_peaks(&self, _samples: &[f32], bar_count: usize) -> Vec<i32> { vec![50; bar_count.max(1)] }
        fn query_power_status(&self) -> power::PowerStatusSnapshot {
            power::PowerStatusSnapshot { charging: true, battery_pct: 80, temp_deci_c: 320, source: "mock-test" }
        }
        fn launch_app_window(&self, _url: &str, _vault_dir: &str) {}
    }

    #[test]
    fn test_desktop_host_ipc_and_sanitize() {
        assert!(desktop_host::sanitize_rel_path("/../../etc/passwd").is_none());
        assert_eq!(desktop_host::sanitize_rel_path("/index.html?v=1").unwrap().to_str(), Some("index.html"));
        let host = MockHost;
        let (st, caps) = desktop_host::handle_native_api(&host, "/__nex_native/capabilities", "{}", ".", true, false);
        assert_eq!(st, "200 OK");
        assert!(caps.contains("\"platform\":\"linux-native\""));
        let (st2, sha) = desktop_host::handle_native_api(&host, "/__nex_native/sha256", "{\"input\":\"abc\"}", ".", true, false);
        assert_eq!(st2, "200 OK");
        assert!(sha.contains("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));

        // Ensure nested keys inside payload strings don't shadow outer keys & UTF-8 emoji query > 12 bytes doesn't panic
        assert_eq!(desktop_host::extract_json_str("{\"payloadJson\":\"{\\\"id\\\":\\\"inner\\\"}\",\"id\":\"outer\"}", "id").as_deref(), Some("outer"));
        let _ = desktop_host::handle_native_api(&host, "/__nex_native/sticker-trie/clear", "{}", ".", true, false);
        let (st3, batch_res) = desktop_host::handle_native_api(
            &host,
            "/__nex_native/sticker-trie/insert-batch",
            "{\"tsv\":\"stk_1\\t1\\t9\\tsmile happy\\nstk_2\\t0\\t2\\tabcdefghijk\\uD83D\\uDE00\"}",
            ".",
            true,
            false,
        );
        assert_eq!(st3, "200 OK");
        assert!(batch_res.contains("\"inserted\":2"));
        let (st4, qry_utf8) = desktop_host::handle_native_api(
            &host,
            "/__nex_native/sticker-trie/query",
            "{\"prefix\":\"abcdefghijk😀\",\"limit\":5}",
            ".",
            true,
            false,
        );
        assert_eq!(st4, "200 OK");
        assert!(qry_utf8.starts_with("{\"ids\":"));
        let (st5, pwr) = desktop_host::handle_native_api(&host, "/__nex_native/power-status", "{}", ".", true, false);
        assert_eq!(st5, "200 OK");
        assert!(pwr.contains("\"allowMaintenance\":true"));
        assert!(pwr.contains("\"coolChargeMode\":false"));

        let (st6, px) = desktop_host::handle_native_api(&host, "/__nex_native/pixel/info", "{}", ".", true, false);
        assert_eq!(st6, "200 OK");
        assert!(px.contains("\"abiVersion\":"));
        assert!(px.contains("\"gpuBackend\":"));
        assert_eq!(ffi::nexium_abi_version(), abi::NEXIUM_ABI_VERSION);
    }

    #[test]
    fn test_power_policy_and_thermal_thresholds() {
        let hot_charging = power::evaluate_policy(true, 60, 405);
        assert!(hot_charging.cool_charge_mode);
        assert!(hot_charging.throttle_heavy_media);
        assert!(!hot_charging.allow_maintenance);
        assert_eq!(hot_charging.recommended_fps_cap, 30);

        let cool_charging = power::evaluate_policy(true, 60, 310);
        assert!(!cool_charging.cool_charge_mode);
        assert!(cool_charging.allow_maintenance);
        assert_eq!(cool_charging.recommended_fps_cap, 60);

        let low_unplugged = power::evaluate_policy(false, 15, 300);
        assert!(low_unplugged.cool_charge_mode);
        assert!(!low_unplugged.allow_maintenance);
    }
}
