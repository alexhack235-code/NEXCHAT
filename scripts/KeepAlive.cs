using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace KeepAliveApp
{
    class Program
    {
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint SetThreadExecutionState(uint esFlags);

        [DllImport("user32.dll")]
        public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);

        [DllImport("user32.dll")]
        public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("Kernel32")]
        private static extern bool SetConsoleCtrlHandler(EventHandler handler, bool add);

        private delegate bool EventHandler(CtrlType sig);
        private static EventHandler _handler;
        private static uint _mainThreadId = 0;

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

        private const byte VK_F15 = 0x7E;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint MOUSEEVENTF_MOVE = 0x0001;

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

        private static bool Handler(CtrlType sig)
        {
            _running = false;
            RestorePower();
            return false;
        }

        private static void RestorePower()
        {
            // SetThreadExecutionState applies per-thread; clear current thread state safely
            SetThreadExecutionState(ES_CONTINUOUS);
        }

        static void Main(string[] args)
        {
            _mainThreadId = GetCurrentThreadId();
            _handler += new EventHandler(Handler);
            SetConsoleCtrlHandler(_handler, true);

            Console.CancelKeyPress += (sender, e) =>
            {
                _running = false;
                RestorePower();
            };

            AppDomain.CurrentDomain.ProcessExit += (sender, e) =>
            {
                _running = false;
                RestorePower();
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
            SafeWriteLine(ConsoleColor.Yellow, "[POWER]  Display sleep and system standby: BLOCKED");
            SafeWriteLine(ConsoleColor.Yellow, "[TABS]   Inactivity pulse: Active (VK_F15 virtual key + micro-nudge)");
            SafeWriteLine(ConsoleColor.Gray, "[CYCLE]  Pulse interval: Every " + intervalSeconds + " seconds");
            SafeWriteLine(ConsoleColor.Cyan, "[EXIT]   Press CTRL+C or close this window to stop anytime");
            SafeWriteLine(ConsoleColor.DarkGray, "------------------------------------------------------------");
            Console.WriteLine();

            // Set continuous awake state on main thread
            SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED | ES_AWAYMODE_REQUIRED);

            var monotonicWatch = System.Diagnostics.Stopwatch.StartNew();
            int pulseCount = 0;

            while (_running)
            {
                pulseCount++;
                DateTime wallNow = DateTime.Now;
                TimeSpan elapsed = monotonicWatch.Elapsed;
                string uptime = string.Format("{0:D2}h {1:D2}m {2:D2}s", (int)elapsed.TotalHours, elapsed.Minutes, elapsed.Seconds);

                // Refresh power state on main thread
                SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED | ES_AWAYMODE_REQUIRED);

                // Send F15 key down & up
                keybd_event(VK_F15, 0, 0, UIntPtr.Zero);
                Thread.Sleep(10);
                keybd_event(VK_F15, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);

                // Micro mouse nudge: 1px right and back in 15ms
                mouse_event(MOUSEEVENTF_MOVE, 1, 0, 0, UIntPtr.Zero);
                Thread.Sleep(15);
                mouse_event(MOUSEEVENTF_MOVE, -1, 0, 0, UIntPtr.Zero);

                SafeWrite(ConsoleColor.Green, "[" + wallNow.ToString("HH:mm:ss") + "] ");
                SafeWrite(ConsoleColor.White, "Pulse #" + pulseCount);
                SafeWrite(ConsoleColor.DarkGray, " | ");
                SafeWrite(ConsoleColor.Cyan, "Uptime: " + uptime);
                SafeWrite(ConsoleColor.DarkGray, " | ");
                SafeWriteLine(ConsoleColor.Green, "Tab & Desktop Active");

                // Overflow-safe interval sleep in 500ms slices
                long slices = (long)intervalSeconds * 2L;
                for (long i = 0; i < slices; i++)
                {
                    if (!_running) break;
                    Thread.Sleep(500);
                }
            }

            // Guaranteed cleanup on main thread before exiting
            if (GetCurrentThreadId() == _mainThreadId)
            {
                RestorePower();
            }
            try { Console.ResetColor(); } catch { }
        }
    }
}
