using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace WorldStudioLauncher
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

    public class WorldMetaEntry
    {
        public string WorldId;
        public string Title;
        public string UpdatedAt;
        public int Revision;
    }

    public class LauncherForm : Form
    {
        private readonly string rootDir;
        private readonly string dataDir;
        private readonly string wsWorldsDir;
        private readonly string wsAssetsDir;
        private readonly string wsPinFile;
        private readonly string wsRequirePinFile;
        private readonly string mbAutosaveDir;
        private readonly string mbStampsDir;
        private readonly string mbExportsDir;
        private readonly string legacyMbExportsDir;
        private readonly object syncLock = new object();

        private readonly Dictionary<string, WorldMetaEntry> worldIndex = new Dictionary<string, WorldMetaEntry>();
        private readonly Dictionary<string, string> deletedWorlds = new Dictionary<string, string>();
        private readonly HashSet<string> assetIds = new HashSet<string>();

        private TcpListener listener;
        private volatile bool running = true;
        private volatile bool requirePinLock = false;
        private int activePort = 8780;
        private string hubPin = "000000";
        private List<string> lanUrls = new List<string>();

        private Label lblStatus;
        private TextBox txtLanUrl;
        private Label lblPinValue;
        private Label lblLastSync;

        public LauncherForm(string[] args)
        {
            rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            dataDir = Path.Combine(rootDir, "userdata");
            wsWorldsDir = Path.Combine(dataDir, "ws_worlds");
            wsAssetsDir = Path.Combine(dataDir, "ws_assets");
            wsPinFile = Path.Combine(dataDir, "ws_pin.txt");
            wsRequirePinFile = Path.Combine(dataDir, "ws_require_pin.txt");
            mbAutosaveDir = Path.Combine(dataDir, "autosave");
            mbStampsDir = Path.Combine(dataDir, "stamps");
            mbExportsDir = Path.Combine(dataDir, "exports");
            legacyMbExportsDir = Path.Combine(Path.Combine(rootDir, "mapbuilder"), Path.Combine("userdata", "exports"));

            Directory.CreateDirectory(dataDir);
            Directory.CreateDirectory(wsWorldsDir);
            Directory.CreateDirectory(wsAssetsDir);
            Directory.CreateDirectory(mbAutosaveDir);
            Directory.CreateDirectory(mbStampsDir);
            Directory.CreateDirectory(mbExportsDir);

            LoadOrCreatePin();
            HydrateExistingIndexFromDisk();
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
                this.Shown += delegate { OpenAppWindow("/WorldStudio/index.html"); };
            }
        }

        private void LoadOrCreatePin()
        {
            try
            {
                if (File.Exists(wsRequirePinFile))
                {
                    requirePinLock = File.ReadAllText(wsRequirePinFile, Encoding.UTF8).Trim() == "1";
                }
                if (File.Exists(wsPinFile))
                {
                    string p = File.ReadAllText(wsPinFile, Encoding.UTF8).Trim();
                    if (p.Length == 6)
                    {
                        hubPin = p;
                        return;
                    }
                }
            }
            catch { }
            RegeneratePin();
        }

        private void RegeneratePin()
        {
            byte[] rnd = new byte[4];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(rnd);
            }
            int val = (Math.Abs(BitConverter.ToInt32(rnd, 0)) % 900000) + 100000;
            hubPin = val.ToString();
            try { File.WriteAllText(wsPinFile, hubPin, Encoding.UTF8); } catch { }
        }

        private void HydrateExistingIndexFromDisk()
        {
            lock (syncLock)
            {
                try
                {
                    foreach (string mf in Directory.GetFiles(wsWorldsDir, "*.wmeta"))
                    {
                        string[] lines = File.ReadAllLines(mf, Encoding.UTF8);
                        if (lines.Length >= 4)
                        {
                            int rev = 1;
                            int.TryParse(lines[3], out rev);
                            WorldMetaEntry entry = new WorldMetaEntry();
                            entry.WorldId = lines[0];
                            entry.Title = lines[1];
                            entry.UpdatedAt = lines[2];
                            entry.Revision = rev;
                            worldIndex[entry.WorldId] = entry;
                        }
                    }
                    foreach (string df in Directory.GetFiles(wsWorldsDir, "*.wtomb"))
                    {
                        string[] lines = File.ReadAllLines(df, Encoding.UTF8);
                        if (lines.Length >= 2)
                        {
                            deletedWorlds[lines[0]] = lines[1];
                        }
                    }
                    foreach (string af in Directory.GetFiles(wsAssetsDir, "*.ameta"))
                    {
                        string aid = File.ReadAllText(af, Encoding.UTF8).Trim();
                        if (!string.IsNullOrEmpty(aid)) assetIds.Add(aid);
                    }
                }
                catch { }
            }
        }

        private void BuildUI()
        {
            this.Text = "WorldStudio — 로컬 앱 & Wi-Fi 자동 동기화 런처";
            this.ClientSize = new Size(496, 336);
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = Color.FromArgb(16, 20, 29);
            this.ForeColor = Color.FromArgb(241, 245, 249);

            try
            {
                this.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            Font titleFont = new Font("Malgun Gothic", 13.0f, FontStyle.Bold);
            Font boldFont = new Font("Malgun Gothic", 9.5f, FontStyle.Bold);
            Font regFont = new Font("Malgun Gothic", 9.0f, FontStyle.Regular);
            Font monoFont = new Font("Consolas", 10.5f, FontStyle.Bold);
            Font pinFont = new Font("Consolas", 13.5f, FontStyle.Bold);

            Label lblTitle = new Label();
            lblTitle.Text = "WorldStudio + MapBuilder 통합 런처";
            lblTitle.Font = titleFont;
            lblTitle.ForeColor = Color.FromArgb(212, 168, 83);
            lblTitle.Location = new Point(20, 16);
            lblTitle.AutoSize = true;
            this.Controls.Add(lblTitle);

            lblStatus = new Label();
            lblStatus.Text = string.Format("실행 중 (포트 {0}) — 같은 Wi-Fi 연결 시 폰·아이패드 자동 동기화", activePort);
            lblStatus.Font = regFont;
            lblStatus.ForeColor = Color.FromArgb(110, 231, 183);
            lblStatus.Location = new Point(22, 44);
            lblStatus.AutoSize = true;
            this.Controls.Add(lblStatus);

            Button btnOpenWs = new Button();
            btnOpenWs.Text = "WorldStudio 열기";
            btnOpenWs.Font = boldFont;
            btnOpenWs.Location = new Point(20, 74);
            btnOpenWs.Size = new Size(190, 42);
            btnOpenWs.FlatStyle = FlatStyle.Flat;
            btnOpenWs.BackColor = Color.FromArgb(184, 125, 43);
            btnOpenWs.ForeColor = Color.White;
            btnOpenWs.FlatAppearance.BorderColor = Color.FromArgb(232, 188, 108);
            btnOpenWs.Cursor = Cursors.Hand;
            btnOpenWs.Click += delegate { OpenAppWindow("/WorldStudio/index.html"); };
            this.Controls.Add(btnOpenWs);

            Button btnOpenMb = new Button();
            btnOpenMb.Text = "MapBuilder 열기";
            btnOpenMb.Font = boldFont;
            btnOpenMb.Location = new Point(218, 74);
            btnOpenMb.Size = new Size(146, 42);
            btnOpenMb.FlatStyle = FlatStyle.Flat;
            btnOpenMb.BackColor = Color.FromArgb(30, 41, 59);
            btnOpenMb.ForeColor = Color.FromArgb(226, 232, 240);
            btnOpenMb.FlatAppearance.BorderColor = Color.FromArgb(71, 85, 105);
            btnOpenMb.Cursor = Cursors.Hand;
            btnOpenMb.Click += delegate { OpenAppWindow("/mapbuilder/index.html"); };
            this.Controls.Add(btnOpenMb);

            Button btnOpenFolder = new Button();
            btnOpenFolder.Text = "저장 폴더";
            btnOpenFolder.Font = regFont;
            btnOpenFolder.Location = new Point(372, 74);
            btnOpenFolder.Size = new Size(104, 42);
            btnOpenFolder.FlatStyle = FlatStyle.Flat;
            btnOpenFolder.BackColor = Color.FromArgb(26, 33, 48);
            btnOpenFolder.ForeColor = Color.FromArgb(203, 213, 225);
            btnOpenFolder.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
            btnOpenFolder.Cursor = Cursors.Hand;
            btnOpenFolder.Click += delegate
            {
                try { Process.Start("explorer.exe", dataDir); } catch { }
            };
            this.Controls.Add(btnOpenFolder);

            Label lblWifiHeader = new Label();
            lblWifiHeader.Text = "안드로이드 앱(.apk) / 아이패드(Safari -> 홈 화면에 추가) 연결 정보:";
            lblWifiHeader.Font = regFont;
            lblWifiHeader.ForeColor = Color.FromArgb(148, 163, 184);
            lblWifiHeader.Location = new Point(20, 132);
            lblWifiHeader.AutoSize = true;
            this.Controls.Add(lblWifiHeader);

            string baseLan = lanUrls.Count > 0 ? lanUrls[0] : ("http://127.0.0.1:" + activePort);
            txtLanUrl = new TextBox();
            txtLanUrl.ReadOnly = true;
            txtLanUrl.Font = monoFont;
            txtLanUrl.BackColor = Color.FromArgb(11, 14, 21);
            txtLanUrl.ForeColor = Color.FromArgb(252, 211, 77);
            txtLanUrl.BorderStyle = BorderStyle.FixedSingle;
            txtLanUrl.Location = new Point(20, 156);
            txtLanUrl.Size = new Size(364, 28);
            txtLanUrl.Text = requirePinLock ? (baseLan + "/?pin=" + hubPin) : baseLan;
            this.Controls.Add(txtLanUrl);

            Button btnCopy = new Button();
            btnCopy.Text = "주소 복사";
            btnCopy.Font = regFont;
            btnCopy.Location = new Point(392, 154);
            btnCopy.Size = new Size(84, 29);
            btnCopy.FlatStyle = FlatStyle.Flat;
            btnCopy.BackColor = Color.FromArgb(30, 41, 59);
            btnCopy.ForeColor = Color.White;
            btnCopy.FlatAppearance.BorderColor = Color.FromArgb(71, 85, 105);
            btnCopy.Cursor = Cursors.Hand;
            btnCopy.Click += delegate
            {
                try
                {
                    Clipboard.SetText(txtLanUrl.Text);
                    UpdateSyncLog("연결 주소를 클립보드에 복사했습니다.");
                }
                catch { }
            };
            this.Controls.Add(btnCopy);

            Label lblPinCaption = new Label();
            lblPinCaption.Text = "보안 6자리 PIN :";
            lblPinCaption.Font = regFont;
            lblPinCaption.ForeColor = Color.FromArgb(148, 163, 184);
            lblPinCaption.Location = new Point(20, 198);
            lblPinCaption.AutoSize = true;
            this.Controls.Add(lblPinCaption);

            lblPinValue = new Label();
            lblPinValue.Text = hubPin;
            lblPinValue.Font = pinFont;
            lblPinValue.ForeColor = Color.FromArgb(110, 231, 183);
            lblPinValue.Location = new Point(128, 194);
            lblPinValue.AutoSize = true;
            this.Controls.Add(lblPinValue);

            Button btnNewPin = new Button();
            btnNewPin.Text = "PIN 재발급";
            btnNewPin.Font = new Font("Malgun Gothic", 8.2f, FontStyle.Regular);
            btnNewPin.Location = new Point(222, 194);
            btnNewPin.Size = new Size(82, 25);
            btnNewPin.FlatStyle = FlatStyle.Flat;
            btnNewPin.BackColor = Color.FromArgb(26, 33, 48);
            btnNewPin.ForeColor = Color.FromArgb(203, 213, 225);
            btnNewPin.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
            btnNewPin.Cursor = Cursors.Hand;
            btnNewPin.Click += delegate
            {
                RegeneratePin();
                lblPinValue.Text = hubPin;
                string bUrl = lanUrls.Count > 0 ? lanUrls[0] : ("http://127.0.0.1:" + activePort);
                txtLanUrl.Text = requirePinLock ? (bUrl + "/?pin=" + hubPin) : bUrl;
                UpdateSyncLog("새 보안 PIN(" + hubPin + ")을 발급했습니다.");
            };
            this.Controls.Add(btnNewPin);

            CheckBox chkPinLock = new CheckBox();
            chkPinLock.Text = "공용 Wi-Fi PIN 잠금";
            chkPinLock.Font = new Font("Malgun Gothic", 8.5f, FontStyle.Regular);
            chkPinLock.ForeColor = Color.FromArgb(203, 213, 225);
            chkPinLock.Location = new Point(316, 196);
            chkPinLock.AutoSize = true;
            chkPinLock.Checked = requirePinLock;
            chkPinLock.CheckedChanged += delegate
            {
                requirePinLock = chkPinLock.Checked;
                try { File.WriteAllText(wsRequirePinFile, requirePinLock ? "1" : "0", Encoding.UTF8); } catch { }
                string bUrl = lanUrls.Count > 0 ? lanUrls[0] : ("http://127.0.0.1:" + activePort);
                txtLanUrl.Text = requirePinLock ? (bUrl + "/?pin=" + hubPin) : bUrl;
                UpdateSyncLog(requirePinLock ? "보안 PIN 잠금 켜짐" : "집 Wi-Fi 즉시 자동 동기화 모드");
            };
            this.Controls.Add(chkPinLock);

            lblLastSync = new Label();
            lblLastSync.Text = "대기 중 — 같은 와이파이에서는 자동 동기화되며, 외부에서는 .wstudio 파일로 이동합니다.";
            lblLastSync.Font = new Font("Malgun Gothic", 8.5f, FontStyle.Regular);
            lblLastSync.ForeColor = Color.FromArgb(148, 163, 184);
            lblLastSync.Location = new Point(20, 236);
            lblLastSync.Size = new Size(456, 38);
            this.Controls.Add(lblLastSync);

            Label lblFoot = new Label();
            lblFoot.Text = "친구 배포 시 userdata 폴더를 제외한 앱 패키지를 전달하면 빈 세계관 목록으로 시작합니다.";
            lblFoot.Font = new Font("Malgun Gothic", 8.0f, FontStyle.Regular);
            lblFoot.ForeColor = Color.FromArgb(100, 116, 139);
            lblFoot.Location = new Point(20, 292);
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

        private void OpenAppWindow(string subPath)
        {
            string url = string.Format("http://127.0.0.1:{0}{1}", activePort, subPath);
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
            for (int p = 8780; p <= 8799; p++)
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
                client.ReceiveTimeout = 30000;
                client.SendTimeout = 30000;
                bool isLoopback = false;
                try
                {
                    IPEndPoint ep = client.Client.RemoteEndPoint as IPEndPoint;
                    if (ep != null && IPAddress.IsLoopback(ep.Address)) isLoopback = true;
                }
                catch { }

                using (NetworkStream ns = client.GetStream())
                {
                    ProcessHttpRequest(ns, isLoopback);
                }
            }
            catch { }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private void ProcessHttpRequest(NetworkStream ns, bool isLoopback)
        {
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
                WriteResponse(ns, 204, "No Content", "text/plain", new byte[0], false);
                return;
            }

            int qIdx = rawUrl.IndexOf('?');
            string pathname = qIdx >= 0 ? rawUrl.Substring(0, qIdx) : rawUrl;

            /* 1. WorldStudio LAN Auto-Sync API */
            if (pathname == "/api/ws/local-bootstrap" && method == "GET")
            {
                lanUrls = DetectLanUrls(activePort);
                StringBuilder sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"port\":").Append(activePort).Append(",\"isLoopback\":").Append(isLoopback ? "true" : "false");
                sb.Append(",\"requirePin\":").Append(requirePinLock ? "true" : "false");
                sb.Append(",\"pin\":").Append(isLoopback ? ("\"" + JsonEscape(hubPin) + "\"") : "null");
                sb.Append(",\"lanUrls\":[");
                for (int i = 0; i < lanUrls.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.Append("\"").Append(JsonEscape(lanUrls[i])).Append("\"");
                }
                sb.Append("]}");
                WriteJson(ns, 200, sb.ToString());
                return;
            }

            if (pathname.StartsWith("/api/ws/"))
            {
                if (requirePinLock && !isLoopback)
                {
                    string reqPin = "";
                    headers.TryGetValue("X-WS-Pin", out reqPin);
                    if (string.IsNullOrEmpty(reqPin) || reqPin.Trim() != hubPin)
                    {
                        WriteJson(ns, 401, "{\"ok\":false,\"error\":\"INVALID_PIN\"}");
                        return;
                    }
                }

                if (pathname == "/api/ws/assets" && method == "GET")
                {
                    StringBuilder sbA = new StringBuilder();
                    lock (syncLock)
                    {
                        sbA.Append("{\"ok\":true,\"assetIds\":[");
                        bool firstA = true;
                        foreach (string aid in assetIds)
                        {
                            if (!firstA) sbA.Append(",");
                            firstA = false;
                            sbA.Append("\"").Append(JsonEscape(aid)).Append("\"");
                        }
                        sbA.Append("]}");
                    }
                    WriteJson(ns, 200, sbA.ToString());
                    return;
                }

                if (pathname == "/api/ws/manifest" && method == "GET")
                {
                    StringBuilder sb = new StringBuilder();
                    lock (syncLock)
                    {
                        sb.Append("{\"ok\":true,\"worlds\":{");
                        bool firstW = true;
                        foreach (KeyValuePair<string, WorldMetaEntry> kv in worldIndex)
                        {
                            if (!firstW) sb.Append(",");
                            firstW = false;
                            sb.Append("\"").Append(JsonEscape(kv.Key)).Append("\":{");
                            sb.Append("\"worldId\":\"").Append(JsonEscape(kv.Value.WorldId)).Append("\",");
                            sb.Append("\"title\":\"").Append(JsonEscape(kv.Value.Title)).Append("\",");
                            sb.Append("\"updatedAt\":\"").Append(JsonEscape(kv.Value.UpdatedAt)).Append("\",");
                            sb.Append("\"revision\":").Append(kv.Value.Revision).Append("}");
                        }
                        sb.Append("},\"deletedWorlds\":{");
                        bool firstD = true;
                        foreach (KeyValuePair<string, string> kv in deletedWorlds)
                        {
                            if (!firstD) sb.Append(",");
                            firstD = false;
                            sb.Append("\"").Append(JsonEscape(kv.Key)).Append("\":\"").Append(JsonEscape(kv.Value)).Append("\"");
                        }
                        sb.Append("},\"assetIds\":[");
                        bool firstA = true;
                        foreach (string aid in assetIds)
                        {
                            if (!firstA) sb.Append(",");
                            firstA = false;
                            sb.Append("\"").Append(JsonEscape(aid)).Append("\"");
                        }
                        sb.Append("]}");
                    }
                    WriteJson(ns, 200, sb.ToString());
                    return;
                }

                if (pathname.StartsWith("/api/ws/worlds/"))
                {
                    string wid = Uri.UnescapeDataString(pathname.Substring("/api/ws/worlds/".Length));
                    string sid = SafeId(wid);
                    string jsonPath = Path.Combine(wsWorldsDir, sid + ".json");
                    string metaPath = Path.Combine(wsWorldsDir, sid + ".wmeta");
                    string tombPath = Path.Combine(wsWorldsDir, sid + ".wtomb");

                    if (method == "GET")
                    {
                        byte[] data;
                        lock (syncLock)
                        {
                            if (!File.Exists(jsonPath))
                            {
                                WriteJson(ns, 404, "{\"ok\":false}");
                                return;
                            }
                            data = File.ReadAllBytes(jsonPath);
                        }
                        WriteResponse(ns, 200, "OK", "application/json; charset=utf-8", data, false);
                        return;
                    }

                    if (method == "PUT" || method == "POST")
                    {
                        string rawBody = Encoding.UTF8.GetString(body);
                        string updatedAt = ExtractJsonStringField(rawBody, "updatedAt");
                        if (string.IsNullOrEmpty(updatedAt)) updatedAt = DateTime.UtcNow.ToString("o");
                        string title = ExtractJsonStringField(rawBody, "title");
                        if (string.IsNullOrEmpty(title)) title = wid;

                        int nextRev = 1;
                        lock (syncLock)
                        {
                            WorldMetaEntry prev;
                            if (worldIndex.TryGetValue(wid, out prev)) nextRev = prev.Revision + 1;

                            string tmpPath = jsonPath + ".tmp";
                            File.WriteAllBytes(tmpPath, body);
                            if (File.Exists(jsonPath)) File.Delete(jsonPath);
                            File.Move(tmpPath, jsonPath);

                            File.WriteAllText(metaPath, wid + "\n" + title + "\n" + updatedAt + "\n" + nextRev, Encoding.UTF8);
                            if (File.Exists(tombPath)) File.Delete(tombPath);

                            WorldMetaEntry entry = new WorldMetaEntry();
                            entry.WorldId = wid;
                            entry.Title = title;
                            entry.UpdatedAt = updatedAt;
                            entry.Revision = nextRev;
                            worldIndex[wid] = entry;
                            deletedWorlds.Remove(wid);
                        }
                        UpdateSyncLog("세계관 동기화됨: " + title + " (rev " + nextRev + ")");
                        WriteJson(ns, 200, "{\"ok\":true,\"revision\":" + nextRev + "}");
                        return;
                    }

                    if (method == "DELETE")
                    {
                        string delAt = "";
                        headers.TryGetValue("X-Deleted-At", out delAt);
                        if (string.IsNullOrEmpty(delAt)) delAt = DateTime.UtcNow.ToString("o");
                        lock (syncLock)
                        {
                            if (File.Exists(jsonPath)) File.Delete(jsonPath);
                            if (File.Exists(metaPath)) File.Delete(metaPath);
                            File.WriteAllText(tombPath, wid + "\n" + delAt, Encoding.UTF8);
                            worldIndex.Remove(wid);
                            deletedWorlds[wid] = delAt;
                        }
                        UpdateSyncLog("세계관 삭제 동기화됨 (" + wid + ")");
                        WriteJson(ns, 200, "{\"ok\":true}");
                        return;
                    }
                }

                if (pathname.StartsWith("/api/ws/assets/"))
                {
                    string aid = Uri.UnescapeDataString(pathname.Substring("/api/ws/assets/".Length));
                    string sid = SafeId(aid);
                    string datPath = Path.Combine(wsAssetsDir, sid + ".dat");
                    string ametaPath = Path.Combine(wsAssetsDir, sid + ".ameta");

                    if (method == "GET")
                    {
                        byte[] data;
                        lock (syncLock)
                        {
                            if (!File.Exists(datPath))
                            {
                                WriteJson(ns, 404, "{\"ok\":false}");
                                return;
                            }
                            data = File.ReadAllBytes(datPath);
                        }
                        WriteResponse(ns, 200, "OK", "text/plain; charset=utf-8", data, false);
                        return;
                    }

                    if (method == "PUT" || method == "POST")
                    {
                        lock (syncLock)
                        {
                            string tmp = datPath + ".tmp";
                            File.WriteAllBytes(tmp, body);
                            if (File.Exists(datPath)) File.Delete(datPath);
                            File.Move(tmp, datPath);
                            File.WriteAllText(ametaPath, aid, Encoding.UTF8);
                            assetIds.Add(aid);
                        }
                        WriteJson(ns, 200, "{\"ok\":true}");
                        return;
                    }
                }
            }

            /* 2. MapBuilder 호환 동기화 & 공용 exports API */
            if (pathname == "/api/ping" && method == "GET")
            {
                lanUrls = DetectLanUrls(activePort);
                StringBuilder sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"wsSync\":true,\"requirePin\":").Append(requirePinLock ? "true" : "false");
                sb.Append(",\"port\":").Append(activePort).Append(",\"lanUrls\":[");
                for (int i = 0; i < lanUrls.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.Append("\"").Append(JsonEscape(lanUrls[i])).Append("\"");
                }
                sb.Append("]}");
                WriteJson(ns, 200, sb.ToString());
                return;
            }

            if (pathname == "/api/exports" && method == "GET")
            {
                WriteJson(ns, 200, BuildExportsListJson());
                return;
            }

            if (pathname.StartsWith("/api/exports/") && method == "GET")
            {
                string reqFile = Path.GetFileName(Uri.UnescapeDataString(pathname.Substring("/api/exports/".Length)));
                string p1 = Path.Combine(mbExportsDir, reqFile);
                string p2 = Path.Combine(legacyMbExportsDir, reqFile);
                string chosen = File.Exists(p1) ? p1 : (File.Exists(p2) ? p2 : null);
                if (chosen == null)
                {
                    WriteJson(ns, 404, "{\"ok\":false}");
                    return;
                }
                byte[] expBytes = File.ReadAllBytes(chosen);
                WriteResponse(ns, 200, "OK", "application/json; charset=utf-8", expBytes, false);
                return;
            }

            if (pathname == "/api/autosave" && method == "GET")
            {
                WriteJson(ns, 200, BuildMbMetaListJson(mbAutosaveDir));
                return;
            }

            if (pathname.StartsWith("/api/autosave/"))
            {
                string key = Uri.UnescapeDataString(pathname.Substring("/api/autosave/".Length));
                HandleMbStoreItem(ns, method, mbAutosaveDir, key, headers, body, "지도 데이터");
                return;
            }

            if (pathname == "/api/stamps" && method == "GET")
            {
                WriteJson(ns, 200, BuildMbMetaListJson(mbStampsDir));
                return;
            }

            if (pathname.StartsWith("/api/stamps/"))
            {
                string key = Uri.UnescapeDataString(pathname.Substring("/api/stamps/".Length));
                HandleMbStoreItem(ns, method, mbStampsDir, key, headers, body, "커스텀 스탬프");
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
                foreach (char ic in Path.GetInvalidFileNameChars()) rawName = rawName.Replace(ic, '_');
                string outPath = Path.Combine(mbExportsDir, rawName);
                lock (syncLock) { File.WriteAllBytes(outPath, body); }
                WriteJson(ns, 200, "{\"ok\":true}");
                return;
            }

            /* 3. 정적 파일 서빙 (/WorldStudio, /worldstudio, /mapbuilder, /sw.js) */
            string relPath = Uri.UnescapeDataString(pathname);
            if (relPath == "/" || relPath == "") relPath = "/WorldStudio/index.html";
            if (relPath.Equals("/worldstudio", StringComparison.OrdinalIgnoreCase) || relPath.Equals("/worldstudio/", StringComparison.OrdinalIgnoreCase))
                relPath = "/WorldStudio/index.html";
            if (relPath.Equals("/mapbuilder", StringComparison.OrdinalIgnoreCase) || relPath.Equals("/mapbuilder/", StringComparison.OrdinalIgnoreCase))
                relPath = "/mapbuilder/index.html";
            bool isSw = relPath.EndsWith("sw.js", StringComparison.OrdinalIgnoreCase);
            relPath = relPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string fullPath = Path.GetFullPath(Path.Combine(rootDir, relPath));

            if (!fullPath.StartsWith(rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                WriteJson(ns, 404, "{\"error\":\"Not found\"}");
                return;
            }

            byte[] fileBytes = File.ReadAllBytes(fullPath);
            WriteResponse(ns, 200, "OK", GetMimeType(Path.GetExtension(fullPath)), fileBytes, isSw);
        }

        private static string ExtractJsonStringField(string json, string field)
        {
            string pat = "\"" + field + "\"";
            int idx = json.IndexOf(pat, StringComparison.Ordinal);
            if (idx < 0 || idx > 400) return "";
            int colon = json.IndexOf(':', idx + pat.Length);
            if (colon < 0) return "";
            int q1 = json.IndexOf('"', colon + 1);
            if (q1 < 0) return "";
            StringBuilder sb = new StringBuilder();
            for (int i = q1 + 1; i < json.Length && sb.Length < 120; i++)
            {
                char c = json[i];
                if (c == '\\' && i + 1 < json.Length)
                {
                    sb.Append(json[i + 1]);
                    i++;
                }
                else if (c == '"')
                {
                    break;
                }
                else
                {
                    sb.Append(c);
                }
            }
            return sb.ToString();
        }

        private void HandleMbStoreItem(NetworkStream ns, string method, string dir, string key, Dictionary<string, string> headers, byte[] body, string label)
        {
            string sid = SafeId(key);
            string jsonPath = Path.Combine(dir, sid + ".json");
            string metaPath = Path.Combine(dir, sid + ".meta");

            if (method == "GET")
            {
                byte[] data;
                lock (syncLock)
                {
                    if (!File.Exists(jsonPath)) { WriteJson(ns, 404, "{\"error\":\"Not found\"}"); return; }
                    data = File.ReadAllBytes(jsonPath);
                }
                WriteResponse(ns, 200, "OK", "application/json; charset=utf-8", data, false);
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
                lock (syncLock)
                {
                    File.WriteAllBytes(tmpPath, body);
                    if (File.Exists(jsonPath)) File.Delete(jsonPath);
                    File.Move(tmpPath, jsonPath);
                    File.WriteAllText(metaPath, key + "\n" + tsStr, Encoding.UTF8);
                }
                UpdateSyncLog(label + " 동기화 완료 (" + key + ")");
                WriteJson(ns, 200, "{\"ok\":true}");
                return;
            }
            if (method == "DELETE")
            {
                lock (syncLock)
                {
                    if (File.Exists(jsonPath)) File.Delete(jsonPath);
                    if (File.Exists(metaPath)) File.Delete(metaPath);
                }
                WriteJson(ns, 200, "{\"ok\":true}");
            }
        }

        private string BuildExportsListJson()
        {
            List<FileInfo> files = new List<FileInfo>();
            Dictionary<string, FileInfo> map = new Dictionary<string, FileInfo>(StringComparer.OrdinalIgnoreCase);
            string[] dirs = new string[] { mbExportsDir, legacyMbExportsDir };
            for (int d = 0; d < dirs.Length; d++)
            {
                if (!Directory.Exists(dirs[d])) continue;
                foreach (string f in Directory.GetFiles(dirs[d], "*.json"))
                {
                    try
                    {
                        FileInfo fi = new FileInfo(f);
                        FileInfo prev;
                        if (!map.TryGetValue(fi.Name, out prev) || fi.LastWriteTimeUtc > prev.LastWriteTimeUtc)
                        {
                            map[fi.Name] = fi;
                        }
                    }
                    catch { }
                }
            }
            foreach (FileInfo fi in map.Values) files.Add(fi);
            files.Sort(delegate(FileInfo a, FileInfo b) { return b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc); });

            StringBuilder sb = new StringBuilder();
            sb.Append("{\"ok\":true,\"items\":[");
            for (int i = 0; i < files.Count; i++)
            {
                if (i > 0) sb.Append(",");
                long ms = (long)(files[i].LastWriteTimeUtc - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
                sb.Append("{\"name\":\"").Append(JsonEscape(files[i].Name)).Append("\",\"size\":").Append(files[i].Length).Append(",\"updatedAt\":").Append(ms).Append("}");
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private string BuildMbMetaListJson(string dir)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"items\":[");
            bool first = true;
            lock (syncLock)
            {
                if (Directory.Exists(dir))
                {
                    foreach (string f in Directory.GetFiles(dir, "*.meta"))
                    {
                        try
                        {
                            string[] lines = File.ReadAllLines(f, Encoding.UTF8);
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
                case ".js":
                case ".cjs": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".webmanifest": return "application/manifest+json; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".svg": return "image/svg+xml";
                case ".ico": return "image/x-icon";
                case ".mp3": return "audio/mpeg";
                case ".wav": return "audio/wav";
                case ".ogg": return "audio/ogg";
                case ".m4a": return "audio/mp4";
                default: return "application/octet-stream";
            }
        }

        private static void WriteJson(NetworkStream ns, int code, string json)
        {
            WriteResponse(ns, code, code == 200 ? "OK" : "Error", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json), false);
        }

        private static void WriteResponse(NetworkStream ns, int code, string statusText, string contentType, byte[] body, bool isSw)
        {
            StringBuilder hdr = new StringBuilder();
            hdr.AppendFormat("HTTP/1.1 {0} {1}\r\n", code, statusText);
            hdr.AppendFormat("Content-Type: {0}\r\n", contentType);
            hdr.AppendFormat("Content-Length: {0}\r\n", body.Length);
            hdr.Append("Cache-Control: no-store\r\n");
            hdr.Append("Access-Control-Allow-Origin: *\r\n");
            hdr.Append("Access-Control-Allow-Methods: GET, PUT, POST, DELETE, OPTIONS\r\n");
            hdr.Append("Access-Control-Allow-Headers: Content-Type, X-WS-Pin, X-Deleted-At, X-Updated-At, X-Filename\r\n");
            if (isSw) hdr.Append("Service-Worker-Allowed: /\r\n");
            hdr.Append("Connection: close\r\n\r\n");

            byte[] hdrBytes = Encoding.ASCII.GetBytes(hdr.ToString());
            ns.Write(hdrBytes, 0, hdrBytes.Length);
            if (body.Length > 0) ns.Write(body, 0, body.Length);
            ns.Flush();
        }
    }
}
