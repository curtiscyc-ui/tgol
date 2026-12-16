using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Runtime.InteropServices;
[assembly:System.Reflection.AssemblyProduct("the game of life")]
[assembly:System.Reflection.AssemblyTitle("the game of life")]
class Studio : Form {
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int cmd);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
 [STAThread] static void Main(){
  SetProcessDpiAwarenessContext(new IntPtr(-4));
  var self=System.Diagnostics.Process.GetCurrentProcess();
  foreach(var p in System.Linq.Enumerable.Concat(System.Diagnostics.Process.GetProcessesByName(self.ProcessName), System.Diagnostics.Process.GetProcessesByName("Gr8r Studio"))){
   if(p.Id!=self.Id && (p.MainWindowTitle=="the game of life" || p.MainWindowTitle=="Gr8r Studio")){
    if(IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle,9);
    SetForegroundWindow(p.MainWindowHandle); return;
   }
  }
  Application.EnableVisualStyles(); Application.Run(new Studio());
 }
 const int Edge = 6;
 Panel hoverTitle;
 Button maximizeButton;
 bool titleVisible;
 bool keyboardTitle;
 [DllImport("user32.dll")] static extern bool ReleaseCapture();
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int message, IntPtr w, IntPtr l);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

 void StartWindowGesture(int hit) {
  ReleaseCapture();
  SendMessage(Handle, 0x00A1, new IntPtr(hit), IntPtr.Zero);
 }

 [StructLayout(LayoutKind.Sequential)]
 struct MonitorInfo {
  public int size;
  public RectangleEdges monitor, work;
  public int flags;
 }
 [StructLayout(LayoutKind.Sequential)]
 struct RectangleEdges {
  public int left, top, right, bottom;
  public Rectangle Rect { get { return Rectangle.FromLTRB(left, top, right, bottom); } }
 }
 [StructLayout(LayoutKind.Sequential)]
 struct MinMaxInfo {
  public Point reserved, maxSize, maxPosition, minTrack, maxTrack;
 }
 [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, int flags);
 [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
 [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
 bool fitPending, fitting;

 bool CurrentMonitor(out MonitorInfo info) {
  info = new MonitorInfo { size = Marshal.SizeOf(typeof(MonitorInfo)) };
  return GetMonitorInfo(MonitorFromWindow(Handle, 2), ref info);
 }

 // Windows can move a maximized window without asking for new limits.
 // Wait for the move and any DPI change to finish before checking its edges.
 void QueueMonitorFit() {
  if (fitPending || fitting || !IsHandleCreated || Disposing || !IsZoomed(Handle)) return;
  fitPending = true;
  BeginInvoke((Action)delegate {
   fitPending = false;
   MonitorInfo info;
   if (!IsHandleCreated || IsIconic(Handle) || !IsZoomed(Handle) || !CurrentMonitor(out info)) return;
   Rectangle area = info.work.Rect;
   if (Bounds == area || area.Width <= 0 || area.Height <= 0) return;
   fitting = true;
   try { SetWindowPos(Handle, IntPtr.Zero, area.X, area.Y, area.Width, area.Height, 0x14); }
   finally { fitting = false; }
  });
 }

 bool restoring;
 protected override void SetBoundsCore(int x,int y,int width,int height,BoundsSpecified specified) {
  // Windows has already restored the outer rectangle. WinForms tries to
  // expand it again by the non-client border that WM_NCCALCSIZE removed.
  if (restoring && Bounds == RestoreBounds && x == Left && y == Top &&
      width > Width && width - Width == height - Height) return;
  base.SetBoundsCore(x,y,width,height,specified);
 }

 [DllImport("dwmapi.dll")]
 static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

 protected override void OnHandleCreated(EventArgs e) {
  base.OnHandleCreated(e);
  // Let the compositor smooth the outer corners and draw a single dark rim.
  // Windows squares the corners automatically when maximized.
  const int DWMWA_NCRENDERING_POLICY = 2, DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWA_BORDER_COLOR = 34;
  int round = 2, charcoal = 0x363636;
  int policy = DwmSetWindowAttribute(Handle, DWMWA_BORDER_COLOR, ref charcoal, sizeof(int)) == 0
   ? 2 : 1; // Keep the frameless fallback if custom borders are unavailable.
  DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
  DwmSetWindowAttribute(Handle, DWMWA_NCRENDERING_POLICY, ref policy, sizeof(int));
 }

 protected override CreateParams CreateParams {
  get {
   var cp = base.CreateParams;
   cp.Style &= ~0x00C00000; // remove WS_CAPTION, retain WS_THICKFRAME
   return cp;
  }
 }

 protected override void WndProc(ref Message m) {
  // Keep the native sizing frame for window managers, but draw our own title bar.
  // Suppress classic frame repainting on focus changes while retaining activation.
  if (m.Msg == 0x0086) { // WM_NCACTIVATE
   m.LParam = new IntPtr(-1);
   base.WndProc(ref m);
   return;
  }
  if (m.Msg == 0x0085) { // WM_NCPAINT: no non-client pixels to paint.
   m.Result = IntPtr.Zero;
   return;
  }
  if (m.Msg == 0x0083) { // WM_NCCALCSIZE: the whole window is client space.
   m.Result = IntPtr.Zero;
   return;
  }
  if (m.Msg == 0x0084) { // WM_NCHITTEST
   int hit = 1; // HTCLIENT
   if (!IsZoomed(Handle)) {
    int xy = unchecked((int)m.LParam.ToInt64());
    Point pt = PointToClient(new Point((short)xy, (short)(xy >> 16)));
    bool left = pt.X < Edge, right = pt.X >= ClientSize.Width - Edge;
    bool top = pt.Y < Edge, bottom = pt.Y >= ClientSize.Height - Edge;
    hit = top ? (left ? 13 : right ? 14 : 12) :
      bottom ? (left ? 16 : right ? 17 : 15) : left ? 10 : right ? 11 : 1;
   }
   m.Result = new IntPtr(hit);
   return;
  }
  if (m.Msg == 0x0047 && WindowState != FormWindowState.Normal &&
      !IsZoomed(Handle) && !IsIconic(Handle)) {
   restoring = true;
   try { base.WndProc(ref m); }
   finally { restoring = false; }
   return;
  }
  base.WndProc(ref m);
  switch (m.Msg) {
   case 0x0024: // WM_GETMINMAXINFO uses monitor-relative coordinates.
    MonitorInfo info;
    if (m.LParam != IntPtr.Zero && CurrentMonitor(out info)) {
     var limits = (MinMaxInfo)Marshal.PtrToStructure(m.LParam, typeof(MinMaxInfo));
     Rectangle area = info.work.Rect;
     limits.maxPosition = new Point(area.Left - info.monitor.left, area.Top - info.monitor.top);
     limits.maxSize = new Point(area.Width, area.Height);
     Marshal.StructureToPtr(limits, m.LParam, false);
     m.Result = IntPtr.Zero;
    }
    break;
   case 0x0047: // WM_WINDOWPOSCHANGED
   case 0x02E0: // WM_DPICHANGED
   case 0x007E: // WM_DISPLAYCHANGE
   case 0x001A: // WM_SETTINGCHANGE (taskbar)
    QueueMonitorFit();
    break;
  }
 }

 void ToggleMaximize() {
  ShowWindow(Handle, IsZoomed(Handle) ? 9 : 3);
 }

 void SetTitleVisible(bool visible) {
  if (titleVisible == visible) return;
  titleVisible = visible;
  hoverTitle.Visible = visible;
  if (visible) hoverTitle.BringToFront();
 }

 Button WindowButton(string text, string name, EventHandler action) {
  var b = new Button { Text = text, AccessibleName = name, Width = 45, Dock = DockStyle.Right,
    BackColor = Color.FromArgb(28, 32, 42), ForeColor = Color.White,
    FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI", 11), TabStop = true, UseVisualStyleBackColor = false };
  b.FlatAppearance.BorderSize = 0;
  b.FlatAppearance.MouseOverBackColor = name == "Close" ? Color.FromArgb(185, 42, 54) : Color.FromArgb(55, 63, 79);
  b.MouseDown += (s, e) => keyboardTitle = false;
  b.Click += action;
  return b;
 }

 void InstallHoverChrome() {
  hoverTitle = new Panel { Height = 36, Visible = false, BackColor = Color.FromArgb(28, 32, 42), AccessibleName = "Window controls" };
  var caption = new Label { Text = "the game of life", Dock = DockStyle.Fill, ForeColor = Color.White,
    TextAlign = ContentAlignment.MiddleLeft, Padding = new Padding(12, 0, 0, 0), Font = new Font("Segoe UI", 9) };
  MouseEventHandler drag = (s, e) => {
   if (e.Button != MouseButtons.Left) return;
   keyboardTitle = false;
   if (e.Clicks == 2) { ToggleMaximize(); return; }
   if (WindowState == FormWindowState.Normal) StartWindowGesture(2);
  };
  caption.MouseDown += drag;
  hoverTitle.MouseDown += drag;
  var minimize = WindowButton("—", "Minimize", (s, e) => WindowState = FormWindowState.Minimized);
  maximizeButton = WindowButton("□", "Maximize", (s, e) => ToggleMaximize());
  var close = WindowButton("×", "Close", (s, e) => Close());
  hoverTitle.Controls.Add(caption);
  hoverTitle.Controls.Add(minimize);
  hoverTitle.Controls.Add(maximizeButton);
  hoverTitle.Controls.Add(close);
  Controls.Add(hoverTitle);

  Action layout = () => {
   bool max = WindowState == FormWindowState.Maximized;
   int border = max ? 0 : Edge;
   Padding = new Padding(border, 0, border, border);
   hoverTitle.SetBounds(border, 0, Math.Max(0, ClientSize.Width - 2 * border), 36);
   maximizeButton.Text = max ? "❐" : "□";
   maximizeButton.AccessibleName = max ? "Restore" : "Maximize";
  };
  Resize += (s, e) => layout();
  layout();
  var timer = new Timer { Interval = 45 };
  timer.Tick += (s, e) => {
   var point = PointToClient(Cursor.Position);
   bool active = GetForegroundWindow() == Handle;
   bool within = point.X >= 0 && point.X < ClientSize.Width && point.Y >= 0;
   if (active && within && point.Y < (titleVisible ? hoverTitle.Height + 3 : 8)) SetTitleVisible(true);
   else if (!keyboardTitle || !hoverTitle.ContainsFocus || !active) SetTitleVisible(false);
  };
  FormClosed += (s, e) => timer.Dispose();
  timer.Start();
 }

 protected override bool ProcessCmdKey(ref Message msg, Keys keyData) {
  if (keyData == (Keys.Control | Keys.Shift | Keys.F10)) {
   keyboardTitle = true;
   SetTitleVisible(true);
   maximizeButton.Focus();
   return true;
  }
  if (keyData == Keys.Escape && hoverTitle != null && hoverTitle.ContainsFocus) {
   keyboardTitle = false;
   ActiveControl = Controls[0] == hoverTitle ? Controls[1] : Controls[0];
   SetTitleVisible(false);
   return true;
  }
  return base.ProcessCmdKey(ref msg, keyData);
 }
 Studio(){
  Text="the game of life"; Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  try {
   var iconFolder=Environment.GetEnvironmentVariable("GR8R_SANDBOX")=="1"
     ? Path.Combine(Application.StartupPath,"TestData")
     : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Gr8r Studio");
   var privateIcon=Path.Combine(iconFolder,"profile-app.ico");
   if(File.Exists(privateIcon)) Icon=new Icon(privateIcon, SystemInformation.IconSize);
  } catch(IOException) {} catch(UnauthorizedAccessException) {} catch(ArgumentException) {}
  FormBorderStyle=FormBorderStyle.Sizable;
  SizeGripStyle=SizeGripStyle.Hide;
  BackColor=Color.FromArgb(5,5,5);
  MinimumSize=new Size(520,360);
  StartPosition=FormStartPosition.Manual;
  var area=Screen.FromPoint(Cursor.Position).WorkingArea;
  Bounds=new Rectangle(area.Left+area.Width/20,area.Top+area.Height/20,area.Width*9/10,area.Height*9/10);
  var web=new WebView2{Dock=DockStyle.Fill}; Controls.Add(web);
  InstallHoverChrome();
  bool sharedPending=false;
  FormClosing+=(s,e)=>{
   if(e.CloseReason==CloseReason.UserClosing && sharedPending &&
      MessageBox.Show(this,"Some shared project edits are not confirmed on the server. Close and lose the unsaved draft?","Unsaved shared edits",
       MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) e.Cancel=true;
  };
  Shown+=async delegate {
   try {
    var data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Gr8r Studio");
    if(Environment.GetEnvironmentVariable("GR8R_SANDBOX")=="1")data=Path.Combine(Application.StartupPath,"TestData");
    var store=new LocalStore(data);
    FormClosed+=(s,e)=>store.Dispose();
    var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"Profile"));
    await web.EnsureCoreWebView2Async(env);
    var core=web.CoreWebView2;
    core.SetVirtualHostNameToFolderMapping("gr8r.invalid",Path.Combine(Application.StartupPath,"dist"),CoreWebView2HostResourceAccessKind.DenyCors);
    core.NavigationStarting+=(s,e)=>{if(!e.Uri.StartsWith("https://gr8r.invalid/")) e.Cancel=true;};
    var existing=store.Read();
    if(existing!=null)store.TryBackup(existing);
    var localProfilePhoto="";
    try {
     var photoPath=Path.Combine(data,"profile-photo.jpg");
     var photoFile=new FileInfo(photoPath);
     if(photoFile.Exists && photoFile.Length<=262144)
      localProfilePhoto="data:image/jpeg;base64,"+Convert.ToBase64String(File.ReadAllBytes(photoPath));
    } catch(IOException) {} catch(UnauthorizedAccessException) {}
    await core.AddScriptToExecuteOnDocumentCreatedAsync("if(location.origin==='https://gr8r.invalid'){window.__desktop=true;window.__initial="+store.js.Serialize(existing)+";window.__localProfilePhoto="+store.js.Serialize(localProfilePhoto)+";}");

     bool restoreLocked=false;
     core.WebMessageReceived+=(s,e)=>{
      if(!e.Source.StartsWith("https://gr8r.invalid/"))return;
      string raw;
      try {raw=e.TryGetWebMessageAsString();}
      catch(ArgumentException){return;}
      if(raw=="shared:pending" || raw=="shared:clean"){sharedPending=raw=="shared:pending";return;}
      if(raw=="backup:export"){
       try{
        if(restoreLocked)throw new InvalidOperationException();
        string prepared=store.PrepareBackup();
        using(var dialog=new SaveFileDialog()){
         dialog.Title="Export TGOL workspace";
         dialog.Filter="TGOL backup (*.json)|*.json";
         dialog.DefaultExt="json";
         dialog.AddExtension=true;
         dialog.OverwritePrompt=true;
         dialog.CheckPathExists=true;
         dialog.FileName="TGOL-backup-"+DateTime.Now.ToString("yyyy-MM-dd")+".json";
         if(dialog.ShowDialog(this)!=DialogResult.OK){
          core.PostWebMessageAsJson("{\"type\":\"backup-export-cancelled\"}");
          return;
         }
         string destination=Path.GetFullPath(dialog.FileName);
         string install=Path.GetFullPath(Application.StartupPath).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
         if(destination.StartsWith(install,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
         store.ExportBackup(destination,prepared);
         core.PostWebMessageAsJson("{\"type\":\"backup-exported\"}");
        }
       }catch(LocalStore.BackupTooLargeException){
        core.PostWebMessageAsJson(store.js.Serialize(new{type="backup-error",operation="export",message="This workspace backup exceeds the 48 MiB restore limit. No file was exported."}));
       }catch(Exception){
        core.PostWebMessageAsJson(store.js.Serialize(new{type="backup-error",operation="export",message="Could not export a complete saved workspace."}));
       }
       return;
      }
      if(raw.StartsWith("backup:restore:",StringComparison.Ordinal)){
       try{
        if(restoreLocked)throw new InvalidOperationException();
        const string prefix="backup:restore:";
        if(raw.Length-prefix.Length>100663296)throw new InvalidDataException("Restore message too large");
        // The workspace JSON is escaped inside the bridge payload; stored JSON itself keeps the usual cap.
        var bridgeSerializer=new System.Web.Script.Serialization.JavaScriptSerializer{MaxJsonLength=100663296,RecursionLimit=300};
        var payload=bridgeSerializer.Deserialize<System.Collections.Generic.Dictionary<string,object>>(raw.Substring(prefix.Length));
        store.RestoreWorkspace((string)payload["workspaceRaw"],payload["schoolRows"]);
        restoreLocked=true;
        core.PostWebMessageAsJson("{\"type\":\"backup-restored\"}");
       }catch(Exception ex){
        bool uncertain=restoreLocked || ex is RestoreStateUnknownException;
        if(uncertain)restoreLocked=true;
        string message=uncertain ? "Restore could not be confirmed. Close and reopen TGOL before editing."
          : ex is InvalidDataException || ex is ArgumentException ? "This backup was rejected. Your workspace was not replaced."
          : "Could not finish the restore. Your workspace was not replaced.";
        core.PostWebMessageAsJson(store.js.Serialize(new{type="backup-error",operation="restore",message=message,uncertain=uncertain}));
       }
       return;
      }
      if(!raw.StartsWith("save:",StringComparison.Ordinal))return;
      try{
       if(restoreLocked)throw new InvalidOperationException();
       var backedUp=store.Write(raw.Substring(5));
       core.PostWebMessageAsJson(backedUp ? "{\"type\":\"stored\"}" : "{\"type\":\"stored\",\"backupFailed\":true}");
      }catch(Exception){core.PostWebMessageAsJson("{\"type\":\"failed\"}");}
     };

    var timetable=Path.Combine(data,"school.json");
    DateTime last=DateTime.MinValue;
    bool timetableDelivered=false;
    core.NavigationStarting+=(s,e)=>{last=DateTime.MinValue;};
    core.WebMessageReceived+=(s,e)=>{
     if(!e.Source.StartsWith("https://gr8r.invalid/") || e.WebMessageAsJson!="\"school\"")return;
     try{
      File.GetAttributes(timetable);
      var changed=File.GetLastWriteTimeUtc(timetable);
      if(last==changed)return;
      core.PostWebMessageAsJson("{\"type\":\"school\",\"rows\":"+File.ReadAllText(timetable)+"}");
      last=changed;
      timetableDelivered=true;
     }catch(FileNotFoundException){
      if(!timetableDelivered)return;
      core.PostWebMessageAsJson("{\"type\":\"school\",\"rows\":[]}");
      last=DateTime.MinValue;
      timetableDelivered=false;
     }catch(IOException){}catch(ArgumentException){}catch(UnauthorizedAccessException){}
    };
    core.NavigationCompleted+=(s,e)=>{
     if(!e.IsSuccess){MessageBox.Show(e.WebErrorStatus.ToString(),Text);return;}
    };
    core.Navigate("https://gr8r.invalid/index.html");
   }catch(Exception ex){MessageBox.Show(ex.Message,Text);Close();}
  };
 }
}
