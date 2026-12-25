use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::journal;

static LAST_MAINTENANCE_EPOCH_SECS: AtomicU64 = AtomicU64::new(0);
static LAST_CHARGING_STATE: AtomicBool = AtomicBool::new(false);

const MAINTENANCE_COOLDOWN_SECS: u64 = 120;

#[derive(Clone, Copy, Debug)]
pub struct PowerStatusSnapshot {
    pub charging: bool,
    pub battery_pct: u8,     // 0..=100, 255 = unknown/AC
    pub temp_deci_c: i32,    // tenths of degree C, <0 = unavailable
    pub source: &'static str,
}

#[derive(Clone, Copy, Debug)]
pub struct PowerPolicyDecision {
    pub charging: bool,
    pub battery_pct: u8,
    pub temp_deci_c: i32,
    pub cool_charge_mode: bool,
    pub allow_maintenance: bool,
    pub throttle_heavy_media: bool,
    pub recommended_fps_cap: u32,
    pub thermal_state: &'static str,
    pub purged_entries: i32,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn evaluate_policy(charging: bool, battery_pct: u8, temp_deci_c: i32) -> PowerPolicyDecision {
    let warm_or_hot = temp_deci_c >= 380;
    let hot = temp_deci_c >= 420;
    let thermal_state = if hot {
        "hot"
    } else if warm_or_hot {
        "warm"
    } else {
        "nominal"
    };

    let low_battery = battery_pct <= 20;
    let cool_charge_mode = (charging && warm_or_hot) || (!charging && low_battery);
    let battery_ok_for_maint = battery_pct == 255 || battery_pct >= 25;
    let temp_ok_for_maint = temp_deci_c < 0 || temp_deci_c < 395;
    let allow_maintenance = charging && battery_ok_for_maint && temp_ok_for_maint;
    let throttle_heavy_media = cool_charge_mode || warm_or_hot;
    let recommended_fps_cap = if throttle_heavy_media { 30 } else { 60 };

    PowerPolicyDecision {
        charging,
        battery_pct,
        temp_deci_c,
        cool_charge_mode,
        allow_maintenance,
        throttle_heavy_media,
        recommended_fps_cap,
        thermal_state,
        purged_entries: 0,
    }
}

/// Evaluates native power/thermal policy and executes deferred plugged-in maintenance
/// (journal expiration purge) once on plug-in or every `MAINTENANCE_COOLDOWN_SECS`.
pub fn evaluate_and_maintain(
    vault_dir: &str,
    charging: bool,
    battery_pct: u8,
    temp_deci_c: i32,
) -> PowerPolicyDecision {
    let mut decision = evaluate_policy(charging, battery_pct, temp_deci_c);
    let prev_charging = LAST_CHARGING_STATE.swap(charging, Ordering::Relaxed);
    let rising_edge = charging && !prev_charging;

    if decision.allow_maintenance && !vault_dir.is_empty() {
        let now = now_secs();
        let last = LAST_MAINTENANCE_EPOCH_SECS.load(Ordering::Relaxed);
        if rising_edge || now.saturating_sub(last) >= MAINTENANCE_COOLDOWN_SECS {
            if LAST_MAINTENANCE_EPOCH_SECS
                .compare_exchange(last, now, Ordering::Relaxed, Ordering::Relaxed)
                .is_ok()
            {
                decision.purged_entries = journal::purge_expired(vault_dir);
            }
        }
    }
    decision
}

pub fn policy_to_json(d: &PowerPolicyDecision, source: &str) -> String {
    format!(
        "{{\"charging\":{},\"batteryPct\":{},\"tempDeciC\":{},\"coolChargeMode\":{},\"allowMaintenance\":{},\"throttleHeavyMedia\":{},\"recommendedFpsCap\":{},\"thermalState\":\"{}\",\"purgedEntries\":{},\"source\":\"{}\"}}",
        d.charging,
        d.battery_pct,
        d.temp_deci_c,
        d.cool_charge_mode,
        d.allow_maintenance,
        d.throttle_heavy_media,
        d.recommended_fps_cap,
        d.thermal_state,
        d.purged_entries,
        source
    )
}
