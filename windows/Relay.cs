// The local relay inside Ticker.exe: the same job server.ps1 and server.py do for the script version.
//
// It serves the app page (built into the .exe) and relays price requests to Yahoo Finance and news
// from Google News RSS, SEC EDGAR and Bluesky, because a web page is not allowed to call those sites
// directly. It listens on localhost only, relays only these fixed upstreams (never an open proxy), and
// lives exactly as long as the Ticker window.
using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace TickerApp {
  public sealed class Relay : IDisposable {
    const string UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
    static readonly string[] Ranges = { "1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y" };
    static readonly string[] Intervals = { "1m", "2m", "5m", "15m", "30m", "60m", "1d", "1wk" };

    readonly string spark, google, sec, bsky, secAgent;
    readonly byte[] page;
    HttpListener listener;
    Thread loop;

    public int Port { get; private set; }
    public string Url { get { return "http://localhost:" + Port + "/"; } }

    public Relay() {
      // Test hooks, the same as server.py's: point the relay at a mock feed.
      string up = Environment.GetEnvironmentVariable("TICKER_UPSTREAM");
      string news = Environment.GetEnvironmentVariable("TICKER_NEWS_UPSTREAM");
      string ua = Environment.GetEnvironmentVariable("TICKER_SEC_UA");
      spark = string.IsNullOrEmpty(up) ? "https://query1.finance.yahoo.com/v7/finance/spark" : up;
      google = (string.IsNullOrEmpty(news) ? "https://news.google.com/rss/search?" : news + "/google?") + "hl=en-US&gl=US&ceid=US:en&q=";
      sec = (string.IsNullOrEmpty(news) ? "https://www.sec.gov/cgi-bin/browse-edgar?" : news + "/sec?") + "action=getcompany&type=8-K&dateb=&owner=include&count=10&output=atom&CIK=";
      bsky = (string.IsNullOrEmpty(news) ? "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?" : news + "/bsky?") + "limit=10&filter=posts_no_replies&actor=";
      secAgent = string.IsNullOrEmpty(ua) ? "TickerApp/1.0 (personal stock watcher; github.com/klippaul/market-watcher)" : ua;

      using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("index.html"))
      using (MemoryStream ms = new MemoryStream()) { s.CopyTo(ms); page = ms.ToArray(); }

      try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }
      ServicePointManager.DefaultConnectionLimit = Math.Max(ServicePointManager.DefaultConnectionLimit, 16);
    }

    // Listens on the first free port from 'first'. The page keeps its saved watchlist, scorecard and
    // prices per address, so the usual port (the same one the script version used) comes first.
    public void Start(int first) {
      for (int p = first; p < first + 20; p++) {
        if (PortBusy(p)) continue;
        HttpListener l = new HttpListener();
        l.Prefixes.Add("http://localhost:" + p + "/");
        try { l.Start(); } catch { try { l.Close(); } catch { } continue; }
        listener = l;
        Port = p;
        loop = new Thread(Serve);
        loop.IsBackground = true;
        loop.Name = "Ticker relay";
        loop.Start();
        return;
      }
      throw new InvalidOperationException("Could not find a free local port near " + first + ".");
    }

    static bool PortBusy(int p) {
      foreach (IPAddress ip in new[] { IPAddress.Loopback, IPAddress.IPv6Loopback }) {
        try {
          using (TcpClient c = new TcpClient(ip.AddressFamily)) {
            if (c.ConnectAsync(ip, p).Wait(250) && c.Connected) return true;
          }
        } catch { }
      }
      return false;
    }

    void Serve() {
      while (true) {
        HttpListenerContext ctx;
        try { ctx = listener.GetContext(); } catch { return; }   // stopped
        ThreadPool.QueueUserWorkItem(delegate {
          try { Handle(ctx); } catch { try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch { } }
        });
      }
    }

    void Handle(HttpListenerContext ctx) {
      string path = ctx.Request.Url.AbsolutePath;
      if (ctx.Request.HttpMethod != "GET") { SendText(ctx, 405, "text/plain", "Method not allowed"); return; }
      if (path == "/" || path == "/index.html") Send(ctx, 200, "text/html; charset=utf-8", page);
      else if (path == "/api/ping") SendText(ctx, 200, "application/json", "{\"app\":\"ticker-app\",\"host\":\"exe\"}");
      else if (path == "/api/spark") Spark(ctx);
      else if (path == "/api/news") News(ctx);
      else SendText(ctx, 404, "text/plain", "Not found");
    }

    void Spark(HttpListenerContext ctx) {
      string symbols = ctx.Request.QueryString["symbols"] ?? "";
      string range = ctx.Request.QueryString["range"] ?? "";
      string interval = ctx.Request.QueryString["interval"] ?? "";
      if (!Regex.IsMatch(symbols, @"^[A-Za-z0-9.,^=\-]{1,300}$") || !Ranges.Contains(range) || !Intervals.Contains(interval)) {
        SendText(ctx, 400, "application/json", "{\"error\":\"bad request\"}");
        return;
      }
      string target = spark + "?symbols=" + Uri.EscapeDataString(symbols).Replace("%2C", ",") + "&range=" + range + "&interval=" + interval;
      if (ctx.Request.QueryString["prepost"] == "1") target += "&includePrePost=true";   // pre-market and after-hours trades, asked for while the market is closed
      Pass(ctx, target, UserAgent, "application/json", "application/json");
    }

    void News(HttpListenerContext ctx) {
      string src = ctx.Request.QueryString["src"] ?? "";
      string q = ctx.Request.QueryString["q"] ?? "";
      bool ok = (src == "google" && q.Length > 0 && q.Length <= 1800) ||
                (src == "sec" && Regex.IsMatch(q, @"^[A-Za-z0-9.\-]{1,10}$")) ||
                (src == "bsky" && Regex.IsMatch(q, @"^[A-Za-z0-9.\-]{3,100}$"));
      if (!ok) { SendText(ctx, 400, "application/json", "{\"error\":\"bad request\"}"); return; }
      string upstream = src == "google" ? google : src == "sec" ? sec : bsky;
      string type = src == "bsky" ? "application/json" : "application/xml; charset=utf-8";
      Pass(ctx, upstream + Uri.EscapeDataString(q), src == "sec" ? secAgent : UserAgent, "*/*", type);
    }

    static void Pass(HttpListenerContext ctx, string target, string agent, string accept, string type) {
      HttpWebResponse resp = null;
      try {
        HttpWebRequest req = (HttpWebRequest)WebRequest.Create(target);
        req.UserAgent = agent;
        req.Accept = accept;
        req.Timeout = 15000;
        req.ReadWriteTimeout = 15000;
        req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
        resp = (HttpWebResponse)req.GetResponse();
      } catch (WebException ex) {
        resp = ex.Response as HttpWebResponse;   // the site answered with an error status; pass it through
        if (resp == null) {
          SendText(ctx, 502, "application/json", "{\"error\":\"" + Regex.Replace(ex.Message, "[\"\\\\\r\n]", " ") + "\"}");
          return;
        }
      } catch (Exception ex) {
        SendText(ctx, 502, "application/json", "{\"error\":\"" + Regex.Replace(ex.Message, "[\"\\\\\r\n]", " ") + "\"}");
        return;
      }
      byte[] body;
      int code;
      using (resp) {
        code = (int)resp.StatusCode;
        using (Stream s = resp.GetResponseStream())
        using (MemoryStream ms = new MemoryStream()) { s.CopyTo(ms); body = ms.ToArray(); }
      }
      Send(ctx, code, type, body);
    }

    static void SendText(HttpListenerContext ctx, int code, string type, string text) {
      Send(ctx, code, type, Encoding.UTF8.GetBytes(text));
    }

    static void Send(HttpListenerContext ctx, int code, string type, byte[] body) {
      HttpListenerResponse r = ctx.Response;
      r.StatusCode = code;
      r.ContentType = type;
      r.Headers["Cache-Control"] = "no-store";
      r.ContentLength64 = body.Length;
      r.OutputStream.Write(body, 0, body.Length);
      r.OutputStream.Close();
    }

    public void Dispose() {
      try { if (listener != null) listener.Close(); } catch { }
    }
  }
}
