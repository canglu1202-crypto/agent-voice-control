using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

sealed class Desktop
{
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int l,t,r,b; }
    [StructLayout(LayoutKind.Sequential)] struct GuiInfo {
        public int size,flags;
        public IntPtr active,focus,capture,owner,move,caret;
        public Rect location;
    }
    // INPUT on Windows x64 has an eight-byte aligned union (32 bytes).
    [StructLayout(LayoutKind.Explicit, Size=40)] struct Input {
        [FieldOffset(0)] public uint kind;
        [FieldOffset(8)] public ushort key;
        [FieldOffset(10)] public ushort scan;
        [FieldOffset(12)] public uint flags;
        [FieldOffset(16)] public int wheel;
        [FieldOffset(20)] public uint mouseFlags;
    }
    [DllImport("user32.dll")] internal static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GuiInfo info);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder s,int size);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd,int index);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,int kind);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] static extern uint SendInput(uint n,Input[] inputs,int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);

    readonly IntPtr hwnd;
    readonly int pid;
    readonly string windowClass;
    internal readonly string App;
    Rect captured;
    IntPtr focus;
    bool hasImage;

    static string ClassName(IntPtr h) {
        var s=new StringBuilder(256); GetClassName(h,s,256); return s.ToString();
    }
    internal static string Foreground() {return GetForegroundWindow().ToInt64().ToString();}
    internal string Id {get{return hwnd.ToInt64().ToString();}}
    internal Desktop() {
        hwnd=GetForegroundWindow();
        GetWindowThreadProcessId(hwnd,out pid);
        windowClass=ClassName(hwnd);
        try { using(var p=Process.GetProcessById(pid)) App=p.ProcessName.ToLowerInvariant(); }
        catch { App="unknown"; }
    }
    internal bool Current() {
        int now;
        GetWindowThreadProcessId(hwnd,out now);
        return hwnd!=IntPtr.Zero && hwnd==GetForegroundWindow() && now==pid;
    }
    internal void Check() {
#if FIXTURE
        if (!Current()) throw new Exception("前台改变: "+App+" -> "+new Desktop().App);
        if (Fixture.Window==null || hwnd!=Fixture.Target) throw new Exception("仅允许测试窗口。");
#else
        if (!Current()) throw new Exception("前台窗口已切换，已停止。");
#endif
    }
    Rect Inspect(bool action) {
        Check();
        if (Array.IndexOf(new[]{"unknown","cmd","windowsterminal","powershell","pwsh","conhost","wezterm-gui","mintty",
            "regedit","taskmgr","credentialuibroker","consent","logonui","keepass","keepassxc","1password","bitwarden",
            "startmenuexperiencehost","searchhost","code","cursor","devenv","powershell_ise","wsl","mstsc","mmc"},App)>=0 ||
            windowClass=="#32770" || windowClass=="Progman" || windowClass=="WorkerW" ||
            windowClass=="Shell_TrayWnd" || windowClass=="ConsoleWindowClass" ||
            (App=="explorer" && windowClass!="CabinetWClass"))
            throw new Exception("此窗口受保护，已停止。");
        Rect r;
        if (!GetWindowRect(hwnd,out r) || r.r-r.l<60 || r.b-r.t<50 || (long)(r.r-r.l)*(r.b-r.t)>32000000)
            throw new Exception("无法读取窗口尺寸。");
        var info = new GuiInfo {size=Marshal.SizeOf(typeof(GuiInfo))};
        if (!GetGUIThreadInfo(0,ref info) || info.active!=hwnd) throw new Exception("焦点不可用，已停止。");
        if (ClassName(info.focus).ToLowerInvariant().Contains("edit") && (GetWindowLong(info.focus,-16)&0x20)!=0)
            throw new Exception("密码框不允许语音操作。");
        if (action && (!hasImage || !r.Equals(captured) || focus!=info.focus))
            throw new Exception("窗口位置或焦点已改变，已停止。");
        focus=info.focus;
        return r;
    }
    internal string Capture() {
        captured=Inspect(false);
        int w=captured.r-captured.l, h=captured.b-captured.t;
        using(var source=new Bitmap(w,h,PixelFormat.Format24bppRgb)) {
            using(var g=Graphics.FromImage(source)) {
                IntPtr dc=g.GetHdc();
                try {
                    if(!PrintWindow(hwnd,dc,2)) throw new Exception("此窗口不支持独立截图。");
                } finally { g.ReleaseHdc(dc); }
            }
            Check();
            double scale=Math.Min(1,1440.0/Math.Max(w,h));
            using(var small=new Bitmap(source,Math.Max(1,(int)(w*scale)),Math.Max(1,(int)(h*scale))))
            using(var ms=new MemoryStream()) {
                bool visible=false;
                for(int i=1;i<20&&!visible;i++) for(int j=1;j<20;j++)
                    if(small.GetPixel(i*small.Width/20,j*small.Height/20).GetBrightness()>0.04f) {visible=true;break;}
                if(!visible) throw new Exception("此窗口没有可用画面。");
                small.Save(ms,ImageFormat.Jpeg);
                hasImage=true;
                return Convert.ToBase64String(ms.ToArray());
            }
        }
    }
    void Send(params Input[] inputs) {
        Check();
        foreach(int k in new[]{16,17,18,91,92})
            if(GetAsyncKeyState(k)<0) throw new Exception("请先松开修饰键，已停止。");
        if(SendInput((uint)inputs.Length,inputs,40)!=inputs.Length)
            throw new Exception("Windows 拒绝了输入，请检查应用权限。");
    }
    static Input Key(int vk, bool up) {
        uint extended=vk>=33 && vk<=40 ? 1u : 0u;
        return new Input {kind=1,key=(ushort)vk,flags=extended|(up?2u:0u)};
    }
    static readonly Dictionary<string,int> Keys = new Dictionary<string,int> {
        {"tab",9},{"shift+tab",9},{"enter",13},{"esc",27},{"left",37},{"right",39},{"up",38},{"down",40},
        {"home",36},{"end",35},{"pageup",33},{"pagedown",34},{"ctrl+a",65},{"ctrl+c",67},{"ctrl+f",70},
        {"ctrl+l",76},{"ctrl+t",84},{"ctrl+home",36},{"ctrl+end",35}
    };
    internal void Act(Dictionary<string,object> a) {
        var r=Inspect(true);
        string op=(string)a["action"];
        if(op=="type") {
            string s=(string)a["text"];
            if (s.Length==0 || s.Length>500 || App=="explorer") throw new Exception("该输入不受支持。");
            var list=new List<Input>();
            foreach(char c in s) {
                if(Char.IsControl(c)) throw new Exception("不能输入控制字符。");
                list.Add(new Input {kind=1,scan=c,flags=4});
                list.Add(new Input {kind=1,scan=c,flags=6});
            }
            Send(list.ToArray());
        } else if(op=="key") {
            string k=(string)a["key"];
            int vk=Keys[k], mod=k.StartsWith("ctrl+")?17:k.StartsWith("shift+")?16:0;
            if(mod==0) Send(Key(vk,false),Key(vk,true));
            else Send(Key(mod,false),Key(vk,false),Key(vk,true),Key(mod,true));
        } else if(op=="scroll" || op=="click" || op=="double") {
            int x=op=="scroll"?500:(int)a["x"], y=op=="scroll"?500:(int)a["y"];
            if(x<0 || y<0 || x>1000 || y>1000) throw new Exception("坐标超出窗口。");
            Point p=new Point(r.l+(r.r-r.l-1)*x/1000,r.t+(r.b-r.t-1)*y/1000);
            if(GetAncestor(WindowFromPoint(p),2)!=hwnd || !SetCursorPos(p.X,p.Y) || GetAncestor(WindowFromPoint(Cursor.Position),2)!=hwnd)
                throw new Exception("目标被遮挡或不在前台，已停止。");
            if(op=="scroll") Send(new Input {mouseFlags=0x800,wheel=(string)a["direction"]=="up"?360:-360});
            else {
                var down=new Input {mouseFlags=2}; var up=new Input {mouseFlags=4};
                if(op=="double") Send(down,up,down,up); else Send(down,up);
            }
        } else throw new Exception("未知动作。");
        hasImage=false;
    }

    static readonly Dictionary<string,string[]> Apps = new Dictionary<string,string[]> {
        {"notepad",new[]{"notepad"}},{"calc",new[]{"calc","calculatorapp","calculator"}},
        {"explorer",new[]{"explorer"}},{"edge",new[]{"msedge"}},{"chrome",new[]{"chrome"}},
        {"word",new[]{"winword"}},{"excel",new[]{"excel"}},{"powerpoint",new[]{"powerpnt"}},{"paint",new[]{"mspaint"}}
    };
    internal bool Matches(string app) {
        return Apps.ContainsKey(app) && Array.IndexOf(Apps[app], App)>=0 && (app!="explorer"||windowClass=="CabinetWClass");
    }
    internal void Launch(string app) {
#if FIXTURE
        throw new Exception("测试模式禁止启动程序。");
#else
        Check();
        string name=Apps[app][0]+".exe";
        string path;
        if(app=="explorer") path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),name);
        else if(app=="notepad" || app=="calc" || app=="paint") path=Path.Combine(Environment.SystemDirectory,name);
        else {
            path=Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\"+name,"",null) as string;
            if(path!=null) path=path.Trim('"');
        }
        if(String.IsNullOrEmpty(path) || !Path.IsPathRooted(path) || !File.Exists(path)) throw new Exception("找不到 "+app+"，请先手动打开。");
        using(var proc=Process.Start(new ProcessStartInfo(path){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(path)})) {}
#endif
    }
}
