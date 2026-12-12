// Ticker for Windows: start-up, single instance, and the small helpers around the window.
//
//   Ticker.exe                    open the ticker (or bring back the one already running)
//   Ticker.exe --selftest <dir>   open it, save screenshots and a result file to <dir>, then exit (used by CI)
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using Timer = System.Windows.Forms.Timer;

namespace TickerApp {
  static class Program {
    const int DefaultPort = 17872;   // the same port as the script version, so saved watchlists and scores carry over
    public static string DataDir;

    [STAThread]
    static int Main(string[] args) {
      string selfTest = null;
      for (int i = 0; i < args.Length; i++)
        if (args[i] == "--selftest") selfTest = i + 1 < args.Length ? Path.GetFullPath(args[i + 1]) : Path.GetFullPath("selftest");

      DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Ticker");
      try { Directory.CreateDirectory(DataDir); } catch { }
      if (selfTest != null) Directory.CreateDirectory(selfTest);

      // One Ticker at a time: starting it again while it runs brings the running window back from the
      // tray instead of opening a second one. (The same signal as the script version uses.)
      bool first;
      EventWaitHandle showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\TickerApp.ShowWindow", out first);
      if (!first && selfTest == null) {
        try { AllowSetForegroundWindow(-1); } catch { }
        showSignal.Set();
        return 0;
      }
      // Lets the installer see that Ticker is running and ask to close it before an update.
      Mutex running = new Mutex(false, "TickerApp.Running");

      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);

      string version = null;
      try { version = CoreWebView2Environment.GetAvailableBrowserVersionString(); } catch { }
      if (string.IsNullOrEmpty(version)) {
        Log("WebView2 Runtime not found.");
        if (selfTest != null) { SelfTest.Write(selfTest, "result.txt", "error: WebView2 Runtime not found"); return 2; }
        if (MessageBox.Show("Ticker needs the Microsoft Edge WebView2 Runtime, which is part of Windows 11 and most Windows 10 PCs but is missing here.\n\nOpen Microsoft's download page now?",
            "Ticker", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
          OpenUrl("https://developer.microsoft.com/microsoft-edge/webview2/#download");
        return 2;
      }

      Relay relay = new Relay();
      try { relay.Start(DefaultPort); } catch (Exception ex) {
        Log("Relay failed: " + ex);
        if (selfTest != null) { SelfTest.Write(selfTest, "result.txt", "error: " + ex.Message); return 3; }
        MessageBox.Show("Ticker could not start its local price relay:\n\n" + ex.Message, "Ticker", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 3;
      }
      if (selfTest != null) SelfTest.CheckRelay(selfTest, relay.Url, version);

      TickerWindow w = new TickerWindow(relay.Url, DataDir, selfTest);
      RegisteredWaitHandle wait = ThreadPool.RegisterWaitForSingleObject(showSignal, delegate { w.ShowFromOtherInstance(); }, null, -1, false);
      try { Application.Run(w); }
      finally { wait.Unregister(null); showSignal.Dispose(); relay.Dispose(); GC.KeepAlive(running); }

      if (!string.IsNullOrEmpty(w.Failed)) {
        Log("Window failed: " + w.Failed);
        if (selfTest != null) { SelfTest.Write(selfTest, "result.txt", "error: " + w.Failed); return 4; }
        MessageBox.Show("Ticker could not open its window:\n\n" + w.Failed, "Ticker", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 4;
      }
      return 0;
    }

    public static void Log(string text) {
      try { File.AppendAllText(Path.Combine(DataDir, "ticker.log"), DateTime.Now.ToString("s") + "  " + text + Environment.NewLine); } catch { }
    }

    public static void OpenUrl(string u) { try { Process.Start(u); } catch { } }

    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
  }

  // "Start with Windows" in the tray menu (and the installer's checkbox): one value under the user's Run key.
  static class Autostart {
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Run", Name = "Ticker";
    static string Command { get { return "\"" + Application.ExecutablePath + "\""; } }

    public static bool IsOn() {
      try {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(Key)) {
          string v = k == null ? null : k.GetValue(Name) as string;
          return v != null && v.IndexOf(Path.GetFileName(Application.ExecutablePath), StringComparison.OrdinalIgnoreCase) >= 0;
        }
      } catch { return false; }
    }

    public static void Set(bool on) {
      try {
        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Key)) {
          if (on) k.SetValue(Name, Command); else k.DeleteValue(Name, false);
        }
      } catch (Exception ex) { Program.Log("Start with Windows: " + ex.Message); }
    }
  }

  // Windows 11 puts every new tray icon in the hidden "^" overflow, where it is easy to miss. The first
  // time Ticker runs, it asks for its icon to be shown on the taskbar instead, by setting IsPromoted on
  // its own entry in Settings > Personalization > Taskbar > Other system tray icons. This happens once
  // only and never overrides a choice already made there, so turning it off in Settings sticks.
  static class TrayIcon {
    public static void KeepVisible(string dataDir) {
      string marker = Path.Combine(dataDir, "tray-icon-shown.txt");
      if (File.Exists(marker)) return;
      int tries = 0;
      Timer t = new Timer();
      t.Interval = 3000;   // Explorer adds the entry a moment after the icon first appears
      t.Tick += delegate {
        tries++;
        bool done = false;
        try { done = Promote(); } catch (Exception ex) { Program.Log("Tray icon: " + ex.Message); done = true; }
        if (done || tries >= 40) {
          t.Stop();
          t.Dispose();
          try { File.WriteAllText(marker, DateTime.Now.ToString("s")); } catch { }
        }
      };
      t.Start();
    }

    static bool Promote() {
      using (RegistryKey root = Registry.CurrentUser.OpenSubKey(@"Control Panel\NotifyIconSettings", true)) {
        if (root == null) return true;   // Windows 10: no such setting
        string exe = Application.ExecutablePath;
        string tail = Path.DirectorySeparatorChar + Path.GetFileName(Path.GetDirectoryName(exe)) + Path.DirectorySeparatorChar + Path.GetFileName(exe);
        foreach (string name in root.GetSubKeyNames()) {
          using (RegistryKey k = root.OpenSubKey(name, true)) {
            string path = k == null ? null : k.GetValue("ExecutablePath") as string;
            if (path == null) continue;
            // Paths are stored either in full or starting with a known-folder id, so compare the end.
            if (!path.Equals(exe, StringComparison.OrdinalIgnoreCase) && !path.EndsWith(tail, StringComparison.OrdinalIgnoreCase)) continue;
            if (k.GetValue("IsPromoted") == null) k.SetValue("IsPromoted", 1, RegistryValueKind.DWord);
            return true;
          }
        }
      }
      return false;
    }
  }

  // --selftest: proves on a real Windows machine (the GitHub Actions runner) that the .exe starts, its
  // relay answers, the page loads in WebView2, and both views render. Writes result.txt and screenshots.
  static class SelfTest {
    public static void Write(string dir, string file, string text) {
      try { File.AppendAllText(Path.Combine(dir, file), text + Environment.NewLine); } catch { }
    }

    public static void CheckRelay(string dir, string url, string webview) {
      Write(dir, "result.txt", "webview2: " + webview);
      foreach (string path in new[] { "api/ping", "" }) {
        try {
          using (WebClient c = new WebClient()) {
            string body = c.DownloadString(url + path);
            Write(dir, "result.txt", "relay /" + path + ": ok (" + body.Length + " bytes)" + (path == "" && body.Contains("<title>") ? " html" : ""));
          }
        } catch (Exception ex) { Write(dir, "result.txt", "relay /" + path + ": error " + ex.Message); }
      }
    }

    public static void Watch(Form form, Microsoft.Web.WebView2.WinForms.WebView2 web, string dir) {
      Timer guard = new Timer();
      guard.Interval = 120000;
      guard.Tick += delegate { guard.Stop(); Write(dir, "result.txt", "error: timed out"); form.Close(); };
      guard.Start();
      bool started = false;
      web.CoreWebView2.NavigationCompleted += async (s, e) => {
        if (started) return;
        started = true;
        Write(dir, "result.txt", "page: " + (e.IsSuccess ? "loaded" : "failed " + e.WebErrorStatus));
        try {
          await System.Threading.Tasks.Task.Delay(20000);   // let the first prices arrive
          await Shot(web, dir, "compact");
          form.WindowState = FormWindowState.Maximized;
          await System.Threading.Tasks.Task.Delay(6000);
          await Shot(web, dir, "analysis");
          Write(dir, "result.txt", "done");
        } catch (Exception ex) { Write(dir, "result.txt", "error: " + ex.Message); }
        guard.Stop();
        form.Close();
      };
    }

    static async System.Threading.Tasks.Task Shot(Microsoft.Web.WebView2.WinForms.WebView2 web, string dir, string name) {
      string state = await web.CoreWebView2.ExecuteScriptAsync(
        "JSON.stringify({title: document.title, mode: document.body.className, host: !!(window.chrome && window.chrome.webview), " +
        "source: typeof S === 'object' ? S.source : null, quotes: typeof S === 'object' ? Object.keys(S.quotes).length : 0, " +
        "error: typeof S === 'object' ? S.lastError : null, size: innerWidth + 'x' + innerHeight})");
      Write(dir, "result.txt", name + ": " + state);
      using (FileStream f = File.Create(Path.Combine(dir, name + ".png")))
        await web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);
    }
  }
}
