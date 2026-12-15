using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace MapBuilderLauncher
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm(args));
        }
    }

    public class LauncherForm : Form
    {
        private readonly string rootDir;
        private readonly string dataDir;
        private readonly string autosaveDir;
        private readonly string stampsDir;
        private readonly string exportsDir;
        private readonly object fileLock = new object();

        private TcpListener listener;
        private volatile bool running = true;
        private int activePort = 8787;
        private List<string> lanUrls = new List<string>();

        private Label lblStatus;
        private TextBox txtLanUrl;
        private Label lblLastSync;

        public LauncherForm(string[] args)
        {
            rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            dataDir = Path.Combine(rootDir, "userdata");
            autosaveDir = Path.Combine(dataDir, "autosave");
            stampsDir = Path.Combine(dataDir, "stamps");
            exportsDir = Path.Combine(dataDir, "exports");

            Directory.CreateDirectory(dataDir);
            Directory.CreateDirectory(autosaveDir);
            Directory.CreateDirectory(stampsDir);
            Directory.CreateDirectory(exportsDir);

            StartLocalServer();
            BuildUI();

            bool noOpen = false;
            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    if (args[i] == "--no-open") noOpen = true;
                }
            }
            if (!noOpen)
            {
                this.Shown += delegate { OpenAppWindow(); };
            }
        }

        private void BuildUI()
        {
            this.Text = "MapBuilder Suite — 로컬 앱 & Wi-Fi 동기화 런처";
            this.ClientSize = new Size(460, 276);
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = Color.FromArgb(17, 22, 33);
            this.ForeColor = Color.FromArgb(241, 245, 249);

            try
            {
                this.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            Font titleFont = new Font("Malgun Gothic", 12.5f, FontStyle.Bold);
            Font boldFont = new Font("Malgun Gothic", 9.5f, FontStyle.Bold);
            Font regFont = new Font("Malgun Gothic", 9.0f, FontStyle.Regular);
            Font monoFont = new Font("Consolas", 10.0f, FontStyle.Bold);

            Label lblTitle = new Label();
            lblTitle.Text = "MapBuilder Suite 런처";
            lblTitle.Font = titleFont;
            lblTitle.ForeColor = Color.FromArgb(245, 185, 66);
            lblTitle.Location = new Point(20, 16);
            lblTitle.AutoSize = true;
            this.Controls.Add(lblTitle);

            lblStatus = new Label();
            lblStatus.Text = string.Format("● 로컬 서버 실행 중 (포트 {0})", activePort);
            lblStatus.Font = regFont;
            lblStatus.ForeColor = Color.FromArgb(110, 231, 183);
            lblStatus.Location = new Point(22, 44);
            lblStatus.AutoSize = true;
            this.Controls.Add(lblStatus);

            Button btnOpenApp = new Button();
            btnOpenApp.Text = "MapBuilder 앱 창 열기";
            btnOpenApp.Font = boldFont;
            btnOpenApp.Location = new Point(20, 74);
            btnOpenApp.Size = new Size(265, 42);
            btnOpenApp.FlatStyle = FlatStyle.Flat;
            btnOpenApp.BackColor = Color.FromArgb(37, 99, 235);
            btnOpenApp.ForeColor = Color.White;
            btnOpenApp.FlatAppearance.BorderColor = Color.FromArgb(96, 165, 250);
            btnOpenApp.Cursor = Cursors.Hand;
            btnOpenApp.Click += delegate { OpenAppWindow(); };
            this.Controls.Add(btnOpenApp);

            Button btnOpenFolder = new Button();
            btnOpenFolder.Text = "저장 폴더 열기";
            btnOpenFolder.Font = regFont;
            btnOpenFolder.Location = new Point(295, 74);
            btnOpenFolder.Size = new Size(145, 42);
            btnOpenFolder.FlatStyle = FlatStyle.Flat;
            btnOpenFolder.BackColor = Color.FromArgb(30, 41, 59);
            btnOpenFolder.ForeColor = Color.FromArgb(226, 232, 240);
            btnOpenFolder.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
            btnOpenFolder.Cursor = Cursors.Hand;
            btnOpenFolder.Click += delegate
            {
                try { Process.Start("explorer.exe", dataDir); } catch { }
            };
            this.Controls.Add(btnOpenFolder);

            Label lblWifiHeader = new Label();
            lblWifiHeader.Text = "아이패드 자동 동기화 주소 (같은 Wi-Fi 연결 시 Safari에 입력):";
            lblWifiHeader.Font = regFont;
            lblWifiHeader.ForeColor = Color.FromArgb(148, 163, 184);
            lblWifiHeader.Location = new Point(20, 132);
            lblWifiHeader.AutoSize = true;
            this.Controls.Add(lblWifiHeader);

            txtLanUrl = new TextBox();
            txtLanUrl.ReadOnly = true;
            txtLanUrl.Font = monoFont;
            txtLanUrl.BackColor = Color.FromArgb(11, 15, 23);
            txtLanUrl.ForeColor = Color.FromArgb(252, 211, 77);
            txtLanUrl.BorderStyle = BorderStyle.FixedSingle;
            txtLanUrl.Location = new Point(20, 156);
            txtLanUrl.Size = new Size(330, 28);
            txtLanUrl.Text = lanUrls.Count > 0 ? lanUrls[0] : ("http://127.0.0.1:" + activePort);
            this.Controls.Add(txtLanUrl);

            Button btnCopy = new Button();
            btnCopy.Text = "복사";
            btnCopy.Font = regFont;
            btnCopy.Location = new Point(358, 154);
            btnCopy.Size = new Size(82, 29);
            btnCopy.FlatStyle = FlatStyle.Flat;
            btnCopy.BackColor = Color.FromArgb(30, 41, 59);
            btnCopy.ForeColor = Color.White;
            btnCopy.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
            btnCopy.Cursor = Cursors.Hand;
            btnCopy.Click += delegate
            {
                try
                {
                    Clipboard.SetText(txtLanUrl.Text);
                    UpdateSyncLog("클립보드에 아이패드 접속 주소를 복사했습니다.");
                }
                catch { }
            };
            this.Controls.Add(btnCopy);

            lblLastSync = new Label();
            lblLastSync.Text = "동기화 대기 중 — 이 창을 켜두면 PC와 아이패드가 실시간 동기화됩니다.";
            lblLastSync.Font = new Font("Malgun Gothic", 8.5f, FontStyle.Regular);
            lblLastSync.ForeColor = Color.FromArgb(148, 163, 184);
            lblLastSync.Location = new Point(20, 200);
            lblLastSync.Size = new Size(420, 36);
            this.Controls.Add(lblLastSync);

            Label lblFoot = new Label();
            lblFoot.Text = "친구 배포 시 이 폴더 전체를 압축(.zip)해 전달하면 설치 없이 바로 실행됩니다.";
            lblFoot.Font = new Font("Malgun Gothic", 8.0f, FontStyle.Regular);
            lblFoot.ForeColor = Color.FromArgb(100, 116, 139);
            lblFoot.Location = new Point(20, 242);
            lblFoot.AutoSize = true;
            this.Controls.Add(lblFoot);
        }

        private void UpdateSyncLog(string msg)
        {
            if (lblLastSync == null || lblLastSync.IsDisposed) return;
            if (this.InvokeRequired)
            {
                try { this.BeginInvoke(new Action<string>(UpdateSyncLog), msg); } catch { }
                return;
            }
            lblLastSync.Text = string.Format("[{0}] {1}", DateTime.Now.ToString("HH:mm:ss"), msg);
        }

        private void OpenAppWindow()
        {
            string url = string.Format("http://127.0.0.1:{0}/index.html", activePort);
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i]))
                {
                    try
                    {
                        ProcessStartInfo psi = new ProcessStartInfo();
                        psi.FileName = candidates[i];
                        psi.Arguments = "--app=" + url;
                        psi.UseShellExecute = false;
                        Process.Start(psi);
                        return;
                    }
                    catch { }
                }
            }

            try { Process.Start(url); } catch { }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            running = false;
            try { if (listener != null) listener.Stop(); } catch { }
            base.OnFormClosing(e);
        }

        private void StartLocalServer()
        {
            for (int p = 8787; p <= 8799; p++)
            {
                try
                {
                    TcpListener tl = new TcpListener(IPAddress.Any, p);
                    tl.Start();
                    listener = tl;
                    activePort = p;
                    break;
                }
                catch { }
            }

            lanUrls = DetectLanUrls(activePort);

            Thread acceptThread = new Thread(AcceptLoop);
            acceptThread.IsBackground = true;
            acceptThread.Start();
        }

        private List<string> DetectLanUrls(int port)
        {
            List<string> list = new List<string>();
            try
            {
                NetworkInterface[] nics = NetworkInterface.GetAllNetworkInterfaces();
                for (int i = 0; i < nics.Length; i++)
                {
                    NetworkInterface nic = nics[i];
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    IPInterfaceProperties props = nic.GetIPProperties();
                    foreach (UnicastIPAddressInformation ua in props.UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ua.Address))
                        {
                            string ip = ua.Address.ToString();
                            if (!ip.StartsWith("169.254."))
                            {
                                string u = string.Format("http://{0}:{1}", ip, port);
                                if (ip.StartsWith("192.168.") || ip.StartsWith("10."))
                                    list.Insert(0, u);
                                else
                                    list.Add(u);
                            }
                        }
                    }
                }
            }
            catch { }
            return list;
        }

        private void AcceptLoop()
        {
            while (running && listener != null)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(HandleClient, client);
                }
                catch
                {
                    if (!running) break;
                }
            }
        }

        private void HandleClient(object stateObj)
        {
            TcpClient client = (TcpClient)stateObj;
            try
            {
                client.ReceiveTimeout = 20000;
                client.SendTimeout = 20000;
                using (NetworkStream ns = client.GetStream())
                {
                    ProcessHttpRequest(ns);
                }
            }
            catch { }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private void ProcessHttpRequest(NetworkStream ns)
        {
            // Read headers up to \r\n\r\n cleanly byte-by-byte into MemoryStream
            MemoryStream headerMs = new MemoryStream();
            int matchState = 0;
            while (headerMs.Length < 65536)
            {
                int b = ns.ReadByte();
                if (b < 0) return;
                headerMs.WriteByte((byte)b);
                if ((matchState == 0 && b == '\r') ||
                    (matchState == 1 && b == '\n') ||
                    (matchState == 2 && b == '\r') ||
                    (matchState == 3 && b == '\n'))
                {
                    matchState++;
                    if (matchState == 4) break;
                }
                else
                {
                    matchState = (b == '\r') ? 1 : 0;
                }
            }

            string headerText = Encoding.UTF8.GetString(headerMs.ToArray());
            string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
            if (lines.Length == 0) return;

            string[] reqParts = lines[0].Split(' ');
            if (reqParts.Length < 2) return;
            string method = reqParts[0].ToUpperInvariant();
            string rawUrl = reqParts[1];

            Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                if (colon > 0)
                {
                    headers[lines[i].Substring(0, colon).Trim()] = lines[i].Substring(colon + 1).Trim();
                }
            }

            int contentLength = 0;
            string clVal;
            if (headers.TryGetValue("Content-Length", out clVal))
            {
                int.TryParse(clVal, out contentLength);
            }

            byte[] body = new byte[contentLength];
            int totalRead = 0;
            while (totalRead < contentLength)
            {
                int r = ns.Read(body, totalRead, contentLength - totalRead);
                if (r <= 0) break;
                totalRead += r;
            }

            if (method == "OPTIONS")
            {
                WriteResponse(ns, 204, "No Content", "text/plain", new byte[0]);
                return;
            }

            int qIdx = rawUrl.IndexOf('?');
            string pathname = qIdx >= 0 ? rawUrl.Substring(0, qIdx) : rawUrl;

            if (pathname == "/api/ping" && method == "GET")
            {
                lanUrls = DetectLanUrls(activePort);
                StringBuilder sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"port\":").Append(activePort).Append(",\"lanUrls\":[");
                for (int i = 0; i < lanUrls.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.Append("\"").Append(JsonEscape(lanUrls[i])).Append("\"");
                }
                sb.Append("]}");
                WriteJson(ns, 200, sb.ToString());
                return;
            }

            if (pathname == "/api/autosave" && method == "GET")
            {
                WriteJson(ns, 200, BuildMetaListJson(autosaveDir));
                return;
            }

            if (pathname.StartsWith("/api/autosave/"))
            {
                string key = Uri.UnescapeDataString(pathname.Substring("/api/autosave/".Length));
                HandleStoreItem(ns, method, autosaveDir, key, headers, body, "지도 데이터");
                return;
            }

            if (pathname == "/api/stamps" && method == "GET")
            {
                WriteJson(ns, 200, BuildMetaListJson(stampsDir));
                return;
            }

            if (pathname.StartsWith("/api/stamps/"))
            {
                string key = Uri.UnescapeDataString(pathname.Substring("/api/stamps/".Length));
                HandleStoreItem(ns, method, stampsDir, key, headers, body, "커스텀 스탬프");
                return;
            }

            if (pathname == "/api/export-wsmap" && method == "POST")
            {
                string rawName = "worldstudio_export.wsmap.json";
                string hdrName;
                if (headers.TryGetValue("X-Filename", out hdrName) && !string.IsNullOrEmpty(hdrName))
                {
                    rawName = Uri.UnescapeDataString(hdrName);
                }
                foreach (char ic in Path.GetInvalidFileNameChars())
                {
                    rawName = rawName.Replace(ic, '_');
                }
                string outPath = Path.Combine(exportsDir, rawName);
                lock (fileLock)
                {
                    File.WriteAllBytes(outPath, body);
                }
                UpdateSyncLog("WorldStudio 연동 파일 저장됨: " + rawName);
                WriteJson(ns, 200, "{\"ok\":true}");
                return;
            }

            // Static file serving
            string relPath = Uri.UnescapeDataString(pathname);
            if (relPath == "/" || relPath == "") relPath = "/index.html";
            relPath = relPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string fullPath = Path.GetFullPath(Path.Combine(rootDir, relPath));

            if (!fullPath.StartsWith(rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                WriteJson(ns, 404, "{\"error\":\"Not found\"}");
                return;
            }

            byte[] fileBytes = File.ReadAllBytes(fullPath);
            WriteResponse(ns, 200, "OK", GetMimeType(Path.GetExtension(fullPath)), fileBytes);
        }

        private void HandleStoreItem(NetworkStream ns, string method, string dir, string key, Dictionary<string, string> headers, byte[] body, string label)
        {
            string sid = SafeId(key);
            string jsonPath = Path.Combine(dir, sid + ".json");
            string metaPath = Path.Combine(dir, sid + ".meta");

            if (method == "GET")
            {
                byte[] data;
                lock (fileLock)
                {
                    if (!File.Exists(jsonPath))
                    {
                        WriteJson(ns, 404, "{\"error\":\"Not found\"}");
                        return;
                    }
                    data = File.ReadAllBytes(jsonPath);
                }
                WriteResponse(ns, 200, "OK", "application/json; charset=utf-8", data);
                return;
            }

            if (method == "PUT" || method == "POST")
            {
                string tsStr = "";
                headers.TryGetValue("X-Updated-At", out tsStr);
                if (string.IsNullOrEmpty(tsStr))
                {
                    long ms = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
                    tsStr = ms.ToString();
                }

                string tmpPath = jsonPath + ".tmp";
                lock (fileLock)
                {
                    File.WriteAllBytes(tmpPath, body);
                    if (File.Exists(jsonPath)) File.Delete(jsonPath);
                    File.Move(tmpPath, jsonPath);
                    File.WriteAllText(metaPath, key + "\n" + tsStr, Encoding.UTF8);
                }
                UpdateSyncLog(string.Format("{0} 자동 동기화 완료 ({1})", label, key));
                WriteJson(ns, 200, "{\"ok\":true}");
                return;
            }

            if (method == "DELETE")
            {
                lock (fileLock)
                {
                    if (File.Exists(jsonPath)) File.Delete(jsonPath);
                    if (File.Exists(metaPath)) File.Delete(metaPath);
                }
                UpdateSyncLog(string.Format("{0} 삭제 동기화됨 ({1})", label, key));
                WriteJson(ns, 200, "{\"ok\":true}");
                return;
            }
        }

        private string BuildMetaListJson(string dir)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"items\":[");
            bool first = true;
            lock (fileLock)
            {
                if (Directory.Exists(dir))
                {
                    string[] files = Directory.GetFiles(dir, "*.meta");
                    for (int i = 0; i < files.Length; i++)
                    {
                        try
                        {
                            string[] lines = File.ReadAllLines(files[i], Encoding.UTF8);
                            if (lines.Length >= 1 && !string.IsNullOrEmpty(lines[0]))
                            {
                                long ts = 0;
                                if (lines.Length >= 2) long.TryParse(lines[1], out ts);
                                if (!first) sb.Append(",");
                                first = false;
                                sb.Append("{\"key\":\"").Append(JsonEscape(lines[0])).Append("\",\"updatedAt\":").Append(ts).Append("}");
                            }
                        }
                        catch { }
                    }
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static string SafeId(string raw)
        {
            string b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(raw ?? "default"));
            return b64.Replace('+', '-').Replace('/', '_').TrimEnd('=');
        }

        private static string JsonEscape(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "\\n");
        }

        private static string GetMimeType(string ext)
        {
            if (ext == null) return "application/octet-stream";
            switch (ext.ToLowerInvariant())
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".webmanifest": return "application/manifest+json; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".svg": return "image/svg+xml";
                case ".ico": return "image/x-icon";
                default: return "application/octet-stream";
            }
        }

        private static void WriteJson(NetworkStream ns, int code, string json)
        {
            WriteResponse(ns, code, code == 200 ? "OK" : "Error", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
        }

        private static void WriteResponse(NetworkStream ns, int code, string statusText, string contentType, byte[] body)
        {
            StringBuilder hdr = new StringBuilder();
            hdr.AppendFormat("HTTP/1.1 {0} {1}\r\n", code, statusText);
            hdr.AppendFormat("Content-Type: {0}\r\n", contentType);
            hdr.AppendFormat("Content-Length: {0}\r\n", body.Length);
            hdr.Append("Cache-Control: no-store\r\n");
            hdr.Append("Access-Control-Allow-Origin: *\r\n");
            hdr.Append("Access-Control-Allow-Methods: GET, PUT, POST, DELETE, OPTIONS\r\n");
            hdr.Append("Access-Control-Allow-Headers: Content-Type, X-Updated-At, X-Filename\r\n");
            hdr.Append("Connection: close\r\n\r\n");

            byte[] hdrBytes = Encoding.ASCII.GetBytes(hdr.ToString());
            ns.Write(hdrBytes, 0, hdrBytes.Length);
            if (body.Length > 0)
            {
                ns.Write(body, 0, body.Length);
            }
            ns.Flush();
        }
    }
}
