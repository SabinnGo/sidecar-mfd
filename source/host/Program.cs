// Sidecar MFD for Windows: starts the Sidecar server (built-in), sits in the tray, opens the
// page in the browser, and shows touch windows that never take focus away from the game.
// Unofficial fan tool. Not made or endorsed by Cloud Imperium Games.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SidecarMFD
{
    static class Program
    {
        public const int Port = 8090;
        public const string Name = "Sidecar MFD";
        public static string DataDir, CacheDir, LogPath;
        static Process server;
        static IntPtr job;

        [STAThread]
        static void Main(string[] args)
        {
            ApplicationConfiguration.Initialize();
            // After an update or a go-back, the old copy is still closing: wait for it.
            bool restarted = Array.Exists(args, a => a == "--after-update");
            using var mutex = new Mutex(false, "SidecarMFD.SingleInstance");
            bool owned;
            try { owned = mutex.WaitOne(restarted ? 30000 : 0); } catch (AbandonedMutexException) { owned = true; }
            if (!owned)
            {
                // Already running: just show the page.
                OpenInBrowser();
                return;
            }
            try
            {
                SetupFolders();
                if (restarted) WaitForPortFree(20);
                StartServer();
            }
            catch (Exception e)
            {
                MessageBox.Show(Name + " couldn't start:\n\n" + e.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                StopServer();
                return;
            }
            var app = new TrayApp(restarted);
            Application.ApplicationExit += (_, _) => StopServer();
            Application.Run(app);
            StopServer();
        }

        public static readonly Version AppVersion = typeof(Program).Assembly.GetName().Version ?? new Version(0, 0, 0);
        public static string VersionText => AppVersion.Major + "." + AppVersion.Minor + "." + Math.Max(0, AppVersion.Build);

        static void WaitForPortFree(int seconds)
        {
            var until = DateTime.Now.AddSeconds(seconds);
            while (DateTime.Now < until)
            {
                try { var l = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Any, Port); l.Start(); l.Stop(); return; }
                catch { Thread.Sleep(300); }
            }
        }

        static void SetupFolders()
        {
            CacheDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SidecarMFD");
            Directory.CreateDirectory(CacheDir);
            // Layouts and linked devices live next to the .exe, if that folder is writable.
            DataDir = Path.GetDirectoryName(Environment.ProcessPath);
            try { var t = Path.Combine(DataDir, ".sidecar-write-test"); File.WriteAllText(t, "x"); File.Delete(t); }
            catch { DataDir = CacheDir; }
            LogPath = Path.Combine(DataDir, "sidecar.log");
        }

        // The server is a Node.js program packed into this .exe. Unpack it once per version.
        static string ExtractServer()
        {
            using var res = typeof(Program).Assembly.GetManifestResourceStream("server.exe.gz") ?? throw new Exception("The built-in server is missing from this .exe.");
            using var ms = new MemoryStream();
            res.CopyTo(ms);
            var hash = Convert.ToHexString(SHA256.HashData(ms.ToArray()))[..12].ToLowerInvariant();
            var path = Path.Combine(CacheDir, "sidecar-server-" + hash + ".exe");
            if (!File.Exists(path))
            {
                foreach (var old in Directory.GetFiles(CacheDir, "sidecar-server-*.exe")) { try { File.Delete(old); } catch { } }
                ms.Position = 0;
                var tmp = path + ".tmp";
                using (var gz = new GZipStream(ms, CompressionMode.Decompress))
                using (var f = File.Create(tmp)) gz.CopyTo(f);
                File.Move(tmp, path, true);
            }
            return path;
        }

        static void StartServer()
        {
            var exe = ExtractServer();
            var psi = new ProcessStartInfo(exe)
            {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                WorkingDirectory = DataDir,
            };
            psi.ArgumentList.Add("--no-browser");
            psi.ArgumentList.Add("--port"); psi.ArgumentList.Add(Port.ToString());
            psi.ArgumentList.Add("--data-dir"); psi.ArgumentList.Add(DataDir);
            var log = new StreamWriter(new FileStream(LogPath, FileMode.Create, FileAccess.Write, FileShare.ReadWrite)) { AutoFlush = true };
            var lastError = "";
            server = new Process { StartInfo = psi, EnableRaisingEvents = true };
            server.OutputDataReceived += (_, e) => { if (e.Data != null) lock (log) log.WriteLine(e.Data); };
            server.ErrorDataReceived += (_, e) => { if (e.Data != null) { lock (log) log.WriteLine(e.Data); if (e.Data.Contains("ERROR")) lastError = e.Data; } };
            server.Start();
            server.BeginOutputReadLine();
            server.BeginErrorReadLine();
            // Close the server with us, even if this app crashes.
            job = CreateJobObject(IntPtr.Zero, null);
            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            int len = Marshal.SizeOf(info);
            IntPtr p = Marshal.AllocHGlobal(len);
            Marshal.StructureToPtr(info, p, false);
            SetInformationJobObject(job, 9, p, (uint)len);
            Marshal.FreeHGlobal(p);
            AssignProcessToJobObject(job, server.Handle);

            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(1) };
            var until = DateTime.Now.AddSeconds(20);
            while (DateTime.Now < until)
            {
                if (server.HasExited)
                {
                    Thread.Sleep(200);
                    throw new Exception((lastError.Length > 0 ? lastError.Replace("ERROR:", "").Trim() : "The Sidecar server stopped.") + "\n\nDetails are in " + LogPath);
                }
                try { var r = http.GetAsync("http://127.0.0.1:" + Port + "/api/check").Result; if ((int)r.StatusCode < 500) return; } catch { }
                Thread.Sleep(250);
            }
            throw new Exception("The Sidecar server didn't start in time. Details are in " + LogPath);
        }

        public static bool ServerRunning => server != null && !server.HasExited;

        public static void StopServer()
        {
            try { if (server != null && !server.HasExited) server.Kill(true); } catch { }
            if (job != IntPtr.Zero) { CloseHandle(job); job = IntPtr.Zero; }
        }

        public static void OpenInBrowser()
        {
            try { Process.Start(new ProcessStartInfo("http://localhost:" + Port + "/") { UseShellExecute = true }); } catch { }
        }

        [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string name);
        [DllImport("kernel32")] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint len);
        [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_BASIC_LIMIT_INFORMATION { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass, SchedulingClass; }
        [StructLayout(LayoutKind.Sequential)]
        struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION { public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo; public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
    }

    // Where each touch window sits, and which ones were open, kept between runs.
    class WindowInfo
    {
        public int X { get; set; } = -1;
        public int Y { get; set; } = -1;
        public int W { get; set; } = 1280;
        public int H { get; set; } = 760;
        public bool FullScreen { get; set; }
        public bool OnTop { get; set; }
        public bool Open { get; set; }
        public string Name { get; set; } = "Touch window";
    }
    class HostSettings
    {
        public bool OpenBrowserAtStart { get; set; } = true;
        public bool CheckForUpdates { get; set; } = true;
        public string NotifiedVersion { get; set; } = "";
        public Dictionary<string, WindowInfo> Windows { get; set; } = new();
        static string FilePath => Path.Combine(Program.DataDir, "sidecar-windows.json");
        public static HostSettings Load()
        {
            try { return JsonSerializer.Deserialize<HostSettings>(File.ReadAllText(FilePath)) ?? new HostSettings(); }
            catch { return new HostSettings(); }
        }
        public void Save()
        {
            try { File.WriteAllText(FilePath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true })); } catch { }
        }
    }

    // The tray icon, the link to the server, and the touch windows.
    class TrayApp : ApplicationContext
    {
        readonly HostSettings cfg = HostSettings.Load();
        readonly Dictionary<string, PanelForm> panels = new();
        readonly NotifyIcon tray;
        readonly Control ui = new();  // to run things on the UI thread
        readonly CancellationTokenSource stop = new();
        ClientWebSocket ws;
        bool quitting;
        Task<CoreWebView2Environment> webEnvTask;

        readonly Updater updater;
        System.Windows.Forms.Timer checkTimer;

        public TrayApp(bool restarted)
        {
            ui.CreateControl();
            updater = new Updater();
            updater.Changed += () => ui.BeginInvoke(OnUpdateChanged);
            Icon icon;
            try { icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath); } catch { icon = SystemIcons.Application; }
            tray = new NotifyIcon { Icon = icon, Text = Program.Name, Visible = true, ContextMenuStrip = new ContextMenuStrip() };
            tray.ContextMenuStrip.Opening += (_, _) => BuildMenu();
            tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Program.OpenInBrowser(); };
            BuildMenu();
            if (restarted) tray.ShowBalloonTip(4000, Program.Name, "Now running v" + Program.VersionText + ". Your layouts and screens are kept.", ToolTipIcon.Info);
            else if (cfg.OpenBrowserAtStart) Program.OpenInBrowser();
            else tray.ShowBalloonTip(4000, Program.Name, "Running. Click the tray icon to open it.", ToolTipIcon.Info);
            // Look for a new version shortly after start, then every 6 hours.
            checkTimer = new System.Windows.Forms.Timer { Interval = 15000 };
            checkTimer.Tick += (_, _) => { checkTimer.Interval = 6 * 3600 * 1000; if (cfg.CheckForUpdates) _ = updater.Check(false); };
            checkTimer.Start();
            // Touch windows that were open last time come back.
            foreach (var kv in cfg.Windows.Where(k => k.Value.Open).ToList()) OpenPanel(kv.Key, kv.Value.Name);
            _ = Task.Run(() => LinkLoop(stop.Token));
        }

        void BuildMenu()
        {
            var m = tray.ContextMenuStrip;
            m.Items.Clear();
            m.Items.Add("Open " + Program.Name + " in the browser", null, (_, _) => Program.OpenInBrowser()).Font = new Font(m.Font, FontStyle.Bold);
            m.Items.Add("Open a touch window", null, (_, _) => Send(new { t = "open_window" }));
            if (panels.Count > 0)
            {
                m.Items.Add(new ToolStripSeparator());
                foreach (var kv in panels.ToList())
                {
                    var p = kv.Value;
                    var item = new ToolStripMenuItem(p.DisplayName);
                    item.DropDownItems.Add("Full screen", null, (_, _) => p.ToggleFullScreen()).Enabled = true;
                    item.DropDownItems.Add("Always on top", null, (_, _) => p.ToggleOnTop());
                    item.DropDownItems.Add("Move to the next screen", null, (_, _) => p.NextScreen());
                    item.DropDownItems.Add("Close", null, (_, _) => p.Close());
                    ((ToolStripMenuItem)item.DropDownItems[0]).Checked = p.Info.FullScreen;
                    ((ToolStripMenuItem)item.DropDownItems[1]).Checked = p.Info.OnTop;
                    m.Items.Add(item);
                }
            }
            m.Items.Add(new ToolStripSeparator());
            if (updater.Available && !updater.Busy)
                m.Items.Insert(0, new ToolStripMenuItem("Update to v" + updater.Latest, null, (_, _) => _ = updater.Install(Restart)) { Font = new Font(m.Font, FontStyle.Bold) });
            var upd = new ToolStripMenuItem("Version " + Program.VersionText + (updater.Busy ? " · " + updater.Status : ""));
            upd.DropDownItems.Add("Check for updates now", null, (_, _) => _ = updater.Check(true)).Enabled = !updater.Busy;
            var auto = new ToolStripMenuItem("Check for updates by itself") { Checked = cfg.CheckForUpdates };
            auto.Click += (_, _) => { cfg.CheckForUpdates = !cfg.CheckForUpdates; cfg.Save(); OnUpdateChanged(); };
            upd.DropDownItems.Add(auto);
            if (updater.Previous != null)
                upd.DropDownItems.Add("Go back to v" + updater.Previous, null, (_, _) => AskRollback()).Enabled = !updater.Busy;
            upd.DropDownItems.Add("Open the releases page", null, (_, _) => { try { Process.Start(new ProcessStartInfo(Updater.ReleasesPage) { UseShellExecute = true }); } catch { } });
            m.Items.Add(upd);
            var atStart = new ToolStripMenuItem("Open the browser when Sidecar starts") { Checked = cfg.OpenBrowserAtStart };
            atStart.Click += (_, _) => { cfg.OpenBrowserAtStart = !cfg.OpenBrowserAtStart; cfg.Save(); };
            m.Items.Add(atStart);
            m.Items.Add("Show the log", null, (_, _) => { try { Process.Start(new ProcessStartInfo(Program.LogPath) { UseShellExecute = true }); } catch { } });
            m.Items.Add("Quit " + Program.Name, null, (_, _) => Quit());
        }

        void OnUpdateChanged()
        {
            _ = SendAsync(UpdateInfo());
            if (updater.Available && !updater.Busy && cfg.NotifiedVersion != updater.Latest)
            {
                cfg.NotifiedVersion = updater.Latest; cfg.Save();
                tray.ShowBalloonTip(6000, Program.Name, "Version " + updater.Latest + " is available. Right-click the tray icon, or open Settings on the Sidecar page, to update.", ToolTipIcon.Info);
            }
            if (updater.Error != null) { var e = updater.Error; updater.Error = null; if (updater.Manual) MessageBox.Show(e, Program.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        }
        object UpdateInfo() => new
        {
            t = "update_info",
            info = new { current = Program.VersionText, latest = updater.Latest, available = updater.Available, busy = updater.Busy, status = updater.Status, previous = updater.Previous, auto = cfg.CheckForUpdates, checkedAt = updater.CheckedAt, @checked = updater.CheckedAt != null },
        };
        void AskRollback()
        {
            if (MessageBox.Show("Go back to v" + updater.Previous + "? Sidecar restarts. Your layouts and linked screens stay.", Program.Name, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK)
                updater.Rollback(Restart);
        }
        // Start the new copy, then close this one. The new copy waits until this one is gone.
        void Restart()
        {
            ui.BeginInvoke(() =>
            {
                try { Process.Start(new ProcessStartInfo(Environment.ProcessPath, "--after-update") { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(Environment.ProcessPath) }); }
                catch (Exception e) { MessageBox.Show("Couldn't restart Sidecar: " + e.Message + "\n\nStart SidecarMFD.exe again.", Program.Name); }
                Quit();
            });
        }

        void Quit()
        {
            quitting = true;
            stop.Cancel();
            // Windows still open now come back next time.
            foreach (var p in panels.Values.ToList()) p.CloseForQuit();
            cfg.Save();
            tray.Visible = false;
            tray.Dispose();
            ExitThread();
        }

        // ---------- the link to the server: it asks us to open and close touch windows ----------
        async Task LinkLoop(CancellationToken ct)
        {
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    using var c = new ClientWebSocket();
                    await c.ConnectAsync(new Uri("ws://127.0.0.1:" + Program.Port + "/ws"), ct);
                    ws = c;
                    await SendAsync(new { t = "host" });
                    await SendAsync(UpdateInfo());
                    var buf = new byte[64 * 1024];
                    var sb = new StringBuilder();
                    while (c.State == WebSocketState.Open && !ct.IsCancellationRequested)
                    {
                        var r = await c.ReceiveAsync(buf, ct);
                        if (r.MessageType == WebSocketMessageType.Close) break;
                        sb.Append(Encoding.UTF8.GetString(buf, 0, r.Count));
                        if (!r.EndOfMessage) continue;
                        var text = sb.ToString(); sb.Clear();
                        try
                        {
                            using var doc = JsonDocument.Parse(text);
                            var root = doc.RootElement;
                            var t = root.TryGetProperty("t", out var tv) ? tv.GetString() : null;
                            var id = root.TryGetProperty("id", out var iv) ? iv.GetString() : null;
                            var name = root.TryGetProperty("name", out var nv) ? nv.GetString() : null;
                            if (t == "update_check") { _ = updater.Check(true, quiet: true); continue; }
                            if (t == "update_install") { if (updater.Available && !updater.Busy) _ = updater.Install(Restart); continue; }
                            if (t == "update_rollback") { if (!updater.Busy) ui.BeginInvoke(() => updater.Rollback(Restart)); continue; }
                            if (t == "update_auto") { var on = root.TryGetProperty("on", out var ov) && ov.ValueKind == JsonValueKind.True; ui.BeginInvoke(() => { cfg.CheckForUpdates = on; cfg.Save(); OnUpdateChanged(); }); continue; }
                            if (id == null || !id.StartsWith("touch-")) continue;
                            if (t == "open") ui.BeginInvoke(() => OpenPanel(id, name));
                            else if (t == "close") ui.BeginInvoke(() => { if (panels.TryGetValue(id, out var p)) p.Close(); });
                        }
                        catch { }
                    }
                }
                catch { }
                ws = null;
                if (ct.IsCancellationRequested) break;
                if (!Program.ServerRunning)
                {
                    ui.BeginInvoke(() =>
                    {
                        if (quitting) return;
                        MessageBox.Show("The Sidecar server stopped. Details are in " + Program.LogPath + "\n\nStart SidecarMFD.exe again.", Program.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                        Quit();
                    });
                    break;
                }
                try { await Task.Delay(1000, ct); } catch { }
            }
        }
        readonly SemaphoreSlim sendLock = new(1, 1);
        async Task SendAsync(object msg)
        {
            var c = ws;
            if (c == null || c.State != WebSocketState.Open) return;
            await sendLock.WaitAsync();
            try { await c.SendAsync(JsonSerializer.SerializeToUtf8Bytes(msg), WebSocketMessageType.Text, true, CancellationToken.None); }
            catch { }
            finally { sendLock.Release(); }
        }
        void Send(object msg)
        {
            if (ws == null) { MessageBox.Show("Not connected to the Sidecar server yet. Try again in a moment.", Program.Name); return; }
            _ = SendAsync(msg);
        }

        // ---------- touch windows ----------
        public Task<CoreWebView2Environment> WebEnv()
        {
            webEnvTask ??= CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.CacheDir, "WebView2"));
            return webEnvTask;
        }

        void OpenPanel(string id, string name)
        {
            if (quitting) return;
            if (panels.TryGetValue(id, out var existing)) { existing.Rename(name); existing.ShowNoFocus(); return; }
            if (!cfg.Windows.TryGetValue(id, out var info)) { info = new WindowInfo(); cfg.Windows[id] = info; }
            if (!string.IsNullOrEmpty(name)) info.Name = name;
            info.Open = true;
            cfg.Save();
            var p = new PanelForm(this, id, info);
            panels[id] = p;
            p.FormClosed += (_, _) =>
            {
                panels.Remove(id);
                if (!p.ClosingForQuit) { info.Open = false; cfg.Save(); _ = SendAsync(new { t = "host_closed", id }); }
            };
            p.Show();
        }

        public void SaveSettings() => cfg.Save();
    }

    // Finds a newer release on GitHub, downloads it, checks its fingerprint and swaps the .exe.
    // The previous .exe is kept as SidecarMFD.old.exe so you can go back.
    class Updater
    {
        const string Repo = "SabinnGo/sidecar-mfd";
        public const string ReleasesPage = "https://github.com/" + Repo + "/releases";
        const string AssetName = "SidecarMFD.exe";
        public string Latest, Status = "", Error, CheckedAt;
        public bool Busy, Manual;
        string url, sha;
        long size;
        public event Action Changed;
        readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };

        static string Dir => Path.GetDirectoryName(Environment.ProcessPath);
        static string OldPath => Path.Combine(Dir, "SidecarMFD.old.exe");
        static string OldVersionPath => Path.Combine(Dir, "SidecarMFD.old.version");
        public string Previous
        {
            get
            {
                if (!File.Exists(OldPath)) return null;
                try { var v = File.ReadAllText(OldVersionPath).Trim(); return v.Length > 0 && v.Length < 20 ? v : "previous"; } catch { return "previous"; }
            }
        }

        public Updater()
        {
            http.DefaultRequestHeaders.UserAgent.ParseAdd("SidecarMFD-updater/" + Program.VersionText);
        }

        static Version Parse(string tag)
        {
            var t = (tag ?? "").Trim().TrimStart('v', 'V');
            var cut = t.IndexOfAny(new[] { '-', '+', ' ' });
            if (cut > 0) t = t[..cut];
            return Version.TryParse(t.Contains('.') ? t : t + ".0", out var v) ? v : null;
        }
        public bool Available
        {
            get
            {
                var l = Parse(Latest);
                var c = new Version(Program.AppVersion.Major, Program.AppVersion.Minor, Math.Max(0, Program.AppVersion.Build));
                if (l == null || url == null || sha == null) return false;
                return new Version(l.Major, l.Minor, Math.Max(0, l.Build)) > c;
            }
        }

        void Set(string status) { Status = status; Changed?.Invoke(); }

        public async Task Check(bool manual, bool quiet = false)
        {
            if (Busy) return;
            Busy = true; Manual = manual && !quiet; Set("Checking for updates…");
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Get, "https://api.github.com/repos/" + Repo + "/releases/latest");
                req.Headers.Accept.ParseAdd("application/vnd.github+json");
                using var res = await http.SendAsync(req);
                CheckedAt = DateTime.Now.ToString("HH:mm");
                if ((int)res.StatusCode == 404) { Latest = null; url = sha = null; Busy = false; Set("No release on GitHub yet."); return; }
                res.EnsureSuccessStatusCode();
                using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
                var root = doc.RootElement;
                Latest = root.GetProperty("tag_name").GetString()?.Trim().TrimStart('v', 'V');
                url = sha = null; size = 0;
                string shaUrl = null;
                foreach (var a in root.GetProperty("assets").EnumerateArray())
                {
                    var name = a.GetProperty("name").GetString();
                    if (string.Equals(name, AssetName, StringComparison.OrdinalIgnoreCase))
                    {
                        url = a.GetProperty("browser_download_url").GetString();
                        size = a.GetProperty("size").GetInt64();
                        // GitHub gives each upload a SHA-256 fingerprint.
                        if (a.TryGetProperty("digest", out var d) && d.ValueKind == JsonValueKind.String && d.GetString().StartsWith("sha256:")) sha = d.GetString()[7..].ToLowerInvariant();
                    }
                    else if (string.Equals(name, AssetName + ".sha256", StringComparison.OrdinalIgnoreCase)) shaUrl = a.GetProperty("browser_download_url").GetString();
                }
                if (url != null && sha == null && shaUrl != null)
                {
                    var txt = (await http.GetStringAsync(shaUrl)).Trim().Split(' ', '\t', '\n')[0].ToLowerInvariant();
                    if (txt.Length == 64) sha = txt;
                }
                Busy = false;
                if (url == null) Set("The newest release (v" + Latest + ") has no SidecarMFD.exe download yet.");
                else if (sha == null) Set("The newest release has no fingerprint, so it can't be checked. Download it from the releases page instead.");
                else Set(Available ? "v" + Latest + " is ready to install." : "You have the newest version (checked " + CheckedAt + ").");
            }
            catch (Exception e)
            {
                Busy = false;
                Error = manual && !quiet ? "Couldn't check for updates: " + e.Message : null;
                Set("Couldn't check for updates: " + e.Message);
            }
        }

        public async Task Install(Action restart)
        {
            if (Busy || !Available) return;
            Busy = true; Manual = true;
            var dir = Dir;
            var cur = Environment.ProcessPath;
            var tmp = Path.Combine(dir, "SidecarMFD.download");
            try
            {
                Set("Downloading v" + Latest + "…");
                using (var res = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead))
                {
                    res.EnsureSuccessStatusCode();
                    using var src = await res.Content.ReadAsStreamAsync();
                    using var dst = File.Create(tmp);
                    var buf = new byte[1 << 16];
                    long got = 0; int n, lastPct = -1;
                    while ((n = await src.ReadAsync(buf)) > 0)
                    {
                        await dst.WriteAsync(buf.AsMemory(0, n));
                        got += n;
                        var pct = size > 0 ? (int)(got * 100 / size) : 0;
                        if (pct / 5 != lastPct / 5) { lastPct = pct; Set("Downloading v" + Latest + "… " + pct + "%"); }
                    }
                }
                Set("Checking the download…");
                string hash;
                using (var f = File.OpenRead(tmp)) hash = Convert.ToHexString(SHA256.HashData(f)).ToLowerInvariant();
                if (hash != sha || (size > 0 && new FileInfo(tmp).Length != size))
                    throw new Exception("the download doesn't match its fingerprint, so it wasn't installed.");
                // Windows lets a running program's file be renamed, not replaced: move this one aside.
                Set("Installing v" + Latest + "…");
                if (File.Exists(OldPath)) File.Delete(OldPath);
                File.Move(cur, OldPath);
                try { File.Move(tmp, cur); }
                catch { File.Move(OldPath, cur); throw; }
                try { File.WriteAllText(OldVersionPath, Program.VersionText); } catch { }
                Set("Restarting…");
                restart();
            }
            catch (UnauthorizedAccessException)
            {
                Fail(tmp, "Sidecar can't write to its folder (" + dir + "). Move SidecarMFD.exe to a folder you own, or download the new version from the releases page.");
            }
            catch (Exception e) { Fail(tmp, "The update didn't install: " + e.Message + " Your current version is unchanged."); }
        }

        public void Rollback(Action restart)
        {
            if (Busy || !File.Exists(OldPath)) return;
            var cur = Environment.ProcessPath;
            var swap = Path.Combine(Dir, "SidecarMFD.swap.exe");
            var prev = Previous;
            try
            {
                Busy = true; Set("Going back to v" + prev + "…");
                if (File.Exists(swap)) File.Delete(swap);
                File.Move(cur, swap);
                try { File.Move(OldPath, cur); } catch { File.Move(swap, cur); throw; }
                File.Move(swap, OldPath);   // so you can go forward again
                try { File.WriteAllText(OldVersionPath, Program.VersionText); } catch { }
                restart();
            }
            catch (Exception e) { Busy = false; Error = "Couldn't go back: " + e.Message; Set(Error); }
        }

        void Fail(string tmp, string msg)
        {
            try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
            Busy = false; Error = msg; Set(msg);
        }
    }

    // A window that you can tap without it ever becoming the active window,
    // so the game keeps keyboard and mouse focus.
    class PanelForm : Form
    {
        const int WS_EX_NOACTIVATE = 0x08000000, WM_MOUSEACTIVATE = 0x21, MA_NOACTIVATE = 3;
        readonly TrayApp app;
        readonly string id;
        public readonly WindowInfo Info;
        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(5, 9, 13) };
        Rectangle normalBounds;
        public bool ClosingForQuit;
        public string DisplayName => Info.Name;

        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= WS_EX_NOACTIVATE; return cp; } }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
            base.WndProc(ref m);
        }

        public PanelForm(TrayApp app, string id, WindowInfo info)
        {
            this.app = app; this.id = id; Info = info;
            Text = Program.Name + " · " + info.Name;
            BackColor = Color.FromArgb(5, 9, 13);
            try { Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath); } catch { }
            StartPosition = FormStartPosition.Manual;
            var b = new Rectangle(info.X, info.Y, Math.Max(400, info.W), Math.Max(300, info.H));
            if (info.X < 0 || !Array.Exists(Screen.AllScreens, sc => sc.WorkingArea.IntersectsWith(b)))
            {
                // New window: put it on a second screen if there is one (often the touchscreen),
                // a little offset from other touch windows.
                var sc = Array.Find(Screen.AllScreens, x => !x.Primary) ?? Screen.PrimaryScreen;
                var off = 40 + 30 * (Application.OpenForms.Count % 6);
                b = new Rectangle(sc.WorkingArea.X + off, sc.WorkingArea.Y + off, Math.Min(b.Width, sc.WorkingArea.Width - 80), Math.Min(b.Height, sc.WorkingArea.Height - 80));
            }
            Bounds = normalBounds = b;
            TopMost = info.OnTop;
            Controls.Add(web);
            Load += async (_, _) => await InitWeb();
            Shown += (_, _) => { if (Info.FullScreen) SetFullScreen(true); };
            ResizeEnd += (_, _) => Remember();
            Move += (_, _) => { if (!Info.FullScreen && WindowState == FormWindowState.Normal) normalBounds = Bounds; };
            FormClosing += (_, _) => Remember();
        }

        public void Rename(string name)
        {
            if (string.IsNullOrEmpty(name)) return;
            Info.Name = name; Text = Program.Name + " · " + name;
        }
        public void ShowNoFocus()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show();
            // Bring it to the front without taking focus from the game.
            SetWindowPos(Handle, TopMost ? HWND_TOPMOST : HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
        public void CloseForQuit() { ClosingForQuit = true; Close(); }

        void Remember()
        {
            if (!Info.FullScreen && WindowState == FormWindowState.Normal) normalBounds = Bounds;
            Info.X = normalBounds.X; Info.Y = normalBounds.Y; Info.W = normalBounds.Width; Info.H = normalBounds.Height;
            Info.OnTop = TopMost;
            app.SaveSettings();
        }

        public void ToggleFullScreen() => SetFullScreen(!Info.FullScreen);
        public void ToggleOnTop() { TopMost = !TopMost; Remember(); SendState(); }
        public void NextScreen()
        {
            var all = Screen.AllScreens;
            var i = Array.IndexOf(all, Screen.FromRectangle(Bounds));
            var sc = all[(i + 1) % all.Length];
            var wasFull = Info.FullScreen;
            if (wasFull) SetFullScreen(false);
            normalBounds = new Rectangle(sc.WorkingArea.X + 40, sc.WorkingArea.Y + 40, Math.Min(normalBounds.Width, sc.WorkingArea.Width - 80), Math.Min(normalBounds.Height, sc.WorkingArea.Height - 80));
            Bounds = normalBounds;
            if (wasFull) SetFullScreen(true);
            Remember();
        }

        void SetFullScreen(bool on)
        {
            if (on && !Info.FullScreen) normalBounds = Bounds;
            Info.FullScreen = on;
            if (on)
            {
                var sc = Screen.FromRectangle(Bounds);
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Normal;
                Bounds = sc.Bounds;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = normalBounds;
            }
            Remember();
            SendState();
        }

        void SendState()
        {
            try { web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { host = new { fullscreen = Info.FullScreen, ontop = TopMost, name = Info.Name } })); } catch { }
        }

        async Task InitWeb()
        {
            try
            {
                CoreWebView2Environment.GetAvailableBrowserVersionString();
            }
            catch
            {
                Controls.Remove(web);
                Controls.Add(new Label
                {
                    Dock = DockStyle.Fill, ForeColor = Color.FromArgb(216, 230, 239), TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 12),
                    Text = "Touch windows need Microsoft Edge WebView2, which isn't installed on this PC.\n\nSidecar still works in your browser: http://localhost:" + Program.Port + "\n\nInstall \"WebView2 Runtime\" from microsoft.com to get touch windows.",
                });
                return;
            }
            try
            {
                var env = await app.WebEnv();
                await web.EnsureCoreWebView2Async(env);
            }
            catch (Exception e)
            {
                Controls.Remove(web);
                Controls.Add(new Label { Dock = DockStyle.Fill, ForeColor = Color.FromArgb(216, 230, 239), TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 12), Text = "The touch window couldn't start:\n\n" + e.Message });
                return;
            }
            var st = web.CoreWebView2.Settings;
            st.AreDefaultContextMenusEnabled = false;
            st.AreDevToolsEnabled = false;
            st.IsStatusBarEnabled = false;
            st.IsZoomControlEnabled = false;
            st.IsPinchZoomEnabled = false;
            st.IsSwipeNavigationEnabled = false;
            st.AreBrowserAcceleratorKeysEnabled = false;
            // Links that would open a new window go to the normal browser instead.
            web.CoreWebView2.NewWindowRequested += (_, e) => { e.Handled = true; try { Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true }); } catch { } };
            web.CoreWebView2.WebMessageReceived += (_, e) =>
            {
                string cmd;
                try { cmd = JsonDocument.Parse(e.WebMessageAsJson).RootElement.GetProperty("cmd").GetString(); } catch { return; }
                switch (cmd)
                {
                    case "hello": SendState(); break;
                    case "browser": Program.OpenInBrowser(); break;
                    case "fullscreen": SetFullScreen(!Info.FullScreen); break;
                    case "ontop": ToggleOnTop(); break;
                    case "close": BeginInvoke(Close); break;
                }
            };
            web.CoreWebView2.Navigate("http://localhost:" + Program.Port + "/?panel=" + Uri.EscapeDataString(id));
        }

        static readonly IntPtr HWND_TOP = IntPtr.Zero, HWND_TOPMOST = new IntPtr(-1);
        const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOACTIVATE = 0x10;
        [DllImport("user32")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    }
}
