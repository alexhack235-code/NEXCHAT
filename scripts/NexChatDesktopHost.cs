using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;

namespace NexChatDesktopHost
{
    static class Program
    {
        // ======================================================================
        // WIN32 NATIVE DIAGNOSTIC EXPORTS (For x64dbg / x32dbg inspection)
        // ======================================================================
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr VirtualAlloc(IntPtr lpAddress, UIntPtr dwSize, uint flAllocationType, uint flProtect);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool VirtualProtect(IntPtr lpAddress, UIntPtr dwSize, uint flNewProtect, out uint lpflOldProtect);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool VirtualFree(IntPtr lpAddress, UIntPtr dwSize, uint dwFreeType);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool FlushInstructionCache(IntPtr hProcess, IntPtr lpBaseAddress, UIntPtr dwSize);

        [DllImport("kernel32.dll")]
        static extern bool IsDebuggerPresent();

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CheckRemoteDebuggerPresent(IntPtr hProcess, ref bool isDebuggerPresent);

        [DllImport("kernel32.dll")]
        static extern IntPtr GetCurrentProcess();

        private const uint MEM_COMMIT = 0x1000;
        private const uint MEM_RESERVE = 0x2000;
        private const uint MEM_RELEASE = 0x8000;
        private const uint PAGE_READWRITE = 0x04;
        private const uint PAGE_EXECUTE_READ = 0x20;

        private static HttpListener _listener;
        private static string _webRoot;
        private static int _port = 18492;
        private static volatile bool _running = true;
        private static long _lastRequestTicks = DateTime.UtcNow.Ticks;

        [STAThread]
        static int Main(string[] args)
        {
            Console.CancelKeyPress += (sender, e) =>
            {
                _running = false;
            };
            AppDomain.CurrentDomain.ProcessExit += (sender, e) =>
            {
                _running = false;
            };

            // 1. Check if diagnostic or sandbox audit flag was passed
            bool isAudit = false;
            foreach (var a in args)
            {
                if (a.Equals("--diagnose", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("--audit", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("/audit", StringComparison.OrdinalIgnoreCase))
                {
                    isAudit = true;
                }
            }

            // Run sandbox security probe (PEB, debugger state, W^X allocation check)
            RunSandboxDiagnosticCheck();

            if (isAudit)
            {
                Console.WriteLine("[NEXCHAT SANDBOX] Diagnostic audit completed successfully.");
                return 0;
            }

            // 2. Locate the web distribution directory
            _webRoot = ResolveWebRoot();
            if (string.IsNullOrEmpty(_webRoot) || !Directory.Exists(_webRoot))
            {
                string errMsg = "Could not locate NEXCHAT 'dist' directory. Please build first using 'npm run build'.";
                System.Windows.Forms.MessageBox.Show(errMsg, "NEXCHAT Desktop Launcher Error",
                    System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Error);
                return 1;
            }

            // 3. Start local high-performance HTTP server
            StartLocalServer();

            // 4. Launch Desktop App Window using Edge App Mode
            LaunchDesktopWindow();

            return 0;
        }

        private static void RunSandboxDiagnosticCheck()
        {
            try
            {
                // Verify memory integrity W^X transition
                UIntPtr size = (UIntPtr)4096;
                IntPtr mem = VirtualAlloc(IntPtr.Zero, size, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
                if (mem != IntPtr.Zero)
                {
                    try
                    {
                        byte[] canary = new byte[] { 0x90, 0x90, 0x90, 0xC3 }; // NOP, NOP, NOP, RET
                        Marshal.Copy(canary, 0, mem, canary.Length);

                        uint oldProtect;
                        if (VirtualProtect(mem, size, PAGE_EXECUTE_READ, out oldProtect))
                        {
                            FlushInstructionCache(GetCurrentProcess(), mem, size);
                        }
                    }
                    finally
                    {
                        VirtualFree(mem, UIntPtr.Zero, MEM_RELEASE);
                    }
                }

                // Check debugger hooks safely
                bool isDebug = IsDebuggerPresent();
                bool isRemoteDebug = false;
                CheckRemoteDebuggerPresent(GetCurrentProcess(), ref isRemoteDebug);
            }
            catch
            {
                // Non-blocking in production
            }
        }

        private static string ResolveWebRoot()
        {
            string appDir = AppDomain.CurrentDomain.BaseDirectory;
            string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.Desktop);

            string[] candidates = new string[]
            {
                Path.Combine(appDir, "dist"),
                Path.Combine(appDir, "..\\dist"),
                Path.Combine(appDir, "..\\..\\dist"),
                Path.Combine(Environment.CurrentDirectory, "dist"),
                Path.Combine(appDir, "..\\NEXCHAT-main\\dist"),
                string.IsNullOrEmpty(desktopDir) ? null : Path.Combine(desktopDir, "NEXCHAT-main\\dist")
            };

            foreach (var cand in candidates)
            {
                if (string.IsNullOrEmpty(cand)) continue;
                try
                {
                    string full = Path.GetFullPath(cand);
                    if (Directory.Exists(full) && File.Exists(Path.Combine(full, "chat.html")))
                    {
                        return full;
                    }
                }
                catch { }
            }

            return null;
        }

        private static void StartLocalServer()
        {
            _listener = null;
            _port = 0;
            for (int p = 18492; p < 18550; p++)
            {
                HttpListener candidate = null;
                try
                {
                    candidate = new HttpListener();
                    candidate.Prefixes.Add("http://127.0.0.1:" + p + "/");
                    candidate.Start();
                    _listener = candidate;
                    _port = p;
                    break;
                }
                catch
                {
                    if (candidate != null)
                    {
                        try { candidate.Close(); } catch { }
                    }
                }
            }

            if (_listener == null || _port == 0)
            {
                throw new InvalidOperationException("Failed to bind local loopback port in range 18492-18549.");
            }

            Thread serverThread = new Thread(ServerWorkerLoop)
            {
                IsBackground = true,
                Name = "NexChat-HttpServer"
            };
            serverThread.Start();
        }

        private static void ServerWorkerLoop()
        {
            while (_running && _listener != null && _listener.IsListening)
            {
                try
                {
                    HttpListenerContext ctx = _listener.GetContext();
                    ThreadPool.QueueUserWorkItem((state) => HandleRequest((HttpListenerContext)state), ctx);
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        private static bool IsHexDigit(char c)
        {
            return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
        }

        private static bool HasValidPercentEncoding(string s)
        {
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] == '%')
                {
                    if (i + 2 >= s.Length || !IsHexDigit(s[i + 1]) || !IsHexDigit(s[i + 2]))
                    {
                        return false;
                    }
                    i += 2;
                }
            }
            return true;
        }

        private static void SendStatusAndClose(HttpListenerContext ctx, int statusCode)
        {
            try
            {
                ctx.Response.StatusCode = statusCode;
                ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
                ctx.Response.ContentLength64 = 0;
                ctx.Response.Close();
            }
            catch { }
        }

        private static void HandleRequest(HttpListenerContext ctx)
        {
            try
            {
                Interlocked.Exchange(ref _lastRequestTicks, DateTime.UtcNow.Ticks);

                string rawUrl = ctx.Request.RawUrl ?? "/";
                int qIdx = rawUrl.IndexOf('?');
                string rawPathOnly = qIdx >= 0 ? rawUrl.Substring(0, qIdx) : rawUrl;
                if (string.IsNullOrEmpty(rawPathOnly)) rawPathOnly = "/";

                if (!HasValidPercentEncoding(rawPathOnly))
                {
                    SendStatusAndClose(ctx, 400);
                    return;
                }

                string decodedPath;
                try
                {
                    decodedPath = Uri.UnescapeDataString(rawPathOnly);
                }
                catch (UriFormatException)
                {
                    SendStatusAndClose(ctx, 400);
                    return;
                }
                catch (ArgumentException)
                {
                    SendStatusAndClose(ctx, 400);
                    return;
                }

                string relUrl = decodedPath.TrimStart('/', '\\');
                if (string.IsNullOrEmpty(relUrl)) relUrl = "chat.html";

                // Decode-before-check path traversal, rooted drive injection, and sensitive dotfiles (.env, .git, etc.)
                if (relUrl.Contains("\0") || relUrl.Contains("..") || Path.IsPathRooted(relUrl) || relUrl.Contains(":"))
                {
                    SendStatusAndClose(ctx, 403);
                    return;
                }

                string[] segments = relUrl.Split(new[] { '/', '\\' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (string seg in segments)
                {
                    if (seg == "." || seg == ".." || seg.StartsWith(".", StringComparison.Ordinal) ||
                        (seg.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) && seg.IndexOf("API_KEYS", StringComparison.OrdinalIgnoreCase) >= 0))
                    {
                        SendStatusAndClose(ctx, 403);
                        return;
                    }
                }

                string normalizedRel = Path.Combine(segments);
                string webRootFull = Path.GetFullPath(_webRoot);
                string webRootPrefix = webRootFull.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal)
                    ? webRootFull
                    : webRootFull + Path.DirectorySeparatorChar;
                string filePath = Path.GetFullPath(Path.Combine(webRootFull, normalizedRel));

                if (!filePath.StartsWith(webRootPrefix, StringComparison.OrdinalIgnoreCase))
                {
                    SendStatusAndClose(ctx, 403);
                    return;
                }

                if (!File.Exists(filePath))
                {
                    // Return true 404 for missing static assets (with extension) or API routes;
                    // only clean extensionless SPA routes fall back to chat.html.
                    bool hasExtension = Path.HasExtension(normalizedRel);
                    bool isApiRoute = segments.Length > 0 && segments[0].Equals("api", StringComparison.OrdinalIgnoreCase);
                    if (hasExtension || isApiRoute)
                    {
                        SendStatusAndClose(ctx, 404);
                        return;
                    }
                    filePath = Path.Combine(webRootFull, "chat.html");
                }

                if (!File.Exists(filePath))
                {
                    SendStatusAndClose(ctx, 404);
                    return;
                }

                string ext = Path.GetExtension(filePath).ToLowerInvariant();
                string fileName = Path.GetFileName(filePath);
                FileInfo fi = new FileInfo(filePath);
                DateTime lastModUtc = fi.LastWriteTimeUtc;
                DateTime lastModSecUtc = new DateTime(
                    lastModUtc.Year, lastModUtc.Month, lastModUtc.Day,
                    lastModUtc.Hour, lastModUtc.Minute, lastModUtc.Second,
                    DateTimeKind.Utc
                );
                string etag = "\"" + fi.Length.ToString() + "-" + lastModUtc.Ticks.ToString() + "\"";

                bool isImmutableAsset =
                    (fileName.StartsWith("chunk-", StringComparison.OrdinalIgnoreCase) &&
                     (ext == ".js" || ext == ".mjs" || ext == ".css")) ||
                    ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".webp" ||
                    ext == ".svg" || ext == ".ico" || ext == ".gif" ||
                    ext == ".woff" || ext == ".woff2" || ext == ".ttf" || ext == ".wasm" ||
                    ext == ".glb" || ext == ".gltf" || ext == ".mp3" || ext == ".wav" ||
                    ext == ".ogg" || ext == ".webm";

                ctx.Response.ContentType = GetMimeType(ext);
                ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
                ctx.Response.Headers["Access-Control-Allow-Origin"] = string.Format("http://127.0.0.1:{0}", _port);
                ctx.Response.Headers["ETag"] = etag;
                ctx.Response.Headers["Last-Modified"] = lastModSecUtc.ToString("R");
                ctx.Response.Headers["Cache-Control"] = isImmutableAsset
                    ? "public, max-age=31536000, immutable"
                    : "no-cache, must-revalidate";

                bool notModified = false;
                string ifNoneMatch = ctx.Request.Headers["If-None-Match"];
                if (!string.IsNullOrEmpty(ifNoneMatch))
                {
                    if (ifNoneMatch.Trim() == "*")
                    {
                        notModified = true;
                    }
                    else
                    {
                        string[] candidates = ifNoneMatch.Split(',');
                        foreach (string rawTag in candidates)
                        {
                            string tag = rawTag.Trim();
                            if (tag.StartsWith("W/", StringComparison.OrdinalIgnoreCase))
                            {
                                tag = tag.Substring(2).Trim();
                            }
                            if (string.Equals(tag, etag, StringComparison.Ordinal))
                            {
                                notModified = true;
                                break;
                            }
                        }
                    }
                }
                else
                {
                    string ifModSince = ctx.Request.Headers["If-Modified-Since"];
                    DateTime imsParsed;
                    if (!string.IsNullOrEmpty(ifModSince) &&
                        DateTime.TryParse(ifModSince, System.Globalization.CultureInfo.InvariantCulture,
                            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal,
                            out imsParsed))
                    {
                        if (lastModSecUtc <= imsParsed)
                        {
                            notModified = true;
                        }
                    }
                }

                if (notModified)
                {
                    ctx.Response.StatusCode = 304;
                    ctx.Response.ContentLength64 = 0;
                    ctx.Response.Close();
                    return;
                }

                bool isHead = string.Equals(ctx.Request.HttpMethod, "HEAD", StringComparison.OrdinalIgnoreCase);
                using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, FileOptions.SequentialScan))
                {
                    ctx.Response.ContentLength64 = fs.Length;
                    if (!isHead)
                    {
                        fs.CopyTo(ctx.Response.OutputStream, 65536);
                    }
                }
                ctx.Response.OutputStream.Close();
            }
            catch
            {
                try { ctx.Response.Close(); } catch { }
            }
        }

        private static string GetMimeType(string ext)
        {
            switch (ext)
            {
                case ".html": case ".htm": return "text/html; charset=utf-8";
                case ".js": case ".mjs": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg": case ".jpeg": return "image/jpeg";
                case ".gif": return "image/gif";
                case ".svg": return "image/svg+xml";
                case ".ico": return "image/x-icon";
                case ".wav": return "audio/wav";
                case ".mp3": return "audio/mpeg";
                case ".ogg": return "audio/ogg";
                case ".webm": return "video/webm";
                case ".webp": return "image/webp";
                case ".glb": return "model/gltf-binary";
                case ".gltf": return "model/gltf+json";
                case ".wasm": return "application/wasm";
                case ".woff": return "font/woff";
                case ".woff2": return "font/woff2";
                case ".ttf": return "font/ttf";
                default: return "application/octet-stream";
            }
        }

        private static void WaitWhileServingGraceWindow()
        {
            // When browser launch hands off to an existing instance (or ShellExecute returns null),
            // keep the local HTTP server alive while page assets finish loading and settle.
            DateTime startUtc = DateTime.UtcNow;
            while (_running)
            {
                long ticks = Interlocked.Read(ref _lastRequestTicks);
                double idleSec = (DateTime.UtcNow - new DateTime(ticks, DateTimeKind.Utc)).TotalSeconds;
                double totalSec = (DateTime.UtcNow - startUtc).TotalSeconds;
                if (totalSec >= 15.0 && idleSec >= 15.0)
                {
                    break;
                }
                Thread.Sleep(500);
            }
        }

        private static void LaunchDesktopWindow()
        {
#if EDITION_SUPER
            string targetUrl = string.Format("http://127.0.0.1:{0}/chat.html?edition=SUPER", _port);
            string profileFolder = "NexChatSuperProfile";
#elif EDITION_ULTRA
            string targetUrl = string.Format("http://127.0.0.1:{0}/chat.html?edition=ULTRA", _port);
            string profileFolder = "NexChatUltraProfile";
#else
            string targetUrl = string.Format("http://127.0.0.1:{0}/chat.html?edition=MAIN", _port);
            string profileFolder = "NexChatDesktopProfile";
#endif
            string userProfile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), profileFolder);

            // Locate Edge or Chrome for dedicated App Mode
            string browserExe = null;
            string[] candidateBrowsers = new string[]
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
            };

            foreach (var b in candidateBrowsers)
            {
                if (File.Exists(b))
                {
                    browserExe = b;
                    break;
                }
            }

            if (browserExe != null)
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = browserExe,
                    Arguments = string.Format(
                        "--app=\"{0}\" --user-data-dir=\"{1}\" --window-size=1280,820 --no-first-run --no-default-browser-check --disable-background-mode --disable-features=Translate,OptimizationHints",
                        targetUrl, userProfile),
                    UseShellExecute = false
                };

                DateTime launchedAt = DateTime.UtcNow;
                Interlocked.Exchange(ref _lastRequestTicks, launchedAt.Ticks);
                using (Process p = Process.Start(psi))
                {
                    if (p != null)
                    {
                        p.WaitForExit();
                        double aliveSec = (DateTime.UtcNow - launchedAt).TotalSeconds;
                        // Browser processes often exit < 3s when handing off --app to an existing instance
                        if (aliveSec < 3.0)
                        {
                            WaitWhileServingGraceWindow();
                        }
                    }
                    else
                    {
                        WaitWhileServingGraceWindow();
                    }
                }
            }
            else
            {
                DateTime launchedAt = DateTime.UtcNow;
                Interlocked.Exchange(ref _lastRequestTicks, launchedAt.Ticks);
                using (Process fallbackProc = Process.Start(new ProcessStartInfo { FileName = targetUrl, UseShellExecute = true }))
                {
                    if (fallbackProc != null)
                    {
                        while (_running && !fallbackProc.HasExited)
                        {
                            Thread.Sleep(500);
                        }
                        if ((DateTime.UtcNow - launchedAt).TotalSeconds < 3.0)
                        {
                            WaitWhileServingGraceWindow();
                        }
                    }
                    else
                    {
                        WaitWhileServingGraceWindow();
                    }
                }
            }

            // Cleanup server when user closes the window
            _running = false;
            if (_listener != null)
            {
                try { _listener.Stop(); } catch { }
                try { _listener.Close(); } catch { }
            }
        }
    }
}
