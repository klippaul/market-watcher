# Ticker app: the Windows window (started by server.ps1, nothing to install).
#
# Opens the app in a small frameless window built on Microsoft Edge WebView2, which ships with
# Windows 10 and 11. The page draws its own minimize, close and expand buttons, so there is no
# native title bar. Press and drag the bar to move the window; click the thin bar to throw it to
# the top or bottom edge of the screen. Size and position are remembered between launches.
#
# The window lives in the notification area (the tray, or "hidden icons") instead of the taskbar.
# Click the tray icon to show or hide the ticker; right-click it for compact ticker, analysis view and
# exit. Minimize hides the window to the tray. Starting Ticker again while it runs just shows the window.
#
# The first launch downloads Microsoft's WebView2 SDK package (about 9 MB, from nuget.org, checked
# against a pinned SHA-256) and keeps the three files it needs under %LOCALAPPDATA%\Ticker.
# If anything here fails, it falls back to a small Edge or Chrome app window with a normal title bar
# and writes the reason to window.log next to this file.
#
#   window.ps1 -Url http://localhost:17872/
#   window.ps1 -Url ... -Browser        skip the frameless window and use the Edge/Chrome app window
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [switch]$Browser
)
$ErrorActionPreference = 'Stop'

$SdkVersion = '1.0.3967.48'
$SdkSha256 = 'C66357AC7F324EC9BCAFE5241706A023B4122D8C22300C31DE4B0EB220DB689E'
$Data = Join-Path $env:LOCALAPPDATA 'Ticker'
$LogFile = Join-Path $PSScriptRoot 'window.log'   # only written when something goes wrong

function Write-Log([string]$Text) {
  try { Add-Content -LiteralPath $LogFile -Value ((Get-Date -Format s) + '  ' + $Text) } catch { }
}

function Open-BrowserWindow {
  # A small chromeless window in Edge (always present on Windows) or Chrome; otherwise the default browser.
  $candidates = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
  )
  foreach ($exe in $candidates) {
    if (Test-Path -LiteralPath $exe) {
      Start-Process -FilePath $exe -ArgumentList "--app=$Url", '--window-size=680,170'
      return
    }
  }
  Start-Process $Url
}

function Get-WebView2Sdk {
  # Returns the folder holding Microsoft.Web.WebView2.Core.dll, WinForms.dll and WebView2Loader.dll.
  $dir = Join-Path $Data "webview2-$SdkVersion"
  $arch = switch ($env:PROCESSOR_ARCHITECTURE) { 'ARM64' { 'arm64' } 'x86' { 'x86' } default { 'x64' } }
  $files = @{
    'lib/net462/Microsoft.Web.WebView2.Core.dll'     = 'Microsoft.Web.WebView2.Core.dll'
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = 'Microsoft.Web.WebView2.WinForms.dll'
    "runtimes/win-$arch/native/WebView2Loader.dll"   = 'WebView2Loader.dll'
  }
  $missing = @($files.Values | Where-Object { -not (Test-Path -LiteralPath (Join-Path $dir $_)) })
  if ($missing.Count -eq 0) { return $dir }

  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $pkg = Join-Path $Data "webview2-$SdkVersion.nupkg"
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
  (New-Object Net.WebClient).DownloadFile("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$SdkVersion/microsoft.web.webview2.$SdkVersion.nupkg", $pkg)
  $hash = (Get-FileHash -LiteralPath $pkg -Algorithm SHA256).Hash
  if ($hash -ne $SdkSha256) { Remove-Item -LiteralPath $pkg -Force; throw "WebView2 SDK download did not match its expected checksum ($hash)." }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($pkg)
  try {
    foreach ($entry in $files.Keys) {
      $e = $zip.GetEntry($entry)
      if (-not $e) { throw "WebView2 SDK package is missing $entry." }
      [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $dir $files[$entry]), $true)
    }
  } finally { $zip.Dispose() }
  Remove-Item -LiteralPath $pkg -Force
  return $dir
}

$Source = @'
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Timer = System.Windows.Forms.Timer;

namespace TickerApp {
  public class TickerWindow : Form {
    // Sizes in CSS pixels (scaled by the monitor's DPI). ThinHeight is the thin bar: the smallest
    // height at which the tape's text still fits. Big is where the page switches to the analysis view.
    const int ThinHeight = 30, MinWidth = 320, DefaultWidth = 960, BigWidth = 760, BigHeight = 440;

    readonly string url, dataDir, stateFile;
    readonly WebView2 web;
    Rectangle compactBounds = Rectangle.Empty;   // last bounds while the window was ticker-sized
    Rectangle beforeFullScreen;
    FormWindowState stateBeforeFullScreen;
    bool fullScreen;
    Timer anim;
    readonly NotifyIcon tray;
    readonly ToolStripMenuItem showItem;
    readonly Timer keepAlive;

    public TickerWindow(string url, string dataDir) {
      this.url = url;
      this.dataDir = dataDir;
      stateFile = Path.Combine(dataDir, "window.txt");
      Text = "Ticker";
      BackColor = Color.FromArgb(26, 26, 25);
      FormBorderStyle = FormBorderStyle.Sizable;
      StartPosition = FormStartPosition.Manual;
      ShowInTaskbar = false;   // the tray icon stands in for the taskbar button
      Icon = MakeIcon(SystemInformation.IconSize.Width);
      web = new WebView2();
      web.Dock = DockStyle.Fill;
      web.DefaultBackgroundColor = BackColor;
      Controls.Add(web);

      // tray icon and its menu
      ContextMenuStrip menu = new ContextMenuStrip();
      showItem = new ToolStripMenuItem("Show ticker", null, delegate { if (Visible) HideToTray(); else ShowFromTray(); });
      showItem.Font = new Font(showItem.Font, FontStyle.Bold);
      menu.Items.Add(showItem);
      menu.Items.Add(new ToolStripMenuItem("Compact ticker", null, delegate { ShowCompact(); }));
      menu.Items.Add(new ToolStripMenuItem("Analysis view", null, delegate { ShowAnalysis(); }));
      menu.Items.Add(new ToolStripSeparator());
      menu.Items.Add(new ToolStripMenuItem("Exit Ticker", null, delegate { Close(); }));
      menu.Opening += delegate { showItem.Text = Visible ? "Hide ticker" : "Show ticker"; };
      tray = new NotifyIcon();
      tray.Text = "Ticker";
      tray.Icon = MakeIcon(SystemInformation.SmallIconSize.Width);
      tray.ContextMenuStrip = menu;
      tray.MouseClick += (s, a) => { if (a.Button == MouseButtons.Left) { if (Visible && !IsIconic(Handle)) HideToTray(); else ShowFromTray(); } };
      tray.Visible = true;
      tray.BalloonTipClicked += delegate { ShowFromTray(); };   // clicking a move alert brings the window back

      // While hidden, the page's own timers can be throttled, so keep the local server from idling out.
      keepAlive = new Timer();
      keepAlive.Interval = 60000;
      keepAlive.Tick += delegate { if (!Visible) Ping(); };
      keepAlive.Start();
    }

    // tray: show, hide, compact, analysis
    void HideToTray() {
      SaveBounds();
      Hide();
    }

    void ShowFromTray() {
      if (!Visible) Show();
      if (IsIconic(Handle)) ShowWindow(Handle, 9);   // SW_RESTORE: back to normal or maximized, as it was
      Activate();
      try { SetForegroundWindow(Handle); } catch { }
    }

    void ShowCompact() {
      ShowFromTray();
      if (fullScreen) { RunScript("document.exitFullscreen()"); return; }
      WindowState = FormWindowState.Normal;
      if (!compactBounds.IsEmpty && IsBig()) Bounds = compactBounds;
      RunScript("setTimeout(function () { if (typeof applyMode === 'function') applyMode(); }, 200)");
    }

    void ShowAnalysis() {
      ShowFromTray();
      if (!fullScreen && !IsBig()) WindowState = FormWindowState.Maximized;
      RunScript("setTimeout(function () { if (typeof S === 'object' && S.force === 'ticker') S.force = null; if (typeof applyMode === 'function') applyMode(); }, 200)");
    }

    void RunScript(string js) {
      try { if (web.CoreWebView2 != null) web.CoreWebView2.ExecuteScriptAsync(js); } catch { }
    }

    void Ping() {
      try {
        WebClient c = new WebClient();
        c.DownloadStringCompleted += delegate { c.Dispose(); };
        c.DownloadStringAsync(new Uri(new Uri(url), "/api/ping"));
      } catch { }
    }

    public void ShowFromOtherInstance() {
      if (IsHandleCreated) BeginInvoke(new MethodInvoker(ShowFromTray));
    }

    double DpiScale { get { try { return GetDpiForWindow(Handle) / 96.0; } catch { return DeviceDpi / 96.0; } } }
    int Px(int css) { return (int)Math.Round(css * DpiScale); }

    // frame: keep the resizable border (and Windows snapping), drop the caption
    protected override void OnHandleCreated(EventArgs e) {
      base.OnHandleCreated(e);
      int round = 2; // DWMWCP_ROUND: rounded corners on Windows 11; ignored elsewhere
      try { DwmSetWindowAttribute(Handle, 33, ref round, 4); } catch { }
      int dark = 1;  // dark border colour to match the app
      try { DwmSetWindowAttribute(Handle, 20, ref dark, 4); } catch { }
      SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0027); // SWP_FRAMECHANGED | NOMOVE | NOSIZE | NOZORDER
    }

    protected override void WndProc(ref Message m) {
      const int WM_NCCALCSIZE = 0x83, WM_DPICHANGED = 0x02E0, WM_GETMINMAXINFO = 0x24;
      if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero && !fullScreen) {
        RECT before = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
        base.WndProc(ref m);
        RECT after = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
        // The default sizing gave left, right and bottom borders (invisible on Windows 10 and 11, still
        // grabbable for resizing). Put the top back where it was, so there is no caption.
        after.Top = before.Top + (WindowState == FormWindowState.Maximized ? after.Left - before.Left : 0);
        Marshal.StructureToPtr(after, m.LParam, false);
        m.Result = IntPtr.Zero;
        return;
      }
      if (m.Msg == WM_GETMINMAXINFO) {
        base.WndProc(ref m);
        if (IsHandleCreated && !fullScreen) {
          MINMAXINFO mmi = (MINMAXINFO)Marshal.PtrToStructure(m.LParam, typeof(MINMAXINFO));
          int ncW = Width - ClientSize.Width, ncH = Height - ClientSize.Height;
          mmi.ptMinTrackSize.X = Px(MinWidth) + ncW;
          mmi.ptMinTrackSize.Y = Px(ThinHeight) + ncH;
          Marshal.StructureToPtr(mmi, m.LParam, false);
        }
        return;
      }
      if (m.Msg == WM_DPICHANGED) {
        RECT r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
        SetWindowPos(Handle, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, 0x0014); // NOZORDER | NOACTIVATE
        m.Result = IntPtr.Zero;
        return;
      }
      base.WndProc(ref m);
    }

    // The visible window, without the invisible resize borders.
    Rectangle VisibleRect() {
      RECT r;
      if (DwmGetWindowAttribute(Handle, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0) return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
      return Bounds;
    }

    // start-up
    protected override async void OnLoad(EventArgs e) {
      base.OnLoad(e);
      int ncW = Width - ClientSize.Width, ncH = Height - ClientSize.Height;
      Rectangle saved = LoadBounds();
      if (!saved.IsEmpty) Bounds = saved;
      else {
        Rectangle wa = Screen.PrimaryScreen.WorkingArea;
        int w = Math.Min(Px(DefaultWidth), wa.Width) + ncW, h = Px(ThinHeight) + ncH;
        Bounds = new Rectangle(wa.Left + (wa.Width - w) / 2, wa.Top, w, h);
      }
      try {
        CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDir, "WebView2"), null);
        await web.EnsureCoreWebView2Async(env);
      } catch (Exception ex) {
        Failed = ex.Message;
        Close();
        return;
      }
      CoreWebView2 core = web.CoreWebView2;
      core.Settings.IsStatusBarEnabled = false;
      core.Settings.IsZoomControlEnabled = false;
      core.Settings.AreDefaultContextMenusEnabled = false;
      core.Settings.IsGeneralAutofillEnabled = false;
      core.Settings.IsPasswordAutosaveEnabled = false;
      core.WebMessageReceived += OnMessage;
      core.ContainsFullScreenElementChanged += delegate { SetFullScreen(web.CoreWebView2.ContainsFullScreenElement); };
      core.DocumentTitleChanged += delegate {
        Text = web.CoreWebView2.DocumentTitle;
        string tip = Text.Length > 63 ? Text.Substring(0, 63) : Text;   // the tray tooltip holds 63 characters
        try { tray.Text = tip; } catch { }
      };
      core.NewWindowRequested += (s, a) => { a.Handled = true; OpenExternal(a.Uri); };
      core.NavigationStarting += (s, a) => {   // anything that is not the app opens in the normal browser
        if (!a.Uri.StartsWith(Origin(url), StringComparison.OrdinalIgnoreCase)) { a.Cancel = true; OpenExternal(a.Uri); }
      };
      core.Navigate(url);
    }

    public string Failed;
    static string Origin(string u) { Uri x = new Uri(u); return x.GetLeftPart(UriPartial.Authority); }
    static void OpenExternal(string u) {
      if (u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || u.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) {
        try { Process.Start(u); } catch { }
      }
    }

    // messages from the page
    void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
      string msg;
      try { msg = e.TryGetWebMessageAsString(); } catch { return; }
      if (msg != null && msg.StartsWith("notify\n", StringComparison.Ordinal)) { Notify(msg); return; }
      switch (msg) {
        case "drag":
          if (fullScreen) return;
          if (WindowState == FormWindowState.Maximized) RestoreUnderCursor();
          ReleaseCapture();
          SendMessage(Handle, 0x00A1, (IntPtr)2, IntPtr.Zero); // WM_NCLBUTTONDOWN on HTCAPTION: Windows moves the window
          break;
        case "throw": Throw(); break;
        case "minimize": HideToTray(); break;
        case "maximize": if (!fullScreen) WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
        case "quit": Close(); break;
        case "compact":
          if (fullScreen) return;
          WindowState = FormWindowState.Normal;
          if (!compactBounds.IsEmpty && IsBig()) Bounds = compactBounds;
          break;
      }
    }

    // "notify", then a title line, then a text line: a move alert from the page, shown as a Windows
    // notification from the tray icon. Windows allows 63 characters of title and 255 of text.
    void Notify(string msg) {
      string[] part = msg.Split(new char[] { '\n' }, 3);
      string title = part.Length > 1 ? part[1].Trim() : "";
      string text = part.Length > 2 ? part[2].Trim() : "";
      if (text.Length == 0) { text = title; title = "Ticker"; }
      if (text.Length == 0) return;
      if (title.Length > 63) title = title.Substring(0, 63);
      if (text.Length > 255) text = text.Substring(0, 255);
      try { tray.ShowBalloonTip(8000, title, text, ToolTipIcon.None); } catch { }
    }

    bool IsBig() { return ClientSize.Width >= Px(BigWidth) && ClientSize.Height >= Px(BigHeight); }

    void RestoreUnderCursor() {
      Point c = Cursor.Position;
      WindowState = FormWindowState.Normal;
      Rectangle b = !compactBounds.IsEmpty ? compactBounds : Bounds;
      Left = c.X - b.Width / 2;
      Top = c.Y - Px(8);
    }

    // Throw: jump to the top or bottom edge of the screen the window is on. From the top it goes to
    // the bottom and back; from anywhere else it goes to the nearer edge.
    void Throw() {
      if (fullScreen) return;
      if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
      Rectangle wa = Screen.FromHandle(Handle).WorkingArea, vis = VisibleRect(), b = Bounds;
      int padTop = vis.Top - b.Top, padLeft = vis.Left - b.Left, padRight = b.Right - vis.Right;
      int topY = wa.Top - padTop, bottomY = wa.Bottom - vis.Height - padTop;
      int target;
      if (Math.Abs(vis.Top - wa.Top) <= 2) target = bottomY;
      else if (Math.Abs(vis.Bottom - wa.Bottom) <= 2) target = topY;
      else target = (vis.Top + vis.Height / 2) < (wa.Top + wa.Height / 2) ? topY : bottomY;
      int x = Math.Max(wa.Left - padLeft, Math.Min(b.Left, wa.Right - vis.Width - padLeft));
      AnimateTo(x, target);
    }

    void AnimateTo(int x, int y) {
      if (anim != null) anim.Stop();
      int x0 = Left, y0 = Top;
      Stopwatch sw = Stopwatch.StartNew();
      anim = new Timer();
      anim.Interval = 10;
      anim.Tick += delegate {
        double t = Math.Min(1.0, sw.ElapsedMilliseconds / 160.0), k = 1 - Math.Pow(1 - t, 3);
        Location = new Point(x0 + (int)Math.Round((x - x0) * k), y0 + (int)Math.Round((y - y0) * k));
        if (t >= 1) { anim.Stop(); SaveBounds(); }
      };
      anim.Start();
    }

    // full screen (the expand button)
    void SetFullScreen(bool on) {
      if (on == fullScreen) return;
      if (on) {
        beforeFullScreen = Bounds;
        stateBeforeFullScreen = WindowState;
        fullScreen = true;
        Screen s = Screen.FromHandle(Handle);
        WindowState = FormWindowState.Normal;
        FormBorderStyle = FormBorderStyle.None;
        Bounds = s.Bounds;
      } else {
        fullScreen = false;
        FormBorderStyle = FormBorderStyle.Sizable;
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0027);
        Bounds = beforeFullScreen;
        WindowState = stateBeforeFullScreen == FormWindowState.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
      }
    }

    protected override void OnResizeEnd(EventArgs e) { base.OnResizeEnd(e); Remember(); SaveBounds(); }
    protected override void OnResize(EventArgs e) {
      base.OnResize(e);
      Remember();
      // Minimized by Windows (Win+M, Win+Down, Show desktop): there is no taskbar button to bring it
      // back from, so go to the tray instead.
      if (WindowState == FormWindowState.Minimized && Visible && IsHandleCreated) BeginInvoke(new MethodInvoker(HideToTray));
    }
    protected override void OnMove(EventArgs e) { base.OnMove(e); Remember(); }
    void Remember() {
      if (IsHandleCreated && !fullScreen && WindowState == FormWindowState.Normal && !IsBig()) compactBounds = Bounds;
    }

    protected override void OnFormClosing(FormClosingEventArgs e) { SaveBounds(); base.OnFormClosing(e); }
    protected override void OnFormClosed(FormClosedEventArgs e) {
      keepAlive.Stop();
      tray.Visible = false;   // otherwise a dead icon stays in the tray until the mouse passes over it
      tray.Dispose();
      base.OnFormClosed(e);
    }

    // remembered size and position
    void SaveBounds() {
      if (fullScreen || WindowState != FormWindowState.Normal) return;
      Rectangle b = !compactBounds.IsEmpty ? compactBounds : Bounds;
      try { File.WriteAllText(stateFile, b.X + "," + b.Y + "," + b.Width + "," + b.Height); } catch { }
    }
    Rectangle LoadBounds() {
      try {
        string[] p = File.ReadAllText(stateFile).Split(',');
        Rectangle r = new Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
        foreach (Screen s in Screen.AllScreens) {
          Rectangle i = Rectangle.Intersect(s.WorkingArea, r);
          if (i.Width >= 100 && i.Height >= 10) return r;   // still on a connected screen
        }
      } catch { }
      return Rectangle.Empty;
    }

    // App icon (window, Alt+Tab and tray): a rising price line on a dark tile, ending in a bright
    // "live" dot. The same drawing as the page's favicon. Drawn at the exact size Windows asks for,
    // with a thicker line at tray sizes so it stays readable at 16 pixels.
    static Icon MakeIcon(int size) {
      if (size < 16) size = 16;
      float k = size / 32f;
      Bitmap bmp = new Bitmap(size, size, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
      using (Graphics g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.Clear(Color.Transparent);
        float r = 7 * k * 2;
        using (GraphicsPath path = new GraphicsPath()) {
          float m = size - 0.5f - r;
          path.AddArc(0, 0, r, r, 180, 90); path.AddArc(m, 0, r, r, 270, 90);
          path.AddArc(m, m, r, r, 0, 90); path.AddArc(0, m, r, r, 90, 90); path.CloseFigure();
          using (Brush bg = new SolidBrush(Color.FromArgb(26, 26, 25))) g.FillPath(bg, path);
          using (Pen rim = new Pen(Color.FromArgb(72, 72, 68), Math.Max(1f, k))) g.DrawPath(rim, path);   // keeps the tile visible on a dark taskbar
        }
        float w = Math.Max(3.2f * k, size <= 24 ? 2.2f : 0f);
        PointF[] pts = { new PointF(5 * k, 22 * k), new PointF(11 * k, 16 * k), new PointF(16 * k, 20 * k), new PointF(25 * k, 10 * k) };
        using (Pen pen = new Pen(Color.FromArgb(22, 178, 22), w)) {
          pen.StartCap = LineCap.Round; pen.EndCap = LineCap.Round; pen.LineJoin = LineJoin.Round;
          g.DrawLines(pen, pts);
        }
        float d = Math.Max(3.4f * k, size <= 24 ? 1.9f : 0f);
        using (Brush dot = new SolidBrush(Color.FromArgb(74, 222, 74))) g.FillEllipse(dot, pts[3].X - d, pts[3].Y - d, d * 2, d * 2);
      }
      IntPtr h = bmp.GetHicon();
      Icon icon = (Icon)Icon.FromHandle(h).Clone();
      DestroyIcon(h);
      bmp.Dispose();
      return icon;
    }

    // Win32
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct MINMAXINFO { public POINT ptReserved, ptMaxSize, ptMaxPosition, ptMinTrackSize, ptMaxTrackSize; }
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadLibrary(string path);

    // Returns "" on a normal close, or the reason the window could not be shown.
    public static string Run(string url, string dataDir, string loaderPath) {
      try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch { } // per-monitor DPI aware (v2)
      if (LoadLibrary(loaderPath) == IntPtr.Zero) return "could not load " + loaderPath;
      // One Ticker at a time: starting it again while it runs (for example from Start Ticker.cmd)
      // brings the running window back from the tray instead of opening a second one.
      bool first;
      EventWaitHandle showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\TickerApp.ShowWindow", out first);
      if (!first) { try { AllowSetForegroundWindow(-1); } catch { } showSignal.Set(); showSignal.Dispose(); return ""; }
      Application.EnableVisualStyles();
      TickerWindow w = new TickerWindow(url, dataDir);
      RegisteredWaitHandle wait = ThreadPool.RegisterWaitForSingleObject(showSignal, delegate { w.ShowFromOtherInstance(); }, null, -1, false);
      try { Application.Run(w); }
      finally { wait.Unregister(null); showSignal.Dispose(); }
      return w.Failed ?? "";
    }
  }
}
'@

if ($Browser) { Open-BrowserWindow; exit 0 }
try {
  New-Item -ItemType Directory -Force -Path $Data | Out-Null
  $sdk = Get-WebView2Sdk
  $core = Join-Path $sdk 'Microsoft.Web.WebView2.Core.dll'
  $forms = Join-Path $sdk 'Microsoft.Web.WebView2.WinForms.dll'
  # Compile the window once per version of this file and keep it next to the SDK.
  $sha = [Security.Cryptography.SHA256]::Create()
  $tag = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Source + $SdkVersion))) -replace '-', '').Substring(0, 12)
  $dll = Join-Path $sdk "TickerWindow-$tag.dll"
  Add-Type -LiteralPath $core, $forms
  if (-not (Test-Path -LiteralPath $dll)) {
    Add-Type -TypeDefinition $Source -Language CSharp -OutputAssembly $dll -OutputType Library `
      -ReferencedAssemblies System.Windows.Forms, System.Drawing, $core, $forms
  }
  Add-Type -LiteralPath $dll
  $result = [TickerApp.TickerWindow]::Run($Url, $Data, (Join-Path $sdk 'WebView2Loader.dll'))
  if ($result) { throw $result }
} catch {
  Write-Log ("Frameless window failed, using the browser window instead: " + $_.Exception.Message + "`r`n" + (($Error | Select-Object -First 6) -join "`r`n"))
  Open-BrowserWindow
}
