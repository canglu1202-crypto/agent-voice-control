using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

sealed class Host : Form
{
    [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr hwnd,int id,uint mod,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd,int id);
    const int MainKey=1, StopKey=2, YesKey=3;
    const uint NoRepeat=0x4000;
    readonly JavaScriptSerializer json=new JavaScriptSerializer { MaxJsonLength=8000000 };
    readonly StreamWriter output=new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){ AutoFlush=true };
    readonly Timer tick=new Timer {Interval=30};
    readonly Label headline=new Label(), hint=new Label();
    long clock, hideTime, deadline, confirmDeadline;
    int job, pending;
    bool online, listening, hasStop;
    int session, meter;
    long lastMeter;
    string live = "正在听…";
    Microphone mic;
    Desktop window;
    protected override bool ShowWithoutActivation {get{return true;}}
    protected override CreateParams CreateParams {
        get {
            var cp=base.CreateParams;
            cp.ExStyle|=0x08000000|0x80|0x20; // no activate, toolwindow, transparent
            return cp;
        }
    }
    Host() {
        FormBorderStyle=FormBorderStyle.None;
        ShowInTaskbar=false;
        TopMost=true;
        StartPosition=FormStartPosition.Manual;
        BackColor=Color.FromArgb(22,28,40);
        using (var g=Graphics.FromHwnd(IntPtr.Zero)) {
            float scale=Math.Max(1,g.DpiX/96);
            Width=(int)(480*scale); Height=(int)(88*scale);
            headline.SetBounds((int)(18*scale),(int)(12*scale),(int)(444*scale),(int)(30*scale));
            hint.SetBounds((int)(18*scale),(int)(48*scale),(int)(444*scale),(int)(25*scale));
        }
        headline.ForeColor=Color.White;
        headline.Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold);
        hint.ForeColor=Color.FromArgb(116,226,204);
        hint.Font=new Font("Microsoft YaHei UI",9);
        foreach(Label label in new[]{headline,hint}) {label.AutoEllipsis=true; label.UseMnemonic=false; Controls.Add(label);}
        tick.Tick+=(s,e)=>Tick();
    }
    void Send(object data) {
        try { output.WriteLine(json.Serialize(data)); }
        catch(IOException) { Application.ExitThread(); }
    }
    void Display(string text, string detail, int ms=0) {
        headline.Text=text;
        hint.Text=detail;
        hideTime=ms==0?0:clock+ms;
        if(listening && pending==0) hint.Text="●  Listening     ·     随时说「停下」     ·     Esc 暂停";
        if(!Visible || Opacity==0) {
            var area=Screen.FromPoint(Cursor.Position).WorkingArea;
            Location=new Point(area.Left+(area.Width-Width)/2,area.Bottom-Height-36);
            if (!Visible) Show();
            Opacity=0.98;
        }
    }

    void SetStop(bool want) {
        if(want==hasStop) return;
        if(want && !RegisterHotKey(Handle,StopKey,NoRepeat,27)) throw new Exception("Esc 被占用，无法保证急停。");
        if(!want) UnregisterHotKey(Handle,StopKey);
        hasStop=want;
    }
    void Release() {
        UnregisterHotKey(Handle,YesKey);
        job=pending=0;
        window=null;
        SetStop(listening);
    }
    void Finish(string text, bool cancelled) {
        int old=job;
        Release();
        if(cancelled && old!=0) Send(new {kind="cancel",job=old,text});
        Display(text,"Ctrl + Alt + 空格  ·  连续语音",1800);
#if FIXTURE
        if(Fixture.Field!=null) Send(new {kind="fixture",value=Fixture.Field.Text,cancelled});
#endif
    }
    void Pause(string message) {
        listening=false; session++;
        if(mic!=null) {mic.Dispose();mic=null;}
        Release();
        Send(new {kind="paused",session,text=message});
        Display(message,"Ctrl + Alt + 空格  ·  恢复监听",2800);
    }
    void BeginListening() {
        if(listening) return;
        if(job!=0) {Pause("已停止");return;}
        SetStop(true);
#if !FIXTURE
        mic=new Microphone();
#endif
        listening=true; session++;
        live="正在听…";
        Display(live,"");
        Send(new {kind="listening",session});
    }
    void Audio(byte[] block,int bytes) {
        if(!listening) return;
        for(int i=0;i+1<bytes;i+=2) meter=Math.Max(meter,Math.Abs((int)BitConverter.ToInt16(block,i)));
        Send(new {kind="pcm",session,target=Desktop.Foreground(),pcm=Convert.ToBase64String(block,0,bytes)});
    }
    void Tick() {
        clock=DateTime.UtcNow.Ticks/10000;
        try {
            if(hideTime!=0 && clock>=hideTime) {
                if(listening) Display("正在听…",""); else {Opacity=0;hideTime=0;}
            }
            if(mic!=null) mic.Pump(Audio);
            if(listening && pending==0 && clock-lastMeter>120) {
                hint.Text="● 正在听  "+new string('▮',Math.Min(7,(int)Math.Sqrt(meter/65.0))).PadRight(7)
                    +"   ·   说「停下」打断   ·   Esc 暂停";
                meter=0; lastMeter=clock;
            }
            if(job!=0 && (clock>=deadline || (pending!=0 && clock>=confirmDeadline)))
                Finish("操作超时，已取消",true);
        } catch(Exception ex) { Pause(ex.Message); }
    }
    protected override void WndProc(ref Message m) {
        if(m.Msg==0x0312 && online) {
            try {
                int key=(int)m.WParam;
                if(key==MainKey && !listening && job==0) BeginListening();
                else if(key==StopKey || key==MainKey) Pause("已暂停，待执行指令已清空");
                else if(key==YesKey && pending!=0) {
                    UnregisterHotKey(Handle,YesKey);
                    int id=pending;pending=0;
                    Display("已确认，正在操作…","Esc 停止");
                    Confirm(id,job);
                }
            } catch(Exception ex) { Pause(ex.Message); }
            return;
        }
        base.WndProc(ref m);
    }
    async void Confirm(int id,int token) {
        await Task.Delay(280);
        if(job==token) Send(new {kind="result",job,id});
    }
    async void Receive(string line) {
        int token=job;
        try {
            var req=json.Deserialize<Dictionary<string,object>>(line);
            string op=(string)req["action"];
            if(op=="quit") { Application.ExitThread(); return; }
#if FIXTURE
            if(op=="test" && Fixture.Window==null) {
                Fixture.Open();
                Fixture.Field.Click+=(s,e)=>Send(new {kind="startTest"});
                Fixture.Window.FormClosed+=(s,e)=>Application.ExitThread();
                return;
            }
            if(op=="testConfirm" && job!=0 && pending!=0 && job==(int)req["job"]) {
                window.Check();
                UnregisterHotKey(Handle,YesKey);
                int answer=pending; pending=0;
                Confirm(answer,job);
                return;
            }
            if(op=="feed" && listening) {
                byte[] data=Convert.FromBase64String((string)req["pcm"]);
                Audio(data,data.Length);return;
            }
#endif
            if(op=="boot") {
                online=true;
                if((bool)req["listen"]) {
                    try {BeginListening();} catch(Exception e){Pause(e.Message);}
                } else Display("语音已就绪  ·  Ctrl + Alt + 空格开始","再次按键或 Esc 暂停",3200);
                return;
            }
            if(op=="pause") {Pause("已暂停监听");return;}
            if(op=="resume") {try {BeginListening();} catch(Exception e){Pause(e.Message);}return;}
            if(op=="preview" && listening && (int)req["session"]==session) {
                if(pending==0) Display((string)req["text"],"",1500);
                return;
            }
            if(op=="begin") {
                if(job!=0 || (int)req["session"]!=session || (!listening && !(bool)req["external"])) {
                    Send(new {kind="cancel",job=(int)req["job"],text="本次任务已失效"});return;
                }
                job=token=(int)req["job"]; deadline=clock+90000;
                SetStop(true);
                window=new Desktop();
                window.Check();
                string target=(string)req["target"];
                if(!String.IsNullOrEmpty(target) && target!=window.Id) {Finish("说话后窗口已切换，未执行。",true);return;}
                Send(new {kind="result",job,id=(int)req["id"],app=window.App,target=window.Id});
                return;
            }
            if(job==0 || (int)req["job"]!=job) return;
            if(op=="finish" || op=="abort") { Finish((string)req["text"],op=="abort"); return; }
            if(op=="status") {if(pending==0) Display((string)req["text"],"Esc 停止");return;}
            int id=(int)req["id"];
            window.Check();
            if(op=="confirm") {
                if(!RegisterHotKey(Handle,YesKey,NoRepeat|3,89)) throw new Exception("确认快捷键被占用。");
                pending=id;confirmDeadline=clock+16000;
                Display((string)req["label"],"Ctrl + Alt + Y 确认    ·    Esc 取消    ·    16 秒后失效");
                return;
            }
            if(op=="open") {
                string app=(string)req["app"];
                window.Launch(app);
                bool found=false;
                for(int n=0;n<40;n++) {
                    await Task.Delay(125);
                    if(job!=token) return;
                    var next=new Desktop();
                    if(next.Matches(app)) {window=next;found=true;break;}
                    if(!window.Current() && next.App!="applicationframehost" && next.App!="unknown")
                        throw new Exception("切换到了其他窗口，已停止。");
                }
                if(!found) throw new Exception("未能确认已打开 "+app+"，请检查前台。");
                if(req.ContainsKey("only") && (bool)req["only"]) {
                    Send(new {kind="result",job,id,app=window.App,target=window.Id});return;
                }
                await Task.Delay(350);
            } else if(op!="look") {
                Opacity=0;
                window.Act(req);
                await Task.Delay(280);
            }
            if(job!=token) return;
            // PrintWindow can wait on the target process. Keep the hotkey loop responsive.
            Desktop source=window;
            string image=await Task.Run(()=>source.Capture());
            if(job!=token) return;
            source.Check();
            Display("正在核对窗口…","Pi Voice    ·    Esc 停止");
            Send(new {kind="result",job,id,app=window.App,target=window.Id,image});
        } catch(Exception ex) { if(token==job || token==0) Finish(ex.Message,true); }
    }
    void Listen() {
        try {
            using(var input=new StreamReader(Console.OpenStandardInput(),Encoding.UTF8)) {
                string line;
                while((line=input.ReadLine())!=null) BeginInvoke(new Action<string>(Receive),line);
            }
        } catch(IOException) {} catch(InvalidOperationException) {}
        try { BeginInvoke(new Action(Application.ExitThread)); } catch(InvalidOperationException) {}
    }
    void Run() {
#if FIXTURE
        const uint toggle=122;
#else
        const uint toggle=32;
#endif
        if(!RegisterHotKey(Handle,MainKey,NoRepeat|3,toggle)) {
            Send(new {kind="error",text="Ctrl + Alt + 空格 已被占用，请关闭其他语音会话或冲突应用。"});
            return;
        }
        try {
            online=false;
            Tick(); tick.Start();
            Send(new {kind="ready",devices=Microphone.waveInGetNumDevs(),formatOK=Microphone.CanRecord()});
            Task.Run((Action)Listen);
            Application.Run();
        } finally {
            online=false; tick.Stop(); listening=false; if(mic!=null) mic.Dispose(); Release(); UnregisterHotKey(Handle,MainKey);
        }
    }
    [STAThread] static void Main() {
        Desktop.SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using(var host=new Host()) host.Run();
    }
}
