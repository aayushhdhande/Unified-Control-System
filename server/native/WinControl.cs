using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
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

    private static readonly object OutputLock = new object();
    private static readonly object ConfigLock = new object();
    private static readonly object InputQueueLock = new object();
    private static readonly Queue<string> InputQueue = new Queue<string>();
    private static readonly AutoResetEvent InputReady = new AutoResetEvent(false);
    private static bool _shutdownInput = false;

    private static ulong _lastIdleTime = 0;
    private static ulong _lastKernelTime = 0;
    private static ulong _lastUserTime = 0;
    private static bool _hasCpuSample = false;

    private static readonly HashSet<string> BlockedProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "TextInputHost", "ShellExperienceHost", "StartMenuExperienceHost",
        "SearchHost", "SearchApp", "LockApp", "Widgets", "WidgetService",
        "NVIDIA Overlay", "NVIDIA Share", "NVIDIA GeForce Overlay", "nvcontainer",
        "GameBar", "GameBarPresenceWriter", "XboxGameBarWidgets", "msedgewebview2",
        "RtkAudUService", "RtkAudUService64", "Nahimic", "NahimicSvc64", "NahimicService",
        "dwm", "ctfmon", "TabTip", "LogonUI", "SystemSettings", "WinControl", "MediaBridge",
        "UnifiedControlSystem", "PowerToys.Settings", "PowerToys.FancyZones", "PowerToys.ColorPickerUI"
    };

    private static HashSet<string> ProtectedFromKill = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "explorer", "dwm", "csrss", "wininit", "winlogon", "services", "lsass", "svchost",
        "smss", "System", "Idle", "Registry", "Memory Compression", "fontdrvhost", "sihost",
        "taskhostw", "RuntimeBroker", "ShellExperienceHost", "StartMenuExperienceHost",
        "SearchHost", "SearchApp", "TextInputHost", "Widgets", "WidgetService", "LockApp",
        "ctfmon", "TabTip", "LogonUI", "conhost", "audiodg", "WmiPrvSE", "spoolsv",
        "SecurityHealthService", "SecurityHealthSystray", "MsMpEng", "NisSrv",
        "NVDisplay.Container", "nvcontainer", "NVIDIA Overlay", "NVIDIA Share",
        "RtkAudUService", "RtkAudUService64", "Nahimic", "NahimicSvc64", "NahimicService",
        "WinControl", "MediaBridge", "UnifiedControlSystem", "dllhost", "dasHost", "WUDFHost"
    };

    private static HashSet<string> KnownTrayAppProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "EpicGamesLauncher", "EpicWebHelper", "UnrealCEFSubProcess", "steam", "steamwebhelper",
        "Discord", "Spotify", "RiotClientServices", "RiotClientUx", "RiotClientUxRender",
        "obs64", "obs-ffmpeg-mux", "Battle.net", "EADesktop", "EALaunchHelper",
        "UbisoftConnect", "upc", "Overwolf", "brave", "chrome", "msedge", "firefox",
        "vlc", "Telegram", "WhatsApp", "Slack", "Teams", "ms-teams", "Zoom"
    };

    private static readonly HashSet<string> BlockedTitles = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Program Manager", "Windows Input Experience", "Microsoft Text Input Application",
        "NVIDIA GeForce Overlay", "NVIDIA GeForce Overlay DT", "PopupHost", "Default IME",
        "MSCTFIME UI", "Settings", "MainWindow"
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
    private struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct FILETIME
    {
        public uint dwLowDateTime;
        public uint dwHighDateTime;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    private struct MEMORYSTATUSEX
    {
        public uint dwLength;
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    private struct PHYSICAL_MONITOR
    {
        public IntPtr hPhysicalMonitor;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string szPhysicalMonitorDescription;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY
    {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct PROPVARIANT
    {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr pwszVal;
    }

    private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
    private delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);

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
    private const uint MOUSEEVENTF_HWHEEL = 0x1000;
    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_UNICODE = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT { public uint type; public InputUnion u; }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("kernel32.dll")]
    private static extern bool GetSystemPowerStatus(out PowerStatus status);
    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetSystemTimes(out FILETIME idleTime, out FILETIME kernelTime, out FILETIME userTime);
    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);
    [DllImport("kernel32.dll")]
    private static extern ulong GetTickCount64();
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
    private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);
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
    [DllImport("dxva2.dll", SetLastError = true)]
    private static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, out uint pdwNumberOfPhysicalMonitors);
    [DllImport("dxva2.dll", SetLastError = true)]
    private static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, uint dwPhysicalMonitorArraySize, [Out] PHYSICAL_MONITOR[] pPhysicalMonitorArray);
    [DllImport("dxva2.dll", SetLastError = true)]
    private static extern bool DestroyPhysicalMonitors(uint dwPhysicalMonitorArraySize, [In] PHYSICAL_MONITOR[] pPhysicalMonitorArray);
    [DllImport("dxva2.dll", SetLastError = true)]
    private static extern bool GetMonitorBrightness(IntPtr hMonitor, out uint pdwMinimumBrightness, out uint pdwCurrentBrightness, out uint pdwMaximumBrightness);
    [DllImport("dxva2.dll", SetLastError = true)]
    private static extern bool SetMonitorBrightness(IntPtr hMonitor, uint dwNewBrightness);
    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PROPVARIANT pvar);

    // Core Audio COM Interfaces
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class AudioEnumeratorClass { }

    [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]
    private class PolicyConfigClientClass { }

    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig
    {
        int GetMixFormat();
        int GetDeviceFormat();
        int ResetDeviceFormat();
        int SetDeviceFormat();
        int GetProcessingPeriod();
        int SetProcessingPeriod();
        int GetShareMode();
        int SetShareMode();
        int GetPropertyValue();
        int SetPropertyValue();
        [PreserveSig]
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int eRole);
    }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        [PreserveSig]
        int GetDefaultEndpoint(int dataFlow, int role, out IAudioDevice device);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceCollection
    {
        [PreserveSig]
        int GetCount(out uint count);
        [PreserveSig]
        int Item(uint index, out IAudioDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, int ctx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig]
        int OpenPropertyStore(int stgmAccess, out IPropertyStore props);
        [PreserveSig]
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        [PreserveSig]
        int GetCount(out uint count);
        [PreserveSig]
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        [PreserveSig]
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IEndpointVol
    {
        int Unused0(); int Unused1(); int Unused2(); int Unused3();
        [PreserveSig] int SetMasterLevel(float level, ref Guid ctx);
        int Unused5();
        [PreserveSig] int GetMasterLevel(out float level);
        int Unused7(); int Unused8(); int Unused9(); int Unused10();
        [PreserveSig] int SetMuted([MarshalAs(UnmanagedType.Bool)] bool muted, ref Guid ctx);
        [PreserveSig] int GetMuted([MarshalAs(UnmanagedType.Bool)] out bool muted);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionManager2
    {
        int UnusedGetAudioSessionControl();
        int UnusedGetSimpleAudioVolume();
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object control);
    }

    [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        int SetDisplayName();
        int GetIconPath();
        int SetIconPath();
        int GetGroupingParam();
        int SetGroupingParam();
        int RegisterAudioSessionNotification();
        int UnregisterAudioSessionNotification();
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint pid);
        [PreserveSig] int IsSystemSoundsSession();
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool muted, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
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

    private static string AttachId(string json, string reqId)
    {
        if (string.IsNullOrEmpty(reqId) || string.IsNullOrEmpty(json) || json[0] != '{')
            return json;
        return "{\"id\":" + reqId + "," + json.Substring(1);
    }

    private static void WriteLineSynced(string json, string reqId)
    {
        string line = AttachId(json, reqId);
        lock (OutputLock)
        {
            Console.Out.WriteLine(line);
            Console.Out.Flush();
        }
    }

    private static void SplitRequest(string rawLine, out string reqId, out string cmd, out string arg)
    {
        reqId = string.Empty;
        string trimmed = (rawLine ?? string.Empty).Trim();
        int sp = trimmed.IndexOf(' ');
        if (sp > 0)
        {
            string first = trimmed.Substring(0, sp);
            long parsedId;
            if (long.TryParse(first, NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedId))
            {
                reqId = parsedId.ToString(CultureInfo.InvariantCulture);
                trimmed = trimmed.Substring(sp + 1).Trim();
                sp = trimmed.IndexOf(' ');
            }
        }
        cmd = (sp >= 0 ? trimmed.Substring(0, sp) : trimmed).ToLowerInvariant();
        arg = sp >= 0 ? trimmed.Substring(sp + 1).Trim() : string.Empty;
    }

    private static bool IsFastInputCommand(string cmd)
    {
        return cmd == "mousemove" || cmd == "mouseclick" || cmd == "mousedown" ||
               cmd == "mouseup" || cmd == "mousescroll" || cmd == "mousehscroll" ||
               cmd == "mousezoom" || cmd == "typetext" || cmd == "sendkey" || cmd == "sendmacro";
    }

    private static bool IsProtected(string name)
    {
        lock (ConfigLock)
        {
            return ProtectedFromKill.Contains(name ?? string.Empty);
        }
    }

    private static bool IsKnownTray(string name)
    {
        lock (ConfigLock)
        {
            return KnownTrayAppProcesses.Contains(name ?? string.Empty);
        }
    }

    private static HashSet<string> SnapshotKnownTray()
    {
        lock (ConfigLock)
        {
            return new HashSet<string>(KnownTrayAppProcesses, StringComparer.OrdinalIgnoreCase);
        }
    }

    private static string HandleSetConfig(string base64Utf8)
    {
        if (string.IsNullOrEmpty(base64Utf8)) return "{\"ok\":false,\"error\":\"empty_config\"}";
        try
        {
            string raw = Encoding.UTF8.GetString(Convert.FromBase64String(base64Utf8));
            // Simple pipe-delimited config format: protected=a,b,c\ntray=x,y,z
            var nextProtected = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var nextTray = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool gotProt = false;
            bool gotTray = false;
            string[] lines = raw.Split(new[] { '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < lines.Length; i++)
            {
                string l = lines[i];
                if (l.StartsWith("protected=", StringComparison.OrdinalIgnoreCase))
                {
                    gotProt = true;
                    string[] vals = l.Substring(10).Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                    for (int j = 0; j < vals.Length; j++)
                    {
                        string v = vals[j].Trim();
                        if (v.Length > 0) nextProtected.Add(v);
                    }
                }
                else if (l.StartsWith("tray=", StringComparison.OrdinalIgnoreCase))
                {
                    gotTray = true;
                    string[] vals = l.Substring(5).Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                    for (int j = 0; j < vals.Length; j++)
                    {
                        string v = vals[j].Trim();
                        if (v.Length > 0) nextTray.Add(v);
                    }
                }
            }
            lock (ConfigLock)
            {
                if (gotProt && nextProtected.Count > 0)
                {
                    // Always keep essential system/self processes protected.
                    nextProtected.Add("explorer");
                    nextProtected.Add("dwm");
                    nextProtected.Add("csrss");
                    nextProtected.Add("lsass");
                    nextProtected.Add("services");
                    nextProtected.Add("winlogon");
                    nextProtected.Add("WinControl");
                    nextProtected.Add("MediaBridge");
                    nextProtected.Add("UnifiedControlSystem");
                    ProtectedFromKill = nextProtected;
                }
                if (gotTray)
                {
                    KnownTrayAppProcesses = nextTray;
                }
            }
            return "{\"ok\":true}";
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
        }
    }

    private static bool SendMouseInput(uint flags, int dx, int dy, uint mouseData)
    {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].u.mi.dx = dx;
        inputs[0].u.mi.dy = dy;
        inputs[0].u.mi.mouseData = mouseData;
        inputs[0].u.mi.dwFlags = flags;
        return SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT))) == 1;
    }

    private static INPUT MakeKeyVk(ushort vk, uint flags)
    {
        INPUT input = new INPUT();
        input.type = INPUT_KEYBOARD;
        input.u.ki.wVk = vk;
        input.u.ki.dwFlags = flags;
        return input;
    }

    private static INPUT MakeKeyUnicode(char ch, bool keyUp)
    {
        INPUT input = new INPUT();
        input.type = INPUT_KEYBOARD;
        input.u.ki.wScan = ch;
        input.u.ki.dwFlags = KEYEVENTF_UNICODE | (keyUp ? KEYEVENTF_KEYUP : 0);
        return input;
    }

    private static bool HandleTypeText(string base64Utf8)
    {
        if (string.IsNullOrEmpty(base64Utf8)) return true;
        byte[] bytes;
        try { bytes = Convert.FromBase64String(base64Utf8); }
        catch { return false; }
        string text = Encoding.UTF8.GetString(bytes);
        if (text.Length > 1000) text = text.Substring(0, 1000);

        var list = new List<INPUT>(text.Length * 2);
        for (int i = 0; i < text.Length; i++)
        {
            char c = text[i];
            if (c == '\r') continue;
            if (c == '\n') { list.Add(MakeKeyVk(0x0D, 0)); list.Add(MakeKeyVk(0x0D, KEYEVENTF_KEYUP)); }
            else if (c == '\t') { list.Add(MakeKeyVk(0x09, 0)); list.Add(MakeKeyVk(0x09, KEYEVENTF_KEYUP)); }
            else { list.Add(MakeKeyUnicode(c, false)); list.Add(MakeKeyUnicode(c, true)); }
        }
        if (list.Count == 0) return true;
        INPUT[] arr = list.ToArray();
        return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == (uint)arr.Length;
    }

    private static bool HandleSendKeyCombo(ushort[] mods, ushort vk, uint vkFlags)
    {
        var list = new List<INPUT>(mods.Length * 2 + 2);
        for (int i = 0; i < mods.Length; i++)
        {
            uint mf = (mods[i] == 0x5B || mods[i] == 0x5C) ? KEYEVENTF_EXTENDEDKEY : 0;
            list.Add(MakeKeyVk(mods[i], mf));
        }
        list.Add(MakeKeyVk(vk, vkFlags));
        list.Add(MakeKeyVk(vk, vkFlags | KEYEVENTF_KEYUP));
        for (int i = mods.Length - 1; i >= 0; i--)
        {
            uint mf = (mods[i] == 0x5B || mods[i] == 0x5C) ? KEYEVENTF_EXTENDEDKEY : 0;
            list.Add(MakeKeyVk(mods[i], mf | KEYEVENTF_KEYUP));
        }
        INPUT[] arr = list.ToArray();
        return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == (uint)arr.Length;
    }

    private static bool HandleSendSingleKey(ushort vk, uint extFlag)
    {
        return HandleSendKeyCombo(new ushort[0], vk, extFlag);
    }

    private static bool TryParseKeyName(string name, out ushort vk, out uint ext)
    {
        vk = 0; ext = 0;
        string k = (name ?? string.Empty).Trim().ToLowerInvariant();
        if (k.Length == 1)
        {
            char c = k[0];
            if (c >= 'a' && c <= 'z') { vk = (ushort)char.ToUpperInvariant(c); return true; }
            if (c >= '0' && c <= '9') { vk = (ushort)c; return true; }
        }
        if (k == "enter" || k == "return") { vk = 0x0D; return true; }
        if (k == "backspace" || k == "bksp") { vk = 0x08; return true; }
        if (k == "tab") { vk = 0x09; return true; }
        if (k == "esc" || k == "escape") { vk = 0x1B; return true; }
        if (k == "space") { vk = 0x20; return true; }
        if (k == "delete" || k == "del") { vk = 0x2E; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "left") { vk = 0x25; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "up") { vk = 0x26; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "right") { vk = 0x27; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "down") { vk = 0x28; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "pageup" || k == "pgup") { vk = 0x21; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "pagedown" || k == "pgdn") { vk = 0x22; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "home") { vk = 0x24; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "end") { vk = 0x23; ext = KEYEVENTF_EXTENDEDKEY; return true; }
        if (k == "f1") { vk = 0x70; return true; }
        if (k == "f2") { vk = 0x71; return true; }
        if (k == "f3") { vk = 0x72; return true; }
        if (k == "f4") { vk = 0x73; return true; }
        if (k == "f5") { vk = 0x74; return true; }
        if (k == "f6") { vk = 0x75; return true; }
        if (k == "f7") { vk = 0x76; return true; }
        if (k == "f8") { vk = 0x77; return true; }
        if (k == "f9") { vk = 0x78; return true; }
        if (k == "f10") { vk = 0x79; return true; }
        if (k == "f11") { vk = 0x7A; return true; }
        if (k == "f12") { vk = 0x7B; return true; }
        return false;
    }

    private static bool HandleSendMacro(string combo)
    {
        string raw = (combo ?? string.Empty).Trim();
        if (raw.Length == 0) return false;
        string[] parts = raw.Split(new[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0 || parts.Length > 4) return false;

        var mods = new List<ushort>();
        ushort mainVk = 0;
        uint mainExt = 0;

        for (int i = 0; i < parts.Length; i++)
        {
            string p = parts[i].Trim().ToLowerInvariant();
            if (i < parts.Length - 1)
            {
                if (p == "ctrl" || p == "control") mods.Add(0x11);
                else if (p == "alt") mods.Add(0x12);
                else if (p == "shift") mods.Add(0x10);
                else if (p == "win" || p == "meta" || p == "cmd") mods.Add(0x5B);
                else return false;
            }
            else
            {
                if (!TryParseKeyName(p, out mainVk, out mainExt)) return false;
            }
        }
        return HandleSendKeyCombo(mods.ToArray(), mainVk, mainExt);
    }

    private static bool HandleSendKey(string name)
    {
        string k = (name ?? string.Empty).ToLowerInvariant();
        if (k == "selectall") return HandleSendKeyCombo(new ushort[] { 0x11 }, 0x41, 0);
        if (k == "copy") return HandleSendKeyCombo(new ushort[] { 0x11 }, 0x43, 0);
        if (k == "paste") return HandleSendKeyCombo(new ushort[] { 0x11 }, 0x56, 0);
        if (k == "undo") return HandleSendKeyCombo(new ushort[] { 0x11 }, 0x5A, 0);
        if (k == "alttab") return HandleSendKeyCombo(new ushort[] { 0x12 }, 0x09, 0);
        ushort vk; uint ext;
        if (TryParseKeyName(k, out vk, out ext)) return HandleSendSingleKey(vk, ext);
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

    private static bool HandleMouseZoom(int delta)
    {
        INPUT[] inputs = new INPUT[3];
        inputs[0] = MakeKeyVk(0x11, 0);
        inputs[1].type = INPUT_MOUSE;
        inputs[1].u.mi.mouseData = unchecked((uint)delta);
        inputs[1].u.mi.dwFlags = MOUSEEVENTF_WHEEL;
        inputs[2] = MakeKeyVk(0x11, KEYEVENTF_KEYUP);
        return SendInput(3, inputs, Marshal.SizeOf(typeof(INPUT))) == 3;
    }

    private static IAudioDevice GetDefaultAudioDevice()
    {
        var enumerator = (IAudioEnumerator)new AudioEnumeratorClass();
        IAudioDevice device;
        if (enumerator.GetDefaultEndpoint(0, 1, out device) != 0 || device == null) return null;
        return device;
    }

    private static IEndpointVol GetEndpoint()
    {
        var device = GetDefaultAudioDevice();
        if (device == null) return null;
        var iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        object obj;
        if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0 || obj == null) return null;
        return obj as IEndpointVol;
    }

    private static string GetDeviceFriendlyName(IAudioDevice device)
    {
        try
        {
            IPropertyStore store;
            if (device.OpenPropertyStore(0, out store) != 0 || store == null) return string.Empty;
            var pk = new PROPERTYKEY { fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 14 };
            PROPVARIANT pv;
            if (store.GetValue(ref pk, out pv) != 0) return string.Empty;
            string name = string.Empty;
            if (pv.vt == 31 && pv.pwszVal != IntPtr.Zero) // VT_LPWSTR
            {
                name = Marshal.PtrToStringUni(pv.pwszVal) ?? string.Empty;
            }
            PropVariantClear(ref pv);
            return name;
        }
        catch { return string.Empty; }
    }

    private static string HandleListAudioOutputs()
    {
        try
        {
            var enumerator = (IAudioEnumerator)new AudioEnumeratorClass();
            string defaultId = string.Empty;
            IAudioDevice defDev;
            if (enumerator.GetDefaultEndpoint(0, 1, out defDev) == 0 && defDev != null)
            {
                defDev.GetId(out defaultId);
            }

            IMMDeviceCollection col;
            if (enumerator.EnumAudioEndpoints(0, 1 /* DEVICE_STATE_ACTIVE */, out col) != 0 || col == null)
                return "{\"ok\":false,\"error\":\"enum_failed\",\"outputs\":[]}";

            uint count = 0;
            col.GetCount(out count);
            var items = new List<string>();
            for (uint i = 0; i < count; i++)
            {
                IAudioDevice dev;
                if (col.Item(i, out dev) != 0 || dev == null) continue;
                string id = string.Empty;
                dev.GetId(out id);
                string name = GetDeviceFriendlyName(dev);
                if (string.IsNullOrEmpty(name)) name = "Audio Output " + (i + 1).ToString(CultureInfo.InvariantCulture);
                bool isDef = !string.IsNullOrEmpty(defaultId) && string.Equals(id, defaultId, StringComparison.OrdinalIgnoreCase);
                items.Add(
                    "{\"id\":\"" + EscapeJson(id) + "\",\"name\":\"" + EscapeJson(name) +
                    "\",\"isDefault\":" + (isDef ? "true" : "false") + "}"
                );
            }
            return "{\"ok\":true,\"outputs\":[" + string.Join(",", items.ToArray()) + "]}";
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\",\"outputs\":[]}";
        }
    }

    private static string HandleSetAudioOutput(string deviceId)
    {
        if (string.IsNullOrEmpty(deviceId)) return "{\"ok\":false,\"error\":\"missing_device_id\"}";
        try
        {
            var pc = (IPolicyConfig)new PolicyConfigClientClass();
            pc.SetDefaultEndpoint(deviceId, 0); // eConsole
            pc.SetDefaultEndpoint(deviceId, 1); // eMultimedia
            pc.SetDefaultEndpoint(deviceId, 2); // eCommunications
            return "{\"ok\":true}";
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
        }
    }

    private static IAudioSessionEnumerator GetSessionEnumerator()
    {
        var dev = GetDefaultAudioDevice();
        if (dev == null) return null;
        var iid = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        object obj;
        if (dev.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0 || obj == null) return null;
        var mgr = obj as IAudioSessionManager2;
        if (mgr == null) return null;
        IAudioSessionEnumerator en;
        if (mgr.GetSessionEnumerator(out en) != 0) return null;
        return en;
    }

    private static string HandleListAudioSessions()
    {
        try
        {
            var en = GetSessionEnumerator();
            if (en == null) return "{\"ok\":true,\"sessions\":[]}";
            int count = 0;
            en.GetCount(out count);
            var byPid = new Dictionary<int, string>();
            var items = new List<string>();
            for (int i = 0; i < count; i++)
            {
                object rawCtrl;
                if (en.GetSession(i, out rawCtrl) != 0 || rawCtrl == null) continue;
                var ctrl2 = rawCtrl as IAudioSessionControl2;
                var vol = rawCtrl as ISimpleAudioVolume;
                if (ctrl2 == null || vol == null) continue;

                int state = 0;
                ctrl2.GetState(out state);
                if (state == 2) continue; // expired

                uint rawPid = 0;
                ctrl2.GetProcessId(out rawPid);
                int pid = (int)rawPid;
                if (pid <= 0 || byPid.ContainsKey(pid)) continue;

                string procName = string.Empty;
                try
                {
                    using (var p = Process.GetProcessById(pid)) { procName = p.ProcessName ?? string.Empty; }
                }
                catch { continue; }
                if (procName.Length == 0) continue;

                string disp = string.Empty;
                ctrl2.GetDisplayName(out disp);
                if (string.IsNullOrEmpty(disp) || disp.StartsWith("@")) disp = procName;

                float lvl = 1f;
                bool muted = false;
                vol.GetMasterVolume(out lvl);
                vol.GetMute(out muted);
                int pct = (int)Math.Round(Math.Max(0f, Math.Min(1f, lvl)) * 100f);

                byPid[pid] = procName;
                items.Add(
                    "{\"pid\":" + pid.ToString(CultureInfo.InvariantCulture) +
                    ",\"processName\":\"" + EscapeJson(procName) +
                    "\",\"displayName\":\"" + EscapeJson(disp) +
                    "\",\"volume\":" + pct.ToString(CultureInfo.InvariantCulture) +
                    ",\"muted\":" + (muted ? "true" : "false") +
                    ",\"state\":" + state.ToString(CultureInfo.InvariantCulture) + "}"
                );
            }
            return "{\"ok\":true,\"sessions\":[" + string.Join(",", items.ToArray()) + "]}";
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\",\"sessions\":[]}";
        }
    }

    private static string HandleSetSessionAudio(int targetPid, bool isMuteCmd, string valArg)
    {
        try
        {
            var en = GetSessionEnumerator();
            if (en == null) return "{\"ok\":false,\"error\":\"no_session_manager\"}";
            int count = 0;
            en.GetCount(out count);
            bool found = false;
            Guid ctx = Guid.Empty;
            for (int i = 0; i < count; i++)
            {
                object rawCtrl;
                if (en.GetSession(i, out rawCtrl) != 0 || rawCtrl == null) continue;
                var ctrl2 = rawCtrl as IAudioSessionControl2;
                var vol = rawCtrl as ISimpleAudioVolume;
                if (ctrl2 == null || vol == null) continue;
                uint rawPid = 0;
                ctrl2.GetProcessId(out rawPid);
                if ((int)rawPid != targetPid) continue;

                found = true;
                if (isMuteCmd)
                {
                    string v = (valArg ?? "toggle").ToLowerInvariant();
                    if (v == "toggle")
                    {
                        bool cur = false;
                        vol.GetMute(out cur);
                        vol.SetMute(!cur, ref ctx);
                    }
                    else
                    {
                        vol.SetMute(v == "true" || v == "1" || v == "on", ref ctx);
                    }
                }
                else
                {
                    float pct;
                    if (!float.TryParse(valArg, NumberStyles.Float, CultureInfo.InvariantCulture, out pct))
                        return "{\"ok\":false,\"error\":\"bad_volume\"}";
                    float scalar = Math.Max(0f, Math.Min(1f, pct / 100f));
                    vol.SetMasterVolume(scalar, ref ctx);
                    if (scalar > 0.01f) vol.SetMute(false, ref ctx);
                }
            }
            return found ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"session_not_found\"}";
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
        }
    }

    private static string HandleGetClipboard()
    {
        string result = string.Empty;
        string error = string.Empty;
        var t = new Thread(delegate()
        {
            for (int attempt = 0; attempt < 4; attempt++)
            {
                try
                {
                    if (Clipboard.ContainsText()) result = Clipboard.GetText() ?? string.Empty;
                    else result = string.Empty;
                    error = string.Empty;
                    break;
                }
                catch (Exception ex)
                {
                    error = ex.Message;
                    Thread.Sleep(50);
                }
            }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join(2000);
        if (error.Length > 0) return "{\"ok\":false,\"error\":\"" + EscapeJson(error) + "\"}";
        if (result.Length > 16000) result = result.Substring(0, 16000);
        return "{\"ok\":true,\"text\":\"" + EscapeJson(result) + "\"}";
    }

    private static string HandleSetClipboard(string base64Utf8)
    {
        string text;
        try { text = Encoding.UTF8.GetString(Convert.FromBase64String(base64Utf8 ?? string.Empty)); }
        catch { return "{\"ok\":false,\"error\":\"bad_base64\"}"; }
        if (text.Length > 16000) text = text.Substring(0, 16000);

        string error = string.Empty;
        var t = new Thread(delegate()
        {
            for (int attempt = 0; attempt < 4; attempt++)
            {
                try
                {
                    if (text.Length == 0) Clipboard.Clear();
                    else Clipboard.SetText(text);
                    error = string.Empty;
                    break;
                }
                catch (Exception ex)
                {
                    error = ex.Message;
                    Thread.Sleep(50);
                }
            }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join(2000);
        if (error.Length > 0) return "{\"ok\":false,\"error\":\"" + EscapeJson(error) + "\"}";
        return "{\"ok\":true}";
    }

    private static string HandleScreenshot(int maxWidth, int quality)
    {
        try
        {
            maxWidth = Math.Max(320, Math.Min(1920, maxWidth));
            quality = Math.Max(15, Math.Min(90, quality));
            Rectangle bounds = Screen.PrimaryScreen.Bounds;
            int outW = bounds.Width > maxWidth ? maxWidth : bounds.Width;
            int outH = (int)Math.Round(bounds.Height * ((double)outW / bounds.Width));

            using (var full = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(full))
                {
                    g.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size);
                }
                using (var resized = new Bitmap(outW, outH, PixelFormat.Format24bppRgb))
                {
                    using (var rg = Graphics.FromImage(resized))
                    {
                        rg.InterpolationMode = InterpolationMode.Bilinear;
                        rg.DrawImage(full, 0, 0, outW, outH);
                    }
                    ImageCodecInfo jpegCodec = null;
                    ImageCodecInfo[] codecs = ImageCodecInfo.GetImageEncoders();
                    for (int i = 0; i < codecs.Length; i++)
                    {
                        if (codecs[i].FormatID == ImageFormat.Jpeg.Guid) { jpegCodec = codecs[i]; break; }
                    }
                    using (var ms = new MemoryStream())
                    {
                        if (jpegCodec != null)
                        {
                            var encParams = new EncoderParameters(1);
                            encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
                            resized.Save(ms, jpegCodec, encParams);
                            encParams.Dispose();
                        }
                        else
                        {
                            resized.Save(ms, ImageFormat.Jpeg);
                        }
                        string b64 = Convert.ToBase64String(ms.ToArray());
                        return string.Format(
                            CultureInfo.InvariantCulture,
                            "{{\"ok\":true,\"width\":{0},\"height\":{1},\"mime\":\"image/jpeg\",\"data\":\"{2}\"}}",
                            outW, outH, b64
                        );
                    }
                }
            }
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
        }
    }

    private static ulong FileTimeToUlong(FILETIME ft)
    {
        return (((ulong)ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
    }

    private static string HandleSysInfo()
    {
        int cpuPct = 0;
        FILETIME idleFt, kernelFt, userFt;
        if (GetSystemTimes(out idleFt, out kernelFt, out userFt))
        {
            ulong idle = FileTimeToUlong(idleFt);
            ulong kernel = FileTimeToUlong(kernelFt);
            ulong user = FileTimeToUlong(userFt);
            if (_hasCpuSample)
            {
                ulong dIdle = idle - _lastIdleTime;
                ulong dTotal = (kernel - _lastKernelTime) + (user - _lastUserTime);
                if (dTotal > 0)
                {
                    cpuPct = (int)Math.Round(Math.Max(0.0, Math.Min(100.0, (1.0 - ((double)dIdle / dTotal)) * 100.0)));
                }
            }
            _lastIdleTime = idle;
            _lastKernelTime = kernel;
            _lastUserTime = user;
            _hasCpuSample = true;
        }

        ulong ramTotalMb = 0;
        ulong ramUsedMb = 0;
        uint ramPct = 0;
        MEMORYSTATUSEX mem = new MEMORYSTATUSEX();
        mem.dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
        if (GlobalMemoryStatusEx(ref mem))
        {
            ramTotalMb = mem.ullTotalPhys / (1024 * 1024);
            ramUsedMb = (mem.ullTotalPhys - mem.ullAvailPhys) / (1024 * 1024);
            ramPct = mem.dwMemoryLoad;
        }

        double diskUsedGb = 0;
        double diskTotalGb = 0;
        int diskPct = 0;
        try
        {
            var drive = new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory));
            if (drive.IsReady && drive.TotalSize > 0)
            {
                diskTotalGb = Math.Round(drive.TotalSize / 1073741824.0, 1);
                diskUsedGb = Math.Round((drive.TotalSize - drive.AvailableFreeSpace) / 1073741824.0, 1);
                diskPct = (int)Math.Round(((double)(drive.TotalSize - drive.AvailableFreeSpace) / drive.TotalSize) * 100.0);
            }
        }
        catch { }

        ulong uptimeSec = GetTickCount64() / 1000;

        return string.Format(
            CultureInfo.InvariantCulture,
            "{{\"ok\":true,\"cpuPercent\":{0},\"ramUsedMb\":{1},\"ramTotalMb\":{2},\"ramPercent\":{3},\"diskUsedGb\":{4},\"diskTotalGb\":{5},\"diskPercent\":{6},\"uptimeSec\":{7}}}",
            cpuPct, ramUsedMb, ramTotalMb, ramPct, diskUsedGb, diskTotalGb, diskPct, uptimeSec
        );
    }

    private class ProcEntry { public int Pid; public string Name; public long MemBytes; public bool HasWindow; public bool Protected; }

    private static string HandleListProcesses()
    {
        var windowPids = new HashSet<int>();
        EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            string pn; int pid; string t;
            if (IsTaskbarStyleWindow(hwnd, out pn, out pid, out t)) windowPids.Add(pid);
            return true;
        }, IntPtr.Zero);

        var list = new List<ProcEntry>();
        Process[] all = Process.GetProcesses();
        for (int i = 0; i < all.Length; i++)
        {
            Process p = all[i];
            try
            {
                if (p.Id <= 4) continue;
                string name = p.ProcessName ?? string.Empty;
                if (name.Length == 0) continue;
                list.Add(new ProcEntry
                {
                    Pid = p.Id,
                    Name = name,
                    MemBytes = p.WorkingSet64,
                    HasWindow = windowPids.Contains(p.Id),
                    Protected = IsProtected(name)
                });
            }
            catch { }
            finally { p.Dispose(); }
        }
        list.Sort(delegate(ProcEntry a, ProcEntry b) { return b.MemBytes.CompareTo(a.MemBytes); });
        int take = Math.Min(25, list.Count);
        var json = new List<string>(take);
        for (int i = 0; i < take; i++)
        {
            ProcEntry e = list[i];
            double mb = Math.Round(e.MemBytes / 1048576.0, 1);
            json.Add(
                "{\"pid\":" + e.Pid.ToString(CultureInfo.InvariantCulture) +
                ",\"name\":\"" + EscapeJson(e.Name) +
                "\",\"memoryMb\":" + mb.ToString(CultureInfo.InvariantCulture) +
                ",\"hasWindow\":" + (e.HasWindow ? "true" : "false") +
                ",\"isProtected\":" + (e.Protected ? "true" : "false") + "}"
            );
        }
        return "{\"ok\":true,\"processes\":[" + string.Join(",", json.ToArray()) + "]}";
    }

    private static string HandleKillPid(int pid)
    {
        if (pid <= 4) return "{\"ok\":false,\"error\":\"protected_pid\"}";
        HashSet<int> ancestors = GetAncestorPids();
        if (ancestors.Contains(pid)) return "{\"ok\":false,\"error\":\"protected_ancestor\"}";
        string procName = string.Empty;
        try
        {
            using (var p = Process.GetProcessById(pid)) { procName = p.ProcessName ?? string.Empty; }
        }
        catch { return "{\"ok\":false,\"error\":\"process_missing\"}"; }
        if (IsProtected(procName)) return "{\"ok\":false,\"error\":\"protected_process\"}";
        ForceKillTree(pid);
        return "{\"ok\":true,\"pid\":" + pid.ToString(CultureInfo.InvariantCulture) + ",\"processName\":\"" + EscapeJson(procName) + "\"}";
    }

    // DDC/CI Brightness Fallback for External Monitors
    private static bool TryGetDdcBrightness(out int level)
    {
        int foundLevel = -1;
        bool found = false;
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr hMon, IntPtr hdc, ref RECT rc, IntPtr data)
        {
            uint count = 0;
            if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMon, out count) || count == 0) return true;
            var arr = new PHYSICAL_MONITOR[count];
            if (!GetPhysicalMonitorsFromHMONITOR(hMon, count, arr)) return true;
            try
            {
                for (uint i = 0; i < count; i++)
                {
                    uint min = 0, cur = 0, max = 0;
                    if (GetMonitorBrightness(arr[i].hPhysicalMonitor, out min, out cur, out max) && max > min)
                    {
                        foundLevel = (int)Math.Round(((double)(cur - min) / (max - min)) * 100.0);
                        found = true;
                        return false;
                    }
                }
            }
            finally
            {
                DestroyPhysicalMonitors(count, arr);
            }
            return true;
        }, IntPtr.Zero);
        level = found ? foundLevel : 0;
        return found;
    }

    private static bool TrySetDdcBrightness(int pct)
    {
        bool anySet = false;
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr hMon, IntPtr hdc, ref RECT rc, IntPtr data)
        {
            uint count = 0;
            if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMon, out count) || count == 0) return true;
            var arr = new PHYSICAL_MONITOR[count];
            if (!GetPhysicalMonitorsFromHMONITOR(hMon, count, arr)) return true;
            try
            {
                for (uint i = 0; i < count; i++)
                {
                    uint min = 0, cur = 0, max = 0;
                    if (GetMonitorBrightness(arr[i].hPhysicalMonitor, out min, out cur, out max) && max > min)
                    {
                        uint target = min + (uint)Math.Round((pct / 100.0) * (max - min));
                        if (SetMonitorBrightness(arr[i].hPhysicalMonitor, target)) anySet = true;
                    }
                }
            }
            finally
            {
                DestroyPhysicalMonitors(count, arr);
            }
            return true;
        }, IntPtr.Zero);
        return anySet;
    }

    private static void SendTap(byte vk)
    {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    private static bool FocusHandle(IntPtr hwnd)
    {
        if (!IsWindow(hwnd)) return false;
        if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);

        IntPtr fg = GetForegroundWindow();
        uint dummy;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
        uint targetThread = GetWindowThreadProcessId(hwnd, out dummy);
        uint curThread = GetCurrentThreadId();

        bool attachedFg = false;
        bool attachedTarget = false;
        try
        {
            if (fgThread != 0 && fgThread != curThread) attachedFg = AttachThreadInput(curThread, fgThread, true);
            if (targetThread != 0 && targetThread != curThread && targetThread != fgThread) attachedTarget = AttachThreadInput(curThread, targetThread, true);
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
        procName = string.Empty; pid = 0; title = string.Empty;
        if (!IsWindowVisible(hwnd) || IsCloaked(hwnd)) return false;
        int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
        if ((exStyle & WS_EX_TOOLWINDOW) != 0) return false;
        if (GetWindow(hwnd, GW_OWNER) != IntPtr.Zero && (exStyle & WS_EX_APPWINDOW) == 0) return false;

        title = GetWindowTitle(hwnd);
        if (title.Length == 0 || BlockedTitles.Contains(title)) return false;
        if (title.IndexOf("NVIDIA GeForce Overlay", StringComparison.OrdinalIgnoreCase) >= 0) return false;
        if (title.IndexOf("Windows Input Experience", StringComparison.OrdinalIgnoreCase) >= 0) return false;

        uint rawPid;
        GetWindowThreadProcessId(hwnd, out rawPid);
        pid = (int)rawPid;
        try { using (Process p = Process.GetProcessById(pid)) { procName = p.ProcessName ?? string.Empty; } }
        catch { return false; }

        if (BlockedProcesses.Contains(procName)) return false;
        return true;
    }

    private static string HandleListWindows()
    {
        var items = new List<string>();
        EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            string procName; int pid; string title;
            if (IsTaskbarStyleWindow(hwnd, out procName, out pid, out title))
            {
                items.Add(
                    "{\"hwnd\":\"" + hwnd.ToInt64().ToString(CultureInfo.InvariantCulture) +
                    "\",\"pid\":" + pid.ToString(CultureInfo.InvariantCulture) +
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
        return r.Left <= mi.rcMonitor.Left + 4 && r.Top <= mi.rcMonitor.Top + 4 &&
               r.Right >= mi.rcMonitor.Right - 4 && r.Bottom >= mi.rcMonitor.Bottom - 4;
    }

    private static string HandleEnsureFullscreenBrowser(string browserAndHint)
    {
        string targetProc = string.Empty;
        string needle = (browserAndHint ?? string.Empty).Trim();
        int pipe = needle.IndexOf('|');
        if (pipe >= 0)
        {
            targetProc = needle.Substring(0, pipe).Trim();
            needle = needle.Substring(pipe + 1).Trim();
        }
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
                    string pn = p.ProcessName ?? string.Empty;
                    if (targetProc.Length > 0)
                    {
                        if (!string.Equals(pn, targetProc, StringComparison.OrdinalIgnoreCase)) return true;
                    }
                    else if (!string.Equals(pn, "brave", StringComparison.OrdinalIgnoreCase) &&
                             !string.Equals(pn, "chrome", StringComparison.OrdinalIgnoreCase) &&
                             !string.Equals(pn, "msedge", StringComparison.OrdinalIgnoreCase) &&
                             !string.Equals(pn, "firefox", StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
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
        if (!IsWindowFullscreen(found)) SendTap(0x7A); // F11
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
                if (ep.GetMasterLevel(out lvl) == 0) volume = (int)Math.Round(Math.Max(0f, Math.Min(1f, lvl)) * 100f);
                bool m;
                if (ep.GetMuted(out m) == 0) muted = m;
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
            volume, muted ? "true" : "false", hasBattery ? "true" : "false", batteryPct, charging ? "true" : "false"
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
            try { using (var p = Process.GetProcessById(pid)) { if (!p.HasExited) p.Kill(); } }
            catch { }
        }
    }

    private static string HandleCloseAll(bool includeTray)
    {
        HashSet<int> protectedPids = GetAncestorPids();
        var windowHandlesToClose = new List<IntPtr>();
        var targetProcessNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int explorerWindowsClosed = 0;

        EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            string procName; int pid; string title;
            if (!IsTaskbarStyleWindow(hwnd, out procName, out pid, out title)) return true;
            if (protectedPids.Contains(pid)) return true;
            if (string.Equals(procName, "explorer", StringComparison.OrdinalIgnoreCase))
            {
                PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                explorerWindowsClosed++;
                return true;
            }
            if (IsProtected(procName)) return true;
            windowHandlesToClose.Add(hwnd);
            targetProcessNames.Add(procName);
            return true;
        }, IntPtr.Zero);

        if (includeTray)
        {
            foreach (string trayName in SnapshotKnownTray()) targetProcessNames.Add(trayName);
        }

        foreach (IntPtr hwnd in windowHandlesToClose) PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        if (windowHandlesToClose.Count > 0) Thread.Sleep(500);

        var killedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int killedPids = 0;
        Process[] all = Process.GetProcesses();
        foreach (Process p in all)
        {
            try
            {
                int pid = p.Id;
                string name = p.ProcessName;
                if (protectedPids.Contains(pid) || IsProtected(name) || !targetProcessNames.Contains(name)) continue;
                ForceKillTree(pid);
                killedPids++;
                killedNames.Add(name);
            }
            catch { }
            finally { p.Dispose(); }
        }

        if (explorerWindowsClosed > 0) killedNames.Add("File Explorer");
        var jsonNames = new List<string>();
        foreach (string n in killedNames) jsonNames.Add("\"" + EscapeJson(n) + "\"");

        return string.Format(
            CultureInfo.InvariantCulture,
            "{{\"ok\":true,\"closedCount\":{0},\"explorerWindowsClosed\":{1},\"killedProcesses\":{2},\"names\":[{3}]}}",
            killedNames.Count, explorerWindowsClosed, killedPids, string.Join(",", jsonNames.ToArray())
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
        try { using (Process p = Process.GetProcessById(pid)) { procName = p.ProcessName ?? string.Empty; } }
        catch { return "{\"ok\":false,\"error\":\"process_missing\"}"; }

        if (string.Equals(procName, "explorer", StringComparison.OrdinalIgnoreCase))
        {
            PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            return "{\"ok\":true,\"mode\":\"close\",\"processName\":\"explorer\"}";
        }

        HashSet<int> protectedPids = GetAncestorPids();
        if (protectedPids.Contains(pid) || IsProtected(procName))
        {
            PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            return "{\"ok\":true,\"mode\":\"close_protected\",\"processName\":\"" + EscapeJson(procName) + "\"}";
        }

        PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        Thread.Sleep(280);

        bool stillRunning = false;
        try { using (Process p = Process.GetProcessById(pid)) { stillRunning = !p.HasExited; } }
        catch { }
        if (stillRunning) ForceKillTree(pid);

        if (IsKnownTray(procName))
        {
            bool hasOtherVisible = false;
            EnumWindows(delegate(IntPtr other, IntPtr lParam)
            {
                string otherName; int otherPid; string otherTitle;
                if (!IsTaskbarStyleWindow(other, out otherName, out otherPid, out otherTitle)) return true;
                if (string.Equals(otherName, procName, StringComparison.OrdinalIgnoreCase)) { hasOtherVisible = true; return false; }
                return true;
            }, IntPtr.Zero);
            if (!hasOtherVisible)
            {
                Process[] siblings = Process.GetProcessesByName(procName);
                foreach (Process s in siblings)
                {
                    try { if (!protectedPids.Contains(s.Id)) ForceKillTree(s.Id); }
                    catch { }
                    finally { s.Dispose(); }
                }
            }
        }
        return "{\"ok\":true,\"mode\":\"ended\",\"processName\":\"" + EscapeJson(procName) + "\"}";
    }

    private static void GetVirtualDesktopState(out int count, out int current)
    {
        count = 1; current = 1;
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
                        if (new Guid(slice) == curGuid) { current = i + 1; break; }
                    }
                }
            }
        }
        catch { }
    }

    private static string HandleSwitchDesktop(int target)
    {
        int count; int current;
        GetVirtualDesktopState(out count, out current);
        if (target < 1 || target > count)
            return "{\"ok\":false,\"error\":\"desktop_out_of_range\",\"count\":" + count.ToString(CultureInfo.InvariantCulture) + ",\"current\":" + current.ToString(CultureInfo.InvariantCulture) + "}";
        int delta = target - current;
        if (delta != 0)
        {
            byte arrow = delta > 0 ? (byte)0x27 : (byte)0x25;
            int steps = Math.Abs(delta);
            keybd_event(0xA2, 0, 0, UIntPtr.Zero);
            keybd_event(0x5B, 0, KEYEVENTF_EXTENDEDKEY, UIntPtr.Zero);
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
                keybd_event(0x5B, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, UIntPtr.Zero);
                keybd_event(0xA2, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            }
            Thread.Sleep(180);
        }
        int newCount; int newCurrent;
        GetVirtualDesktopState(out newCount, out newCurrent);
        return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"count\":{0},\"current\":{1}}}", newCount, newCurrent);
    }

    private static string ExecuteCommand(string cmd, string arg)
    {
        Guid ctx = Guid.Empty;
        if (cmd == "setconfig") return HandleSetConfig(arg);
        if (cmd == "status") return HandleStatus();
        if (cmd == "sysinfo") return HandleSysInfo();
        if (cmd == "processes") return HandleListProcesses();
        if (cmd == "killpid")
        {
            int pid;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out pid)) return "{\"ok\":false,\"error\":\"bad_pid\"}";
            return HandleKillPid(pid);
        }
        if (cmd == "windows") return HandleListWindows();
        if (cmd == "audiosessions") return HandleListAudioSessions();
        if (cmd == "audiooutputs") return HandleListAudioOutputs();
        if (cmd == "setaudiooutput") return HandleSetAudioOutput(arg);
        if (cmd == "setsessionvol" || cmd == "setsessionmute")
        {
            string[] parts = arg.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int pid;
            if (parts.Length < 2 || !int.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out pid))
                return "{\"ok\":false,\"error\":\"bad_session_args\"}";
            return HandleSetSessionAudio(pid, cmd == "setsessionmute", parts[1]);
        }
        if (cmd == "getclip") return HandleGetClipboard();
        if (cmd == "setclip") return HandleSetClipboard(arg);
        if (cmd == "screenshot")
        {
            string[] parts = arg.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int w = 960; int q = 62;
            if (parts.Length >= 1) int.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out w);
            if (parts.Length >= 2) int.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out q);
            return HandleScreenshot(w, q);
        }
        if (cmd == "focus" && arg.Length > 0)
        {
            long hwndVal;
            if (!long.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal)) return "{\"ok\":false,\"error\":\"bad_hwnd\"}";
            return FocusHandle(new IntPtr(hwndVal)) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"focus_failed\"}";
        }
        if (cmd == "close" && arg.Length > 0)
        {
            long hwndVal;
            if (!long.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal)) return "{\"ok\":false,\"error\":\"bad_hwnd\"}";
            IntPtr hwnd = new IntPtr(hwndVal);
            if (!IsWindow(hwnd)) return "{\"ok\":false,\"error\":\"window_missing\"}";
            return PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"close_failed\"}";
        }
        if (cmd == "ensurefullscreen") return HandleEnsureFullscreenBrowser(arg);
        if (cmd == "closeall") return HandleCloseAll(!string.Equals(arg, "notray", StringComparison.OrdinalIgnoreCase));
        if (cmd == "endwindow" && arg.Length > 0)
        {
            long hwndVal;
            if (!long.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal)) return "{\"ok\":false,\"error\":\"bad_hwnd\"}";
            return HandleEndWindow(hwndVal);
        }
        if (cmd == "desktops")
        {
            int count; int current;
            GetVirtualDesktopState(out count, out current);
            return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"count\":{0},\"current\":{1}}}", count, current);
        }
        if (cmd == "switchdesktop" && arg.Length > 0)
        {
            int targetIdx;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out targetIdx)) return "{\"ok\":false,\"error\":\"bad_desktop\"}";
            return HandleSwitchDesktop(targetIdx);
        }
        if (cmd == "mousemove" && arg.Length > 0)
        {
            string[] coords = arg.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int dx; int dy;
            if (coords.Length < 2 || !int.TryParse(coords[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out dx) ||
                !int.TryParse(coords[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out dy)) return "{\"ok\":false,\"error\":\"bad_delta\"}";
            dx = Math.Max(-500, Math.Min(500, dx));
            dy = Math.Max(-500, Math.Min(500, dy));
            return SendMouseInput(MOUSEEVENTF_MOVE, dx, dy, 0) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"sendinput_failed\"}";
        }
        if (cmd == "mouseclick") return HandleMouseButton("click", arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"click_failed\"}";
        if (cmd == "mousedown") return HandleMouseButton("down", arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"down_failed\"}";
        if (cmd == "mouseup") return HandleMouseButton("up", arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"up_failed\"}";
        if (cmd == "mousescroll" && arg.Length > 0)
        {
            int delta;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out delta)) return "{\"ok\":false,\"error\":\"bad_scroll\"}";
            delta = Math.Max(-1200, Math.Min(1200, delta));
            return SendMouseInput(MOUSEEVENTF_WHEEL, 0, 0, unchecked((uint)delta)) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"scroll_failed\"}";
        }
        if (cmd == "mousehscroll" && arg.Length > 0)
        {
            int delta;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out delta)) return "{\"ok\":false,\"error\":\"bad_hscroll\"}";
            delta = Math.Max(-1200, Math.Min(1200, delta));
            return SendMouseInput(MOUSEEVENTF_HWHEEL, 0, 0, unchecked((uint)delta)) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"hscroll_failed\"}";
        }
        if (cmd == "mousezoom" && arg.Length > 0)
        {
            int delta;
            if (!int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out delta)) return "{\"ok\":false,\"error\":\"bad_zoom\"}";
            delta = Math.Max(-600, Math.Min(600, delta));
            return HandleMouseZoom(delta) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"zoom_failed\"}";
        }
        if (cmd == "showdesktop")
        {
            keybd_event(0x5B, 0, KEYEVENTF_EXTENDEDKEY, UIntPtr.Zero);
            try { Thread.Sleep(15); keybd_event(0x44, 0, 0, UIntPtr.Zero); Thread.Sleep(18); keybd_event(0x44, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); }
            finally { keybd_event(0x5B, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, UIntPtr.Zero); }
            return "{\"ok\":true}";
        }
        if (cmd == "typetext") return HandleTypeText(arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"type_failed\"}";
        if (cmd == "sendkey" && arg.Length > 0) return HandleSendKey(arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"unknown_sendkey\"}";
        if (cmd == "sendmacro" && arg.Length > 0) return HandleSendMacro(arg) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"bad_macro\"}";
        if (cmd == "setvol" && arg.Length > 0)
        {
            float pct;
            if (!float.TryParse(arg, NumberStyles.Float, CultureInfo.InvariantCulture, out pct)) return "{\"ok\":false,\"error\":\"bad_volume\"}";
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
            if (val == "toggle") { bool cur; ep.GetMuted(out cur); ep.SetMuted(!cur, ref ctx); }
            else ep.SetMuted(val == "true" || val == "1" || val == "on", ref ctx);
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
        if (cmd == "lock") return LockWorkStation() ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"lock_failed\"}";
        if (cmd == "sleep") return SetSuspendState(false, false, false) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"sleep_failed\"}";
        if (cmd == "hibernate") return SetSuspendState(true, false, false) ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"hibernate_failed\"}";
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
                            return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"supported\":true,\"level\":{0},\"method\":\"wmi\"}}", lvl);
                        }
                    }
                }
            }
            catch { }
            int ddcLvl;
            if (TryGetDdcBrightness(out ddcLvl))
                return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"supported\":true,\"level\":{0},\"method\":\"ddcci\"}}", ddcLvl);
            return "{\"ok\":true,\"supported\":false,\"level\":0}";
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
                        return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"supported\":true,\"level\":{0},\"method\":\"wmi\"}}", clamped);
                    }
                }
            }
            catch { }
            if (TrySetDdcBrightness(clamped))
                return string.Format(CultureInfo.InvariantCulture, "{{\"ok\":true,\"supported\":true,\"level\":{0},\"method\":\"ddcci\"}}", clamped);
            return "{\"ok\":false,\"supported\":false,\"error\":\"no_controllable_display\"}";
        }
        return "{\"ok\":false,\"error\":\"unknown_cmd\"}";
    }

    private static void InputWorkerLoop()
    {
        while (true)
        {
            string line = null;
            lock (InputQueueLock)
            {
                if (InputQueue.Count > 0) line = InputQueue.Dequeue();
                else if (_shutdownInput) return;
            }
            if (line == null) { InputReady.WaitOne(250); continue; }
            string reqId; string cmd; string arg;
            SplitRequest(line, out reqId, out cmd, out arg);
            try { WriteLineSynced(ExecuteCommand(cmd, arg), reqId); }
            catch (Exception ex) { WriteLineSynced("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}", reqId); }
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = new UTF8Encoding(false);

        if (args.Length > 0 && args[0] == "--daemon")
        {
            var inputThread = new Thread(InputWorkerLoop);
            inputThread.IsBackground = true;
            inputThread.Start();

            string line;
            while ((line = Console.ReadLine()) != null)
            {
                string trimmed = line.Trim();
                if (trimmed.Length == 0) continue;
                if (trimmed.Equals("exit", StringComparison.OrdinalIgnoreCase)) break;

                string reqId; string cmd; string arg;
                SplitRequest(trimmed, out reqId, out cmd, out arg);
                if (IsFastInputCommand(cmd))
                {
                    lock (InputQueueLock) { InputQueue.Enqueue(trimmed); }
                    InputReady.Set();
                    continue;
                }
                try { WriteLineSynced(ExecuteCommand(cmd, arg), reqId); }
                catch (Exception ex) { WriteLineSynced("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}", reqId); }
            }

            lock (InputQueueLock) { _shutdownInput = true; }
            InputReady.Set();
            inputThread.Join(500);
            return 0;
        }

        try
        {
            string reqId; string cmd; string arg;
            SplitRequest(string.Join(" ", args), out reqId, out cmd, out arg);
            WriteLineSynced(ExecuteCommand(cmd, arg), reqId);
            return 0;
        }
        catch (Exception ex)
        {
            WriteLineSynced("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}", string.Empty);
            return 1;
        }
    }
}
