using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

internal static class WinControl
{
    private const uint WM_CLOSE = 0x0010;
    private const uint WM_SYSCOMMAND = 0x0112;
    private const int SC_MONITORPOWER = 0xF170;
    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_APPWINDOW = 0x00040000;
    private const int SW_RESTORE = 9;
    private const int DWMWA_CLOAKED = 14;
    private const int GW_OWNER = 4;
    private const uint MONITOR_DEFAULTTONEAREST = 2;

    private static readonly HashSet<string> BlockedProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "TextInputHost",
        "ShellExperienceHost",
        "StartMenuExperienceHost",
        "SearchHost",
        "SearchApp",
        "LockApp",
        "Widgets",
        "WidgetService",
        "NVIDIA Overlay",
        "NVIDIA Share",
        "NVIDIA GeForce Overlay",
        "nvcontainer",
        "GameBar",
        "GameBarPresenceWriter",
        "XboxGameBarWidgets",
        "msedgewebview2",
        "RtkAudUService",
        "RtkAudUService64",
        "Nahimic",
        "NahimicSvc64",
        "NahimicService",
        "dwm",
        "ctfmon",
        "TabTip",
        "LogonUI",
        "SystemSettings",
        "WinControl",
        "MediaBridge",
        "PowerToys.Settings",
        "PowerToys.FancyZones",
        "PowerToys.ColorPickerUI"
    };

    private static readonly HashSet<string> ProtectedFromKill = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "explorer",
        "dwm",
        "csrss",
        "wininit",
        "winlogon",
        "services",
        "lsass",
        "svchost",
        "smss",
        "System",
        "Idle",
        "Registry",
        "Memory Compression",
        "fontdrvhost",
        "sihost",
        "taskhostw",
        "RuntimeBroker",
        "ShellExperienceHost",
        "StartMenuExperienceHost",
        "SearchHost",
        "SearchApp",
        "TextInputHost",
        "Widgets",
        "WidgetService",
        "LockApp",
        "ctfmon",
        "TabTip",
        "LogonUI",
        "conhost",
        "audiodg",
        "WmiPrvSE",
        "spoolsv",
        "SecurityHealthService",
        "SecurityHealthSystray",
        "MsMpEng",
        "NisSrv",
        "NVDisplay.Container",
        "nvcontainer",
        "NVIDIA Overlay",
        "NVIDIA Share",
        "RtkAudUService",
        "RtkAudUService64",
        "Nahimic",
        "NahimicSvc64",
        "NahimicService",
        "WinControl",
        "MediaBridge",
        "dllhost",
        "dasHost",
        "WUDFHost",
        "Antigravity"
    };

    private static readonly HashSet<string> KnownTrayAppProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "EpicGamesLauncher",
        "EpicWebHelper",
        "UnrealCEFSubProcess",
        "steam",
        "steamwebhelper",
        "Discord",
        "Spotify",
        "RiotClientServices",
        "RiotClientUx",
        "RiotClientUxRender",
        "VALORANT",
        "VALORANT-Win64-Shipping",
        "obs64",
        "obs-ffmpeg-mux",
        "Battle.net",
        "EADesktop",
        "EALaunchHelper",
        "UbisoftConnect",
        "upc",
        "Overwolf",
        "brave",
        "chrome",
        "msedge",
        "firefox",
        "vlc",
        "Telegram",
        "WhatsApp",
        "Slack",
        "Teams",
        "ms-teams",
        "Zoom"
    };

    private static readonly HashSet<string> BlockedTitles = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Program Manager",
        "Windows Input Experience",
        "Microsoft Text Input Application",
        "NVIDIA GeForce Overlay",
        "NVIDIA GeForce Overlay DT",
        "PopupHost",
        "Default IME",
        "MSCTFIME UI",
        "Settings",
        "MainWindow"
    };

    [StructLayout(LayoutKind.Sequential)]
    private struct PowerStatus
    {
        public byte AcLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public int BatteryLifeTime;
        public int BatteryFullLifeTime;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    private const uint INPUT_MOUSE = 0;
    private const uint INPUT_KEYBOARD = 1;
    private const uint MOUSEEVENTF_MOVE = 0x0001;
    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_UNICODE = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)]
        public MOUSEINPUT mi;
        [FieldOffset(0)]
        public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public InputUnion u;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    private static bool SendMouseInput(uint flags, int dx, int dy, uint mouseData)
    {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].u.mi.dx = dx;
        inputs[0].u.mi.dy = dy;
        inputs[0].u.mi.mouseData = mouseData;
        inputs[0].u.mi.dwFlags = flags;
        inputs[0].u.mi.time = 0;
        inputs[0].u.mi.dwExtraInfo = IntPtr.Zero;
        return SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT))) == 1;
    }

    private static INPUT MakeKeyVk(ushort vk, uint flags)
    {
        INPUT input = new INPUT();
        input.type = INPUT_KEYBOARD;
        input.u.ki.wVk = vk;
        input.u.ki.wScan = 0;
        input.u.ki.dwFlags = flags;
        input.u.ki.time = 0;
        input.u.ki.dwExtraInfo = IntPtr.Zero;
        return input;
    }

    private static INPUT MakeKeyUnicode(char ch, bool keyUp)
    {
        INPUT input = new INPUT();
        input.type = INPUT_KEYBOARD;
        input.u.ki.wVk = 0;
        input.u.ki.wScan = ch;
        input.u.ki.dwFlags = KEYEVENTF_UNICODE | (keyUp ? KEYEVENTF_KEYUP : 0);
        input.u.ki.time = 0;
        input.u.ki.dwExtraInfo = IntPtr.Zero;
        return input;
    }

    private static bool HandleTypeText(string base64Utf8)
    {
        if (string.IsNullOrEmpty(base64Utf8)) return true;
        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(base64Utf8);
        }
        catch
        {
            return false;
        }
        string text = Encoding.UTF8.GetString(bytes);
        if (text.Length > 1000) text = text.Substring(0, 1000);

        var list = new List<INPUT>(text.Length * 2);
        for (int i = 0; i < text.Length; i++)
        {
            char c = text[i];
            if (c == '\r') continue;
            if (c == '\n')
            {
                list.Add(MakeKeyVk(0x0D, 0));
                list.Add(MakeKeyVk(0x0D, KEYEVENTF_KEYUP));
            }
            else if (c == '\t')
            {
                list.Add(MakeKeyVk(0x09, 0));
                list.Add(MakeKeyVk(0x09, KEYEVENTF_KEYUP));
            }
            else
            {
                list.Add(MakeKeyUnicode(c, false));
                list.Add(MakeKeyUnicode(c, true));
            }
        }
        if (list.Count == 0) return true;
        INPUT[] arr = list.ToArray();
        return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == (uint)arr.Length;
    }

    private static bool HandleSendKeyCombo(ushort modVk, uint modFlags, ushort vk, uint vkFlags)
    {
        var arr = new INPUT[]
        {
            MakeKeyVk(modVk, modFlags),
            MakeKeyVk(vk, vkFlags),
            MakeKeyVk(vk, vkFlags | KEYEVENTF_KEYUP),
            MakeKeyVk(modVk, modFlags | KEYEVENTF_KEYUP)
        };
        return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == (uint)arr.Length;
    }

    private static bool HandleSendSingleKey(ushort vk, uint extFlag)
    {
        var arr = new INPUT[]
        {
            MakeKeyVk(vk, extFlag),
            MakeKeyVk(vk, extFlag | KEYEVENTF_KEYUP)
        };
        return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == (uint)arr.Length;
    }

    private static bool HandleSendKey(string name)
    {
        string k = (name ?? string.Empty).ToLowerInvariant();
        if (k == "enter" || k == "return") return HandleSendSingleKey(0x0D, 0);
        if (k == "backspace" || k == "bksp") return HandleSendSingleKey(0x08, 0);
        if (k == "tab") return HandleSendSingleKey(0x09, 0);
        if (k == "esc" || k == "escape") return HandleSendSingleKey(0x1B, 0);
        if (k == "space") return HandleSendSingleKey(0x20, 0);
        if (k == "delete" || k == "del") return HandleSendSingleKey(0x2E, KEYEVENTF_EXTENDEDKEY);
        if (k == "left") return HandleSendSingleKey(0x25, KEYEVENTF_EXTENDEDKEY);
        if (k == "up") return HandleSendSingleKey(0x26, KEYEVENTF_EXTENDEDKEY);
        if (k == "right") return HandleSendSingleKey(0x27, KEYEVENTF_EXTENDEDKEY);
        if (k == "down") return HandleSendSingleKey(0x28, KEYEVENTF_EXTENDEDKEY);
        if (k == "selectall") return HandleSendKeyCombo(0x11, 0, 0x41, 0);
        if (k == "copy") return HandleSendKeyCombo(0x11, 0, 0x43, 0);
        if (k == "paste") return HandleSendKeyCombo(0x11, 0, 0x56, 0);
        if (k == "undo") return HandleSendKeyCombo(0x11, 0, 0x5A, 0);
        if (k == "alttab") return HandleSendKeyCombo(0x12, 0, 0x09, 0);
        return false;
    }

    private static bool HandleMouseButton(string action, string button)
    {
        string btn = (button ?? "left").ToLowerInvariant();
        uint downFlag = MOUSEEVENTF_LEFTDOWN;
        uint upFlag = MOUSEEVENTF_LEFTUP;
        if (btn == "right") { downFlag = MOUSEEVENTF_RIGHTDOWN; upFlag = MOUSEEVENTF_RIGHTUP; }
        else if (btn == "middle") { downFlag = MOUSEEVENTF_MIDDLEDOWN; upFlag = MOUSEEVENTF_MIDDLEUP; }

        if (action == "down") return SendMouseInput(downFlag, 0, 0, 0);
        if (action == "up") return SendMouseInput(upFlag, 0, 0, 0);
        bool ok1 = SendMouseInput(downFlag, 0, 0, 0);
        bool ok2 = SendMouseInput(upFlag, 0, 0, 0);
        return ok1 && ok2;
    }

    [DllImport("kernel32.dll")]
    private static extern bool GetSystemPowerStatus(out PowerStatus status);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool LockWorkStation();

    [DllImport("powrprof.dll", SetLastError = true)]
    private static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);

    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hwnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hwnd, StringBuilder sb, int maxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr hwnd, int index);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hwnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);

    [DllImport("user32.dll")]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class AudioEnumeratorClass { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEnumerator
    {
        int UnusedEnum();
        [PreserveSig]
        int GetDefaultEndpoint(int dataFlow, int role, out IAudioDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, int ctx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IEndpointVol
    {
        int Unused0();
        int Unused1();
        int Unused2();
        int Unused3();
        [PreserveSig]
        int SetMasterLevel(float level, ref Guid ctx);
        int Unused5();
        [PreserveSig]
        int GetMasterLevel(out float level);
        int Unused7();
        int Unused8();
        int Unused9();
        int Unused10();
        [PreserveSig]
        int SetMuted([MarshalAs(UnmanagedType.Bool)] bool muted, ref Guid ctx);
        [PreserveSig]
        int GetMuted([MarshalAs(UnmanagedType.Bool)] out bool muted);
    }

    private static string EscapeJson(string input)
    {
        if (string.IsNullOrEmpty(input)) return string.Empty;
        var sb = new StringBuilder(input.Length + 8);
        for (int i = 0; i < input.Length; i++)
        {
            char c = input[i];
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c == '\r' || c == '\n' || c == '\t') sb.Append(' ');
            else if (c < 0x20) sb.Append("\\u" + ((int)c).ToString("x4", CultureInfo.InvariantCulture));
            else sb.Append(c);
        }
        return sb.ToString();
    }

    private static IEndpointVol GetEndpoint()
    {
        var enumerator = (IAudioEnumerator)new AudioEnumeratorClass();
        IAudioDevice device;
        if (enumerator.GetDefaultEndpoint(0, 1, out device) != 0 || device == null)
        {
            return null;
        }
        var iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        object obj;
        if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0 || obj == null)
        {
            return null;
        }
        return obj as IEndpointVol;
    }

    private static void SendTap(byte vk)
    {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    private static bool FocusHandle(IntPtr hwnd)
    {
        if (!IsWindow(hwnd)) return false;
        if (IsIconic(hwnd))
        {
            ShowWindow(hwnd, SW_RESTORE);
        }

        IntPtr fg = GetForegroundWindow();
        uint dummy;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
        uint targetThread = GetWindowThreadProcessId(hwnd, out dummy);
        uint curThread = GetCurrentThreadId();

        bool attachedFg = false;
        bool attachedTarget = false;
        try
        {
            if (fgThread != 0 && fgThread != curThread)
                attachedFg = AttachThreadInput(curThread, fgThread, true);
            if (targetThread != 0 && targetThread != curThread && targetThread != fgThread)
                attachedTarget = AttachThreadInput(curThread, targetThread, true);

            BringWindowToTop(hwnd);
            SetForegroundWindow(hwnd);
            return GetForegroundWindow() == hwnd || !IsIconic(hwnd);
        }
        finally
        {
            if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
            if (attachedFg) AttachThreadInput(curThread, fgThread, false);
        }
    }

    private static bool IsCloaked(IntPtr hwnd)
    {
        int cloaked = 0;
        int hr = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int)));
        return hr == 0 && cloaked != 0;
    }

    private static string GetWindowTitle(IntPtr hwnd)
    {
        int len = GetWindowTextLength(hwnd);
        if (len <= 0) return string.Empty;
        var sb = new StringBuilder(len + 2);
        GetWindowText(hwnd, sb, sb.Capacity);
        return sb.ToString().Trim();
    }

    private static bool IsTaskbarStyleWindow(IntPtr hwnd, out string procName, out int pid, out string title)
    {
        procName = string.Empty;
        pid = 0;
        title = string.Empty;

        if (!IsWindowVisible(hwnd)) return false;
        if (IsCloaked(hwnd)) return false;

        int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
        if ((exStyle & WS_EX_TOOLWINDOW) != 0) return false;
        if (GetWindow(hwnd, GW_OWNER) != IntPtr.Zero && (exStyle & WS_EX_APPWINDOW) == 0) return false;

        title = GetWindowTitle(hwnd);
        if (title.Length == 0) return false;
        if (BlockedTitles.Contains(title)) return false;
        if (title.IndexOf("NVIDIA GeForce Overlay", StringComparison.OrdinalIgnoreCase) >= 0) return false;
        if (title.IndexOf("Windows Input Experience", StringComparison.OrdinalIgnoreCase) >= 0) return false;

        uint rawPid;
        GetWindowThreadProcessId(hwnd, out rawPid);
        pid = (int)rawPid;
        try
        {
            using (Process p = Process.GetProcessById(pid))
            {
                procName = p.ProcessName ?? string.Empty;
            }
        }
        catch
        {
            return false;
        }

        if (BlockedProcesses.Contains(procName)) return false;
        return true;
    }

    private static string HandleListWindows()
    {
        var items = new List<string>();
        EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            string procName;
            int pid;
            string title;
            if (IsTaskbarStyleWindow(hwnd, out procName, out pid, out title))
            {
                string hwndStr = hwnd.ToInt64().ToString(CultureInfo.InvariantCulture);
                items.Add(
                    "{\"hwnd\":\"" + hwndStr + "\",\"pid\":" + pid.ToString(CultureInfo.InvariantCulture) +
                    ",\"processName\":\"" + EscapeJson(procName) +
                    "\",\"title\":\"" + EscapeJson(title) + "\"}"
                );
            }
            return true;
        }, IntPtr.Zero);

        return "{\"ok\":true,\"windows\":[" + string.Join(",", items.ToArray()) + "]}";
    }

    private static bool IsWindowFullscreen(IntPtr hwnd)
    {
        RECT r;
        if (!GetWindowRect(hwnd, out r)) return false;
        IntPtr mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        MONITORINFO mi = new MONITORINFO();
        mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
        if (!GetMonitorInfo(mon, ref mi)) return false;
        int tol = 4;
        return r.Left <= mi.rcMonitor.Left + tol &&
               r.Top <= mi.rcMonitor.Top + tol &&
               r.Right >= mi.rcMonitor.Right - tol &&
               r.Bottom >= mi.rcMonitor.Bottom - tol;
    }

    private static string HandleEnsureFullscreenBrave(string titleHint)
    {
        string needle = (titleHint ?? string.Empty).Trim();
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hwnd) || IsCloaked(hwnd)) return true;
            uint rawPid;
            GetWindowThreadProcessId(hwnd, out rawPid);
            try
            {
                using (Process p = Process.GetProcessById((int)rawPid))
                {
                    if (!string.Equals(p.ProcessName, "brave", StringComparison.OrdinalIgnoreCase)) return true;
                }
            }
            catch { return true; }

            string title = GetWindowTitle(hwnd);
            if (title.Length == 0) return true;
            if (needle.Length == 0 || title.IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0)
            {
                found = hwnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);

        if (found == IntPtr.Zero) return "{\"ok\":false,\"error\":\"window_not_found\"}";
        FocusHandle(found);
        Thread.Sleep(180);
        if (!IsWindowFullscreen(found))
        {
            SendTap(0x7A); // F11
        }
        return "{\"ok\":true}";
    }

    private static string HandleStatus()
    {
        int volume = -1;
        bool muted = false;
        try
        {
            var ep = GetEndpoint();
            if (ep != null)
            {
                float lvl;
                if (ep.GetMasterLevel(out lvl) == 0)
                {
                    volume = (int)Math.Round(Math.Max(0f, Math.Min(1f, lvl)) * 100f);
                }
                bool m;
                if (ep.GetMuted(out m) == 0)
                {
                    muted = m;
                }
            }
        }
        catch { }

        bool hasBattery = false;
        int batteryPct = -1;
        bool charging = false;
        PowerStatus ps;
        if (GetSystemPowerStatus(out ps))
        {
            if (ps.BatteryLifePercent <= 100 && ps.BatteryFlag != 128 && ps.BatteryFlag != 255)
            {
                hasBattery = true;
                batteryPct = ps.BatteryLifePercent;
            }
            charging = ps.AcLineStatus == 1;
        }

        return string.Format(
            CultureInfo.InvariantCulture,
            "{{\"ok\":true,\"volume\":{0},\"muted\":{1},\"hasBattery\":{2},\"batteryPercent\":{3},\"charging\":{4}}}",
            volume,
            muted ? "true" : "false",
            hasBattery ? "true" : "false",
            batteryPct,
            charging ? "true" : "false"
        );
    }

    private static HashSet<int> GetAncestorPids()
    {
        var protectedPids = new HashSet<int>();
        try
        {
            int cur = Process.GetCurrentProcess().Id;
            for (int depth = 0; depth < 8 && cur > 0; depth++)
            {
                if (!protectedPids.Add(cur)) break;
                int nextParent = 0;
                using (var searcher = new ManagementObjectSearcher(
                    "SELECT ParentProcessId FROM Win32_Process WHERE ProcessId = " + cur.ToString(CultureInfo.InvariantCulture)))
                {
                    foreach (ManagementObject obj in searcher.Get())
                    {
                        object val = obj["ParentProcessId"];
                        if (val != null) nextParent = Convert.ToInt32(val, CultureInfo.InvariantCulture);
                    }
                }
                cur = nextParent;
            }
        }
        catch { }
        return protectedPids;
    }

    private static void ForceKillTree(int pid)
    {
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = "taskkill.exe",
                Arguments = "/F /T /PID " + pid.ToString(CultureInfo.InvariantCulture),
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            using (var proc = Process.Start(psi))
            {
                if (proc != null) proc.WaitForExit(3500);
            }
        }
        catch
        {
            try
            {
                using (var p = Process.GetProcessById(pid))
                {
                    if (!p.HasExited) p.Kill();
                }
            }
            catch { }
        }
    }

    private static string HandleCloseAll(bool includeTray)
    {
        HashSet<int> protectedPids = GetAncestorPids();
        var windowHandlesToClose = new List<IntPtr>();
        var targetProcessNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var explorerWindowsClosed = 0;

        EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            string procName;
            int pid;
            string title;
            if (!IsTaskbarStyleWindow(hwnd, out procName, out pid, out title)) return true;
            if (protectedPids.Contains(pid)) return true;

            if (string.Equals(procName, "explorer", StringComparison.OrdinalIgnoreCase))
            {
                // Close File Explorer folder windows gracefully; never kill the desktop/taskbar shell.
                PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                explorerWindowsClosed++;
                return true;
            }

            if (ProtectedFromKill.Contains(procName)) return true;
            windowHandlesToClose.Add(hwnd);
            targetProcessNames.Add(procName);
            return true;
        }, IntPtr.Zero);

        if (includeTray)
        {
            foreach (string trayName in KnownTrayAppProcesses)
            {
                targetProcessNames.Add(trayName);
            }
        }

        // First ask visible windows politely to close so apps can flush state.
        foreach (IntPtr hwnd in windowHandlesToClose)
        {
            PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        }

        if (windowHandlesToClose.Count > 0)
        {
            Thread.Sleep(500);
        }

        // Then force-end any matching process trees (eliminates background/tray leftovers like Epic Games).
        var killedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int killedPids = 0;

        Process[] all = Process.GetProcesses();
        foreach (Process p in all)
        {
            try
            {
                int pid = p.Id;
                string name = p.ProcessName;
                if (protectedPids.Contains(pid)) continue;
                if (ProtectedFromKill.Contains(name)) continue;
                if (!targetProcessNames.Contains(name)) continue;

                ForceKillTree(pid);
                killedPids++;
                killedNames.Add(name);
            }
            catch { }
            finally
            {
                p.Dispose();
            }
        }

        if (explorerWindowsClosed > 0)
        {
            killedNames.Add("File Explorer");
        }

        var jsonNames = new List<string>();
        foreach (string n in killedNames)
        {
            jsonNames.Add("\"" + EscapeJson(n) + "\"");
        }

        return string.Format(
            CultureInfo.InvariantCulture,
            "{{\"ok\":true,\"closedCount\":{0},\"explorerWindowsClosed\":{1},\"killedProcesses\":{2},\"names\":[{3}]}}",
            killedNames.Count,
            explorerWindowsClosed,
            killedPids,
            string.Join(",", jsonNames.ToArray())
        );
    }

    private static string HandleEndWindow(long hwndVal)
    {
        IntPtr hwnd = new IntPtr(hwndVal);
        if (!IsWindow(hwnd)) return "{\"ok\":false,\"error\":\"window_missing\"}";

        uint rawPid;
        GetWindowThreadProcessId(hwnd, out rawPid);
        int pid = (int)rawPid;
        string procName = string.Empty;
        try
        {
            using (Process p = Process.GetProcessById(pid))
            {
                procName = p.ProcessName ?? string.Empty;
            }
        }
        catch
        {
            return "{\"ok\":false,\"error\":\"process_missing\"}";
        }

        if (string.Equals(procName, "explorer", StringComparison.OrdinalIgnoreCase))
        {
            PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            return "{\"ok\":true,\"mode\":\"close\",\"processName\":\"explorer\"}";
        }

        HashSet<int> protectedPids = GetAncestorPids();
        if (protectedPids.Contains(pid) || ProtectedFromKill.Contains(procName))
        {
            // Politely close protected apps (e.g., Antigravity) without force-killing
            PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            return "{\"ok\":true,\"mode\":\"close_protected\",\"processName\":\"" + EscapeJson(procName) + "\"}";
        }

        PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        Thread.Sleep(280);

        bool stillRunning = false;
        try
        {
            using (Process p = Process.GetProcessById(pid))
            {
                stillRunning = !p.HasExited;
            }
        }
        catch { }

        if (stillRunning)
        {
            ForceKillTree(pid);
        }

        // If this was the last visible window of a known tray-stubborn app, clear headless siblings too.
        if (KnownTrayAppProcesses.Contains(procName))
        {
            bool hasOtherVisible = false;
            EnumWindows(delegate(IntPtr other, IntPtr lParam)
            {
                string otherName;
                int otherPid;
                string otherTitle;
                if (!IsTaskbarStyleWindow(other, out otherName, out otherPid, out otherTitle)) return true;
                if (string.Equals(otherName, procName, StringComparison.OrdinalIgnoreCase))
                {
                    hasOtherVisible = true;
                    return false;
                }
                return true;
            }, IntPtr.Zero);

            if (!hasOtherVisible)
            {
                Process[] siblings = Process.GetProcessesByName(procName);
                foreach (Process s in siblings)
                {
                    try
                    {
                        if (!protectedPids.Contains(s.Id)) ForceKillTree(s.Id);
                    }
                    catch { }
                    finally
                    {
                        s.Dispose();
                    }
                }
            }
        }

        return "{\"ok\":true,\"mode\":\"ended\",\"processName\":\"" + EscapeJson(procName) + "\"}";
    }

    private static void GetVirtualDesktopState(out int count, out int current)
    {
        count = 1;
        current = 1;
        try
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VirtualDesktops", false))
            {
                if (key == null) return;
                byte[] ids = key.GetValue("VirtualDesktopIDs") as byte[];
                byte[] cur = key.GetValue("CurrentVirtualDesktop") as byte[];
                if (ids == null || ids.Length < 16) return;

                count = ids.Length / 16;
                if (cur != null && cur.Length == 16)
                {
                    Guid curGuid = new Guid(cur);
                    byte[] slice = new byte[16];
                    for (int i = 0; i < count; i++)
                    {
                        Buffer.BlockCopy(ids, i * 16, slice, 0, 16);
                        if (new Guid(slice) == curGuid)
                        {
                            current = i + 1;
                            break;
                        }
                    }
                }
            }
        }
        catch { }
    }

    private static string HandleGetDesktops()
    {
        int count;
        int current;
        GetVirtualDesktopState(out count, out current);
        return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"count\":{0},\"current\":{1}}}", count, current);
    }

    private static string HandleSwitchDesktop(int target)
    {
        int count;
        int current;
        GetVirtualDesktopState(out count, out current);
        if (target < 1 || target > count)
        {
            return "{\"ok\":false,\"error\":\"desktop_out_of_range\",\"count\":" + count.ToString(CultureInfo.InvariantCulture) + ",\"current\":" + current.ToString(CultureInfo.InvariantCulture) + "}";
        }

        int delta = target - current;
        if (delta != 0)
        {
            const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
            const uint KEYEVENTF_KEYUP = 0x0002;
            const byte VK_LCONTROL = 0xA2;
            const byte VK_LWIN = 0x5B;
            byte arrow = delta > 0 ? (byte)0x27 : (byte)0x25;
            int steps = Math.Abs(delta);

            keybd_event(VK_LCONTROL, 0, 0, UIntPtr.Zero);
            keybd_event(VK_LWIN, 0, KEYEVENTF_EXTENDEDKEY, UIntPtr.Zero);
            try
            {
                Thread.Sleep(20);
                for (int i = 0; i < steps; i++)
                {
                    keybd_event(arrow, 0, KEYEVENTF_EXTENDEDKEY, UIntPtr.Zero);
                    Thread.Sleep(18);
                    keybd_event(arrow, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, UIntPtr.Zero);
                    if (i < steps - 1) Thread.Sleep(45);
                }
            }
            finally
            {
                keybd_event(VK_LWIN, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, UIntPtr.Zero);
                keybd_event(VK_LCONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            }
            Thread.Sleep(180);
        }

        int newCount;
        int newCurrent;
        GetVirtualDesktopState(out newCount, out newCurrent);
        return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"count\":{0},\"current\":{1}}}", newCount, newCurrent);
    }

    private static string ExecuteLine(string line)
    {
        string rawLine = (line ?? string.Empty).Trim();
        if (rawLine.Length == 0) return "{\"ok\":false,\"error\":\"empty\"}";
        int firstSpace = rawLine.IndexOf(' ');
        string cmd = (firstSpace >= 0 ? rawLine.Substring(0, firstSpace) : rawLine).ToLowerInvariant();
        string arg = firstSpace >= 0 ? rawLine.Substring(firstSpace + 1).Trim() : string.Empty;
        Guid ctx = Guid.Empty;

        if (cmd == "status") return HandleStatus();
        if (cmd == "windows") return HandleListWindows();

        if (cmd == "focus" && arg.Length > 0)
        {
            long hwndVal;
            if (!long.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal))
                return "{\"ok\":false,\"error\":\"bad_hwnd\"}";
            bool ok = FocusHandle(new IntPtr(hwndVal));
            return ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"focus_failed\"}";
        }

        if (cmd == "close" && arg.Length > 0)
        {
            long hwndVal;
            if (!long.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal))
                return "{\"ok\":false,\"error\":\"bad_hwnd\"}";
            IntPtr hwnd = new IntPtr(hwndVal);
            if (!IsWindow(hwnd)) return "{\"ok\":false,\"error\":\"window_missing\"}";
            bool ok = PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            return ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"close_failed\"}";
        }

        if (cmd == "ensurefullscreen")
        {
            return HandleEnsureFullscreenBrave(arg);
        }

        if (cmd == "closeall")
        {
            bool includeTray = !string.Equals(arg, "notray", StringComparison.OrdinalIgnoreCase);
            return HandleCloseAll(includeTray);
        }

        if (cmd == "endwindow" && arg.Length > 0)
        {
            long hwndVal;
            if (!long.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal))
                return "{\"ok\":false,\"error\":\"bad_hwnd\"}";
            return HandleEndWindow(hwndVal);
        }

        if (cmd == "desktops")
        {
            return HandleGetDesktops();
        }

        if (cmd == "switchdesktop" && arg.Length > 0)
        {
            int targetIdx;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out targetIdx))
                return "{\"ok\":false,\"error\":\"bad_desktop\"}";
            return HandleSwitchDesktop(targetIdx);
        }

        if (cmd == "mousemove" && arg.Length > 0)
        {
            string[] coords = arg.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int dx;
            int dy;
            if (coords.Length < 2 ||
                !int.TryParse(coords[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out dx) ||
                !int.TryParse(coords[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out dy))
                return "{\"ok\":false,\"error\":\"bad_delta\"}";
            dx = Math.Max(-500, Math.Min(500, dx));
            dy = Math.Max(-500, Math.Min(500, dy));
            return SendMouseInput(MOUSEEVENTF_MOVE, dx, dy, 0) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"sendinput_failed\"}";
        }

        if (cmd == "mouseclick")
        {
            return HandleMouseButton("click", arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"click_failed\"}";
        }

        if (cmd == "mousedown")
        {
            return HandleMouseButton("down", arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"down_failed\"}";
        }

        if (cmd == "mouseup")
        {
            return HandleMouseButton("up", arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"up_failed\"}";
        }

        if (cmd == "mousescroll" && arg.Length > 0)
        {
            int delta;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out delta))
                return "{\"ok\":false,\"error\":\"bad_scroll\"}";
            delta = Math.Max(-1200, Math.Min(1200, delta));
            return SendMouseInput(MOUSEEVENTF_WHEEL, 0, 0, unchecked((uint)delta)) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"scroll_failed\"}";
        }

        if (cmd == "showdesktop")
        {
            const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
            const uint KEYEVENTF_KEYUP = 0x0002;
            const byte VK_LWIN = 0x5B;
            const byte VK_D = 0x44;
            keybd_event(VK_LWIN, 0, KEYEVENTF_EXTENDEDKEY, UIntPtr.Zero);
            try
            {
                Thread.Sleep(15);
                keybd_event(VK_D, 0, 0, UIntPtr.Zero);
                Thread.Sleep(18);
                keybd_event(VK_D, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            }
            finally
            {
                keybd_event(VK_LWIN, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, UIntPtr.Zero);
            }
            return "{\"ok\":true}";
        }

        if (cmd == "typetext")
        {
            return HandleTypeText(arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"type_failed\"}";
        }

        if (cmd == "sendkey" && arg.Length > 0)
        {
            return HandleSendKey(arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"unknown_sendkey\"}";
        }

        if (cmd == "setvol" && arg.Length > 0)
        {
            float pct;
            if (!float.TryParse(arg, NumberStyles.Float, CultureInfo.InvariantCulture, out pct))
                return "{\"ok\":false,\"error\":\"bad_volume\"}";
            float scalar = Math.Max(0f, Math.Min(1f, pct / 100f));
            var ep = GetEndpoint();
            if (ep == null) return "{\"ok\":false,\"error\":\"no_audio_device\"}";
            ep.SetMasterLevel(scalar, ref ctx);
            if (scalar > 0.01f) ep.SetMuted(false, ref ctx);
            return HandleStatus();
        }

        if (cmd == "mute" && arg.Length > 0)
        {
            var ep = GetEndpoint();
            if (ep == null) return "{\"ok\":false,\"error\":\"no_audio_device\"}";
            string val = arg.ToLowerInvariant();
            if (val == "toggle")
            {
                bool cur;
                ep.GetMuted(out cur);
                ep.SetMuted(!cur, ref ctx);
            }
            else
            {
                ep.SetMuted(val == "true" || val == "1" || val == "on", ref ctx);
            }
            return HandleStatus();
        }

        if (cmd == "key" && arg.Length > 0)
        {
            string k = arg.ToLowerInvariant();
            if (k == "playpause" || k == "toggle" || k == "play" || k == "pause") SendTap(0xB3);
            else if (k == "next") SendTap(0xB0);
            else if (k == "previous" || k == "prev") SendTap(0xB1);
            else if (k == "stop") SendTap(0xB2);
            else if (k == "volup") SendTap(0xAF);
            else if (k == "voldown") SendTap(0xAE);
            else if (k == "mute") SendTap(0xAD);
            else if (k == "f11") SendTap(0x7A);
            else return "{\"ok\":false,\"error\":\"unknown_key\"}";
            return "{\"ok\":true}";
        }

        if (cmd == "displayoff")
        {
            Thread.Sleep(250);
            PostMessage((IntPtr)0xFFFF, WM_SYSCOMMAND, (IntPtr)SC_MONITORPOWER, (IntPtr)2);
            return "{\"ok\":true}";
        }

        if (cmd == "lock")
        {
            bool ok = LockWorkStation();
            return ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"lock_failed\"}";
        }

        if (cmd == "sleep")
        {
            bool ok = SetSuspendState(false, false, false);
            return ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"sleep_failed\"}";
        }

        if (cmd == "hibernate")
        {
            bool ok = SetSuspendState(true, false, false);
            return ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"hibernate_failed\"}";
        }

        if (cmd == "getbrightness")
        {
            try
            {
                using (var searcher = new ManagementObjectSearcher("root\\WMI", "SELECT CurrentBrightness FROM WmiMonitorBrightness"))
                {
                    foreach (ManagementObject obj in searcher.Get())
                    {
                        object val = obj["CurrentBrightness"];
                        if (val != null)
                        {
                            int lvl = Convert.ToInt32(val, CultureInfo.InvariantCulture);
                            return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"supported\":true,\"level\":{0}}}", lvl);
                        }
                    }
                }
                return "{\"ok\":true,\"supported\":false,\"level\":0}";
            }
            catch
            {
                return "{\"ok\":false,\"supported\":false,\"level\":0}";
            }
        }

        if (cmd == "setbrightness" && arg.Length > 0)
        {
            int raw;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out raw))
                return "{\"ok\":false,\"supported\":false,\"error\":\"bad_brightness\"}";
            int clamped = Math.Max(0, Math.Min(100, raw));
            try
            {
                using (var searcher = new ManagementObjectSearcher("root\\WMI", "SELECT * FROM WmiMonitorBrightnessMethods"))
                {
                    foreach (ManagementObject obj in searcher.Get())
                    {
                        obj.InvokeMethod("WmiSetBrightness", new object[] { (uint)1, (byte)clamped });
                        return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"supported\":true,\"level\":{0}}}", clamped);
                    }
                }
                return "{\"ok\":false,\"supported\":false,\"error\":\"no_internal_display\"}";
            }
            catch (Exception ex)
            {
                return "{\"ok\":false,\"supported\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
            }
        }

        return "{\"ok\":false,\"error\":\"unknown_cmd\"}";
    }

    [STAThread]
    private static int Main(string[] args)
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = new UTF8Encoding(false);

        if (args.Length > 0 && args[0] == "--daemon")
        {
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                if (line.Trim().Equals("exit", StringComparison.OrdinalIgnoreCase)) break;
                try
                {
                    Console.WriteLine(ExecuteLine(line));
                }
                catch (Exception ex)
                {
                    Console.WriteLine("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}");
                }
                Console.Out.Flush();
            }
            return 0;
        }

        try
        {
            Console.WriteLine(ExecuteLine(string.Join(" ", args)));
            return 0;
        }
        catch (Exception ex)
        {
            Console.WriteLine("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}");
            return 1;
        }
    }
}
