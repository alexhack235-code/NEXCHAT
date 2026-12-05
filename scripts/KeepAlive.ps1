# ==============================================================================
# Windows & Browser Tab Keep-Alive Utility
# Prevents Windows Sleep, Screen Timeout, Lock Screen, and Browser Tab Inactivity
# ==============================================================================

param(
    [int]$IntervalSeconds = 30,
    [switch]$NoMouseNudge = $false
)

[Console]::Title = "Windows & Tab Keep-Alive Engine"

# ------------------------------------------------------------------------------
# Win32 Native API Implementation
# ------------------------------------------------------------------------------
$cSharpCode = @"
using System;
using System.Runtime.InteropServices;

public class WinKeeper {
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint SetThreadExecutionState(uint esFlags);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);

    public const uint ES_CONTINUOUS = 0x80000000;
    public const uint ES_SYSTEM_REQUIRED = 0x00000001;
    public const uint ES_DISPLAY_REQUIRED = 0x00000002;
    public const uint ES_AWAYMODE_REQUIRED = 0x00000040;

    public static uint EnableContinuousAwake() {
        return SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED | ES_AWAYMODE_REQUIRED);
    }

    public static uint RestoreDefaultPower() {
        return SetThreadExecutionState(ES_CONTINUOUS);
    }

    public static void MicroNudge() {
        // Move 1 pixel right and back in 15ms to reset user idle timer without moving cursor
        mouse_event(0x0001, 1, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(15);
        mouse_event(0x0001, -1, 0, 0, UIntPtr.Zero);
    }
}
"@

try {
    Add-Type -TypeDefinition $cSharpCode -ErrorAction SilentlyContinue
} catch {
    # Type already loaded in session
}

# COM Shell Object for virtual key dispatch
$wscript = New-Object -ComObject Wscript.Shell

# Enable Windows OS continuous awake state
[WinKeeper]::EnableContinuousAwake() | Out-Null

$startTime = Get-Date
$pulseCount = 0

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "         WINDOWS & BROWSER TAB KEEP-ALIVE UTILITY            " -ForegroundColor White -BackgroundColor DarkBlue
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "[STATUS] Active and running" -ForegroundColor Green
Write-Host "[POWER]  Display sleep and system standby: BLOCKED" -ForegroundColor Yellow
Write-Host "[TABS]   Inactivity pulse: Active (F15 virtual key $(if (-not $NoMouseNudge) {'+ micro-nudge'} else {''}))" -ForegroundColor Yellow
Write-Host "[CYCLE]  Pulse interval: Every $IntervalSeconds seconds" -ForegroundColor Gray
Write-Host "[EXIT]   Press CTRL+C or close this window to stop anytime" -ForegroundColor Cyan
Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray
Write-Host ""

try {
    while ($true) {
        $pulseCount++
        $currentTime = Get-Date
        $elapsed = $currentTime - $startTime
        $elapsedStr = "{0:D2}h {1:D2}m {2:D2}s" -f [int]$elapsed.TotalHours, $elapsed.Minutes, $elapsed.Seconds

        # 1. Refresh OS power manager execution state
        [WinKeeper]::EnableContinuousAwake() | Out-Null

        # 2. Send harmless F15 virtual key to reset browser/application idle timers
        $wscript.SendKeys("{F15}")

        # 3. Optional micro-mouse nudge (resets hardware idle timers)
        if (-not $NoMouseNudge) {
            [WinKeeper]::MicroNudge()
        }

        # Status line display
        $timeStr = $currentTime.ToString("HH:mm:ss")
        Write-Host "[$timeStr] Pulse #$pulseCount dispatched | Uptime: $elapsedStr | Tab & Desktop Active" -ForegroundColor Green

        Start-Sleep -Seconds $IntervalSeconds
    }
}
finally {
    # Clean restoration on exit / Ctrl+C
    [WinKeeper]::RestoreDefaultPower() | Out-Null
    Write-Host ""
    Write-Host "[INFO] Keep-Alive stopped. Default Windows power settings restored." -ForegroundColor Yellow
    Write-Host ""
}
