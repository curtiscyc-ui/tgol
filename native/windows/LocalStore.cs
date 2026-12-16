using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Net;
using System.Threading.Tasks;
using System.Linq;
using System.Text.RegularExpressions;
class RestoreStateUnknownException : IOException {
 public RestoreStateUnknownException(Exception inner):base("Restore recovery was not confirmed",inner){}
}
class LocalStore : IDisposable {
 const string lib="winsqlite3.dll";
 [DllImport(lib, CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int sqlite3_open16(string path,out IntPtr db);
 [DllImport(lib, CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int sqlite3_prepare16_v2(IntPtr db,string sql,int n,out IntPtr st,IntPtr tail);
 [DllImport(lib, CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int sqlite3_bind_text16(IntPtr st,int i,string value,int n,IntPtr destroy);
 [DllImport(lib)] static extern int sqlite3_step(IntPtr st);
 [DllImport(lib)] static extern IntPtr sqlite3_column_text16(IntPtr st,int i);
 [DllImport(lib)] static extern int sqlite3_finalize(IntPtr st);
 [DllImport(lib)] static extern int sqlite3_close(IntPtr db);
 IntPtr db;
 public string dir;
 public JavaScriptSerializer js=new JavaScriptSerializer{MaxJsonLength=67108864,RecursionLimit=300};
 string Run(string sql,string value=null){
  IntPtr st;
  if(sqlite3_prepare16_v2(db,sql,-1,out st,IntPtr.Zero)!=0)throw new IOException("Cannot prepare workspace database");
  try{
   if(value!=null && sqlite3_bind_text16(st,1,value,-1,new IntPtr(-1))!=0)throw new IOException("Cannot store workspace");
   int rc=sqlite3_step(st);
   if(rc==100)return Marshal.PtrToStringUni(sqlite3_column_text16(st,0));
   if(rc!=101)throw new IOException("SQLite error "+rc);
   return null;
  }finally{sqlite3_finalize(st);}
 }
 public LocalStore(string root){
  dir=root;Directory.CreateDirectory(root);
  if(sqlite3_open16(Path.Combine(dir,"workspace.sqlite"),out db)!=0)throw new IOException("Could not open workspace database");
  Run("CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY, payload TEXT NOT NULL, saved TEXT DEFAULT CURRENT_TIMESTAMP)");
  try{ResolvePendingRestore();}catch{Dispose();throw;}
 }
 public string Read(){return Run("SELECT payload FROM workspace WHERE id=1");}

 const int PortableBackupLimit=48*1024*1024;
 public sealed class BackupTooLargeException : IOException {}
 internal static void RequirePortableBackupSize(string prepared){
  if(Encoding.UTF8.GetByteCount(prepared)>PortableBackupLimit)throw new BackupTooLargeException();
 }
 public string PrepareBackup(){
  string prepared=js.Serialize(new {format="tgol-workspace-backup",version=1,exportedAt=DateTime.UtcNow.ToString("o"),
   workspace=WorkspaceDoc(Read()),schoolRows=ReadSchoolRows()});
  RequirePortableBackupSize(prepared);
  return prepared;
 }
 public void ExportBackup(string path){ExportBackup(path,PrepareBackup());}
 public void ExportBackup(string path,string prepared){
  if(String.IsNullOrWhiteSpace(path) || !String.Equals(Path.GetExtension(path),".json",StringComparison.OrdinalIgnoreCase))
   throw new ArgumentException("Choose a .json destination");
  string target=Path.GetFullPath(path);
  string storeRoot=Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
  if(target.StartsWith(storeRoot,StringComparison.OrdinalIgnoreCase))
   throw new InvalidDataException("Choose a location outside the workspace data folder");
  AtomicWrite(target,prepared);
 }
 public object ReadSchoolRows(){
  string raw=ReadSchoolRaw();
  if(raw==null)return null;
  return ValidateSchool(js.DeserializeObject(raw));
 }
 string SchoolPath {get {return Path.Combine(dir,"school.json");}}
 string JournalPath {get {return Path.Combine(dir,"restore.pending");}}
 string ReadSchoolRaw(){
  try{return File.ReadAllText(SchoolPath);}
  catch(FileNotFoundException){return null;}
 }
 static object ValidateSchool(object input){
  if(input==null)return null;
  var rows=input as System.Collections.IList;
  if(rows==null || rows.Count>100000)throw new InvalidDataException("Invalid timetable");
  foreach(var row in rows){
   var cells=row as System.Collections.IList;
   if(cells==null || cells.Count<4 || cells.Count>7 ||
      !(cells[0] is string) || !Regex.IsMatch((string)cells[0],@"\A\d{4}-\d{2}-\d{2}\z") ||
      !ValidTime(cells[1]) ||
      (cells[2]!=null && !Object.Equals(cells[2],"") && !ValidTime(cells[2])) ||
      String.IsNullOrWhiteSpace(cells[3] as string))
    throw new InvalidDataException("Invalid timetable row");
   foreach(object cell in cells){
    if(cell==null)continue;
    if(cell is string && ((string)cell).Length<=512)continue;
    if(cell is int)continue;
    if(cell is long && (long)cell>=-9007199254740991L && (long)cell<=9007199254740991L)continue;
    throw new InvalidDataException("Invalid timetable field");
   }
  }
  return input;
 }
 static bool ValidTime(object x){
  return x is string && Regex.IsMatch((string)x,@"\A(?:[01]?\d|2[0-3]):[0-5]\d\z");
 }
 static void AtomicWrite(string path,string data){
  string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
  try{
   using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
    byte[] bytes=new UTF8Encoding(false).GetBytes(data);
    stream.Write(bytes,0,bytes.Length);
    stream.Flush(true);
   }
   if(File.Exists(path))File.Replace(tmp,path,null);
   else File.Move(tmp,path);
  }finally{
   try{File.Delete(tmp);}catch(IOException){}catch(UnauthorizedAccessException){}
  }
 }
 void InstallSchool(string raw){
  if(raw==null)File.Delete(SchoolPath);
  else AtomicWrite(SchoolPath,raw);
 }
 string RecoveryPath(string id){
  return Path.Combine(dir,"Backups","before-restore-"+id+".json");
 }
 Dictionary<string,object> WorkspaceDoc(string raw){
  if(String.IsNullOrWhiteSpace(raw))throw new InvalidDataException("Missing workspace");
  var doc=js.Deserialize<Dictionary<string,object>>(raw);
  if(doc==null || !doc.ContainsKey("data"))throw new InvalidDataException("Missing workspace data");
  if(doc.ContainsKey("workspaceVersion") && doc["workspaceVersion"]!=null && !Object.Equals(doc["workspaceVersion"],0) && !Object.Equals(doc["workspaceVersion"],1))
   throw new InvalidDataException("Unsupported workspace version");
  var data=doc["data"] as Dictionary<string,object>;
  if(data==null || !data.ContainsKey("tasks") || !(data["tasks"] is System.Collections.IList) ||
     !data.ContainsKey("projects") || !(data["projects"] is System.Collections.IList) ||
     !data.ContainsKey("ws") || !(data["ws"] is Dictionary<string,object>))
   throw new InvalidDataException("Invalid workspace");
  return doc;
 }
 void ResolvePendingRestore(){
  string id;
  try{id=File.ReadAllText(JournalPath);}
  catch(FileNotFoundException){return;}
  Guid token;
  if(!Guid.TryParseExact(id,"N",out token))throw new InvalidDataException("Cannot reconcile interrupted restore");
  var recovery=js.Deserialize<Dictionary<string,object>>(File.ReadAllText(RecoveryPath(id)));
  if(recovery==null || !recovery.ContainsKey("schoolRaw"))throw new InvalidDataException("Missing restore recovery copy");
  string current=Read();
  object marker=null;
  try{if(current!=null)WorkspaceDoc(current).TryGetValue("nativeRestoreId",out marker);}
  catch(ArgumentException){}catch(InvalidDataException){}catch(InvalidOperationException){}
  // The DB commit is the commit marker. A crash before it rolls the school file back.
  var previousSchool=recovery["schoolRaw"] as string;
  if(!Object.Equals(marker,id) && !Object.Equals(ReadSchoolRaw(),previousSchool))
   InstallSchool(previousSchool);
  File.Delete(JournalPath);
 }
 public void RestoreWorkspace(string raw,object schoolRows){
  var doc=WorkspaceDoc(raw);
  string school=schoolRows==null?null:js.Serialize(ValidateSchool(schoolRows));
  if(File.Exists(JournalPath))throw new RestoreStateUnknownException(new IOException("Unresolved restore"));
  string oldSchool=ReadSchoolRaw();
  string oldWorkspace=Read();
  string id=Guid.NewGuid().ToString("N");
  doc["nativeRestoreId"]=id;
  doc["savedAt"]=(long)(DateTime.UtcNow-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;
  string replacement=js.Serialize(doc);
  Directory.CreateDirectory(Path.Combine(dir,"Backups"));
  string recovery;
  try {
   recovery=js.Serialize(new { format="tgol-workspace-backup", version=1, exportedAt=DateTime.UtcNow.ToString("o"),
    workspace=WorkspaceDoc(oldWorkspace), schoolRows=oldSchool==null?null:ValidateSchool(js.DeserializeObject(oldSchool)),
    workspaceRaw=oldWorkspace, schoolRaw=oldSchool });
  } catch(ArgumentException) {
   recovery=js.Serialize(new { format="tgol-native-recovery", version=1, workspaceRaw=oldWorkspace, schoolRaw=oldSchool });
  } catch(InvalidDataException) {
   recovery=js.Serialize(new { format="tgol-native-recovery", version=1, workspaceRaw=oldWorkspace, schoolRaw=oldSchool });
  } catch(InvalidOperationException) {
   recovery=js.Serialize(new { format="tgol-native-recovery", version=1, workspaceRaw=oldWorkspace, schoolRaw=oldSchool });
  }
  AtomicWrite(RecoveryPath(id),recovery);
  AtomicWrite(JournalPath,id);
  bool inTransaction=false;
  try {
   Run("BEGIN IMMEDIATE");
   inTransaction=true;
   Run("INSERT OR REPLACE INTO workspace(id,payload) VALUES(1,?)",replacement);
   InstallSchool(school);
   Run("COMMIT");
   inTransaction=false;
  } catch {
   try{
    if(inTransaction)Run("ROLLBACK");
    ResolvePendingRestore();
   }catch(Exception e){throw new RestoreStateUnknownException(e);}
   throw;
  }
  // Both durable targets have committed. Leave a recoverable journal if cleanup is denied.
  try{File.Delete(JournalPath);}catch(IOException){}catch(UnauthorizedAccessException){}
 }

 public bool Write(string raw){
  var doc=js.Deserialize<Dictionary<string,object>>(raw);
  var data=(Dictionary<string,object>)doc["data"];
  if(!data.ContainsKey("tasks")||!data.ContainsKey("projects"))throw new InvalidDataException();
  Run("INSERT OR REPLACE INTO workspace(id,payload) VALUES(1,?)",raw);
  return TryBackup(raw);
 }
 public bool TryBackup(string raw){
  try { Backup(raw); return true; }
  catch(IOException) { return false; }
  catch(UnauthorizedAccessException) { return false; }
 }
 private void Backup(string raw){
  if(String.IsNullOrEmpty(raw))return;
  Directory.CreateDirectory(Path.Combine(dir,"Backups"));
  string dest=Path.Combine(dir,"Backups",DateTime.Now.ToString("yyyy-MM-dd")+".json");
  if(File.Exists(dest))return;
  File.WriteAllText(dest+".tmp",raw);File.Move(dest+".tmp",dest);
  string cal=Path.Combine(dir,"school.json");
  if(File.Exists(cal))File.Copy(cal,Path.Combine(dir,"Backups","school.json"),true);
 }
 public void Dispose(){if(db!=IntPtr.Zero){sqlite3_close(db);db=IntPtr.Zero;}}
}
