using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    private const int DefaultPort = 3847;
    private const string AppUrl = "http://localhost:3847";

    [STAThread]
    private static void Main()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        Directory.SetCurrentDirectory(baseDir);

        string serverScript = Path.Combine(baseDir, "server", "index.js");
        if (!File.Exists(serverScript))
        {
            MessageBox.Show(
                "Could not find server\\index.js next to UnifiedControlSystem.exe.\n\nKeep UnifiedControlSystem.exe inside the extracted Unified Control System folder.",
                "Unified Control System",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return;
        }

        string nodeExe = FindNodeExe();
        if (nodeExe == null)
        {
            DialogResult choice = MessageBox.Show(
                "Node.js (v18+ LTS) is required to run Unified Control System.\n\nClick Yes to install Node.js LTS automatically using Windows winget (recommended).\nClick No to cancel.",
                "Node.js Required",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Information
            );
            if (choice != DialogResult.Yes) return;

            bool installed = TryInstallNodeWithWinget();
            if (installed)
            {
                nodeExe = FindNodeExe();
            }

            if (nodeExe == null)
            {
                DialogResult openSite = MessageBox.Show(
                    "Automatic install could not finish or Node.js is not yet on PATH.\n\nOpen https://nodejs.org/ to download Node.js LTS manually?",
                    "Node.js Setup",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning
                );
                if (openSite == DialogResult.Yes) OpenBrowser("https://nodejs.org/");
                return;
            }
        }

        // First-run dependency / build bootstrap if running from a fresh git clone or zip
        bool needsInstall = !Directory.Exists(Path.Combine(baseDir, "node_modules"));
        bool needsNative = !File.Exists(Path.Combine(baseDir, "server", "native", "WinControl.exe")) ||
                           !File.Exists(Path.Combine(baseDir, "server", "native", "MediaBridge.exe"));
        bool needsWeb = !File.Exists(Path.Combine(baseDir, "dist", "index.html"));

        if (needsInstall || needsNative || needsWeb)
        {
            string nodeDir = Path.GetDirectoryName(nodeExe);
            string cmdParts = "set \"PATH=" + nodeDir + ";%PATH%\" && ";
            if (needsInstall) cmdParts += "call npm install && ";
            if (needsNative) cmdParts += "call npm run build:native && ";
            if (needsWeb) cmdParts += "call npm run build:web && ";
            cmdParts += "echo Setup complete!";

            try
            {
                ProcessStartInfo setupInfo = new ProcessStartInfo();
                setupInfo.FileName = "cmd.exe";
                setupInfo.Arguments = "/c \"" + cmdParts + "\"";
                setupInfo.WorkingDirectory = baseDir;
                setupInfo.UseShellExecute = true;
                Process setupProc = Process.Start(setupInfo);
                if (setupProc != null) setupProc.WaitForExit();
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "First-time setup failed:\n" + ex.Message,
                    "Unified Control System",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }
        }

        EnsureStartupShortcut(baseDir);

        if (!IsServerUp())
        {
            string dataDir = Path.Combine(baseDir, "data");
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "cmd.exe";
                psi.Arguments = "/c \"\"" + nodeExe + "\" server\\index.js > data\\server.log 2>&1\"";
                psi.WorkingDirectory = baseDir;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Failed to start server:\n" + ex.Message,
                    "Unified Control System",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            // Wait up to 15s for server to accept requests
            for (int i = 0; i < 60; i++)
            {
                if (IsServerUp()) break;
                Thread.Sleep(250);
            }
        }

        if (!IsServerUp())
        {
            MessageBox.Show(
                "Unified Control System did not respond on port " + DefaultPort + ".\nCheck data\\server.log for details.",
                "Unified Control System",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning
            );
            return;
        }

        OpenBrowser(AppUrl);
    }

    private static void EnsureStartupShortcut(string baseDir)
    {
        try
        {
            string startupDir = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
            if (string.IsNullOrEmpty(startupDir) || !Directory.Exists(startupDir)) return;

            string lnkPath = Path.Combine(startupDir, "Unified Control System.lnk");
            if (File.Exists(lnkPath)) return;

            string vbsPath = Path.Combine(baseDir, "start-silent.vbs");
            if (!File.Exists(vbsPath)) return;

            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            object shell = Activator.CreateInstance(shellType);
            object shortcut = shellType.InvokeMember(
                "CreateShortcut",
                System.Reflection.BindingFlags.InvokeMethod,
                null,
                shell,
                new object[] { lnkPath }
            );
            Type scType = shortcut.GetType();
            scType.InvokeMember("TargetPath", System.Reflection.BindingFlags.SetProperty, null, shortcut, new object[] { @"C:\Windows\System32\wscript.exe" });
            scType.InvokeMember("Arguments", System.Reflection.BindingFlags.SetProperty, null, shortcut, new object[] { "\"" + vbsPath + "\"" });
            scType.InvokeMember("WorkingDirectory", System.Reflection.BindingFlags.SetProperty, null, shortcut, new object[] { baseDir });
            string iconPath = Path.Combine(baseDir, "public", "favicon.ico");
            if (File.Exists(iconPath))
            {
                scType.InvokeMember("IconLocation", System.Reflection.BindingFlags.SetProperty, null, shortcut, new object[] { iconPath + ",0" });
            }
            scType.InvokeMember("Description", System.Reflection.BindingFlags.SetProperty, null, shortcut, new object[] { "Start Unified Control System silently in the background on login" });
            scType.InvokeMember("Save", System.Reflection.BindingFlags.InvokeMethod, null, shortcut, null);
        }
        catch
        {
            // Do not block launching if startup shortcut cannot be created
        }
    }

    private static bool TryInstallNodeWithWinget()
    {
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = "cmd.exe";
            psi.Arguments = "/c \"echo Installing Node.js LTS via winget... && winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements\"";
            psi.UseShellExecute = true;
            Process proc = Process.Start(psi);
            if (proc != null)
            {
                proc.WaitForExit();
                return proc.ExitCode == 0;
            }
        }
        catch
        {
        }
        return false;
    }

    private static string FindNodeExe()
    {
        string defaultPath = @"C:\Program Files\nodejs\node.exe";
        if (File.Exists(defaultPath)) return defaultPath;

        string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
        string[] dirs = pathEnv.Split(';');
        for (int i = 0; i < dirs.Length; i++)
        {
            string dir = dirs[i].Trim().Trim('"');
            if (dir.Length == 0) continue;
            try
            {
                string candidate = Path.Combine(dir, "node.exe");
                if (File.Exists(candidate)) return candidate;
            }
            catch
            {
            }
        }
        return null;
    }

    private static bool IsServerUp()
    {
        try
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(AppUrl + "/api/session");
            req.Timeout = 700;
            req.ReadWriteTimeout = 700;
            req.Method = "GET";
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            {
                return (int)resp.StatusCode == 200;
            }
        }
        catch
        {
            return false;
        }
    }

    private static void OpenBrowser(string url)
    {
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = url;
            psi.UseShellExecute = true;
            Process.Start(psi);
        }
        catch
        {
        }
    }
}
