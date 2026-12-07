using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace KeepAliveApp
{
    class Program
    {
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint SetThreadExecutionState(uint esFlags);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("Kernel32")]
        private static extern bool SetConsoleCtrlHandler(EventHandler handler, bool add);

        private delegate bool EventHandler(CtrlType sig);
        private static EventHandler _handler;
        private static uint _mainThreadId = 0;

        private static readonly ManualResetEvent _stopEvent = new ManualResetEvent(false);
        private static readonly ManualResetEvent _cleanupDoneEvent = new ManualResetEvent(false);

        enum CtrlType
        {
            CTRL_C_EVENT = 0,
            CTRL_BREAK_EVENT = 1,
            CTRL_CLOSE_EVENT = 2,
            CTRL_LOGOFF_EVENT = 5,
            CTRL_SHUTDOWN_EVENT = 6
        }

        public const uint ES_CONTINUOUS = 0x80000000;
        public const uint ES_SYSTEM_REQUIRED = 0x00000001;
        public const uint ES_DISPLAY_REQUIRED = 0x00000002;
        public const uint ES_AWAYMODE_REQUIRED = 0x00000040;

        private static volatile bool _running = true;

        private static void SafeWriteLine(ConsoleColor color, string text, ConsoleColor? bg = null)
        {
            try
            {
                if (bg.HasValue) Console.BackgroundColor = bg.Value;
                Console.ForegroundColor = color;
            }
            catch { }
            Console.WriteLine(text);
        }

        private static void SafeWrite(ConsoleColor color, string text)
        {
            try { Console.ForegroundColor = color; } catch { }
            Console.Write(text);
        }

        private static void RequestShutdownAndWaitForOwnerCleanup(int waitMs)
        {
            _running = false;
            try { _stopEvent.Set(); } catch { }
            if (GetCurrentThreadId() != _mainThreadId && waitMs > 0)
            {
                try { _cleanupDoneEvent.WaitOne(waitMs); } catch { }
            }
        }

        private static bool Handler(CtrlType sig)
        {
            // Signal owner thread so SetThreadExecutionState(ES_CONTINUOUS) runs on _mainThreadId
            RequestShutdownAndWaitForOwnerCleanup(1500);
            return sig == CtrlType.CTRL_C_EVENT || sig == CtrlType.CTRL_BREAK_EVENT;
        }

        private static void RestorePowerOnOwnerThread()
        {
            // SetThreadExecutionState is per-thread; only the thread that asserted
            // ES_CONTINUOUS | ES_*_REQUIRED can properly clear its own state.
            if (GetCurrentThreadId() == _mainThreadId)
            {
                SetThreadExecutionState(ES_CONTINUOUS);
            }
        }

        static void Main(string[] args)
        {
            _mainThreadId = GetCurrentThreadId();
            _handler = new EventHandler(Handler);
            SetConsoleCtrlHandler(_handler, true);

            Console.CancelKeyPress += (sender, e) =>
            {
                e.Cancel = true;
                RequestShutdownAndWaitForOwnerCleanup(0);
            };

            AppDomain.CurrentDomain.ProcessExit += (sender, e) =>
            {
                RequestShutdownAndWaitForOwnerCleanup(1000);
            };

            int intervalSeconds = 30;
            int customInterval;
            if (args.Length > 0 && int.TryParse(args[0], out customInterval))
            {
                if (customInterval >= 5) intervalSeconds = Math.Min(customInterval, 86400);
            }

            try
            {
                Console.Title = "Windows & Tab Keep-Alive Engine";
            }
            catch { }

            SafeWriteLine(ConsoleColor.Cyan, "============================================================");
            SafeWriteLine(ConsoleColor.White, "         WINDOWS & BROWSER TAB KEEP-ALIVE UTILITY           ", ConsoleColor.DarkBlue);
            try { Console.ResetColor(); } catch { }
            SafeWriteLine(ConsoleColor.Cyan, "============================================================");
            SafeWriteLine(ConsoleColor.Green, "[STATUS] Active and running");
            SafeWriteLine(ConsoleColor.Yellow, "[POWER]  Display sleep and system standby: BLOCKED (SetThreadExecutionState)");
            SafeWriteLine(ConsoleColor.Gray, "[CYCLE]  Refresh interval: Every " + intervalSeconds + " seconds");
            SafeWriteLine(ConsoleColor.Cyan, "[EXIT]   Press CTRL+C or close this window to stop anytime");
            SafeWriteLine(ConsoleColor.DarkGray, "------------------------------------------------------------");
            Console.WriteLine();

            var monotonicWatch = System.Diagnostics.Stopwatch.StartNew();
            int pulseCount = 0;

            try
            {
                // Assert continuous awake state on the owner thread
                SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED | ES_AWAYMODE_REQUIRED);

                while (_running)
                {
                    pulseCount++;
                    DateTime wallNow = DateTime.Now;
                    TimeSpan elapsed = monotonicWatch.Elapsed;
                    string uptime = string.Format("{0:D2}h {1:D2}m {2:D2}s", (int)elapsed.TotalHours, elapsed.Minutes, elapsed.Seconds);

                    // Refresh power state on owner thread without injecting global foreground input
                    SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED | ES_AWAYMODE_REQUIRED);

                    SafeWrite(ConsoleColor.Green, "[" + wallNow.ToString("HH:mm:ss") + "] ");
                    SafeWrite(ConsoleColor.White, "Pulse #" + pulseCount);
                    SafeWrite(ConsoleColor.DarkGray, " | ");
                    SafeWrite(ConsoleColor.Cyan, "Uptime: " + uptime);
                    SafeWrite(ConsoleColor.DarkGray, " | ");
                    SafeWriteLine(ConsoleColor.Green, "System Awake Active");

                    if (_stopEvent.WaitOne(intervalSeconds * 1000))
                    {
                        break;
                    }
                }
            }
            finally
            {
                RestorePowerOnOwnerThread();
                try { _cleanupDoneEvent.Set(); } catch { }
                try { SetConsoleCtrlHandler(_handler, false); } catch { }
                try { Console.ResetColor(); } catch { }
            }
        }
    }
}
