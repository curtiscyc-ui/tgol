using System;
using System.Runtime.InteropServices;
using System.Text;
class ReadSqlite {
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
 static extern int sqlite3_open_v2(byte[] filename, out IntPtr db, int flags, IntPtr vfs);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
 static extern int sqlite3_prepare16_v2(IntPtr db, [MarshalAs(UnmanagedType.LPWStr)] string sql, int size, out IntPtr statement, IntPtr tail);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
 static extern int sqlite3_step(IntPtr statement);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
 static extern IntPtr sqlite3_column_text16(IntPtr statement, int index);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
 static extern int sqlite3_finalize(IntPtr statement);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
 static extern int sqlite3_close(IntPtr db);
 static void Main(string[] args) {
  IntPtr db=IntPtr.Zero, statement=IntPtr.Zero;
  try {
   const int ReadOnly=1, Row=100;
   if(sqlite3_open_v2(Encoding.UTF8.GetBytes(args[0]+"\0"),out db,ReadOnly,IntPtr.Zero)!=0)return;
   if(sqlite3_prepare16_v2(db,"SELECT payload FROM workspace WHERE id=1",-1,out statement,IntPtr.Zero)!=0)return;
   if(sqlite3_step(statement)==Row)Console.WriteLine(Marshal.PtrToStringUni(sqlite3_column_text16(statement,0)));
  } finally {
   if(statement!=IntPtr.Zero)sqlite3_finalize(statement);
   if(db!=IntPtr.Zero)sqlite3_close(db);
  }
 }
}
