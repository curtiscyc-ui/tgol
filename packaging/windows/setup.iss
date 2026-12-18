#define AppExe "the game of life.exe"
#ifndef RuntimeKey
  #define RuntimeKey "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
#endif

[Setup]
AppId=TGOL.Desktop
AppName=TGOL
AppVersion=0.1.0-beta.5
AppPublisher=TGOL
AppPublisherURL=https://github.com/curtiscyc-ui/tgol
VersionInfoVersion=0.1.0.5
VersionInfoDescription=TGOL Setup
VersionInfoProductName=the game of life
SetupIconFile=..\..\native\windows\TGOL.ico
UninstallDisplayIcon={app}\{#AppExe}
DefaultDirName={localappdata}\Programs\TGOL
PrivilegesRequired=lowest
UsePreviousAppDir=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=no
WizardStyle=modern
RestartApplications=no
OutputBaseFilename=TGOL-Setup
Compression=lzma2
SolidCompression=yes

[Messages]
ReadyLabel1=Install TGOL for your Windows account.
ReadyLabel2b=Close any open copy of TGOL, then click Install.
FinishedHeadingLabel=TGOL is ready
FinishedLabel=Open TGOL now or find it later in the Start menu.
ConfirmUninstall=Remove TGOL and its Start menu shortcut? Your workspace will stay on this computer.

[Files]
Source: "{#Bootstrapper}"; DestName: "MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{userprograms}\TGOL"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"

[Run]
Filename: "{app}\{#AppExe}"; Description: "Launch TGOL"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent

[Code]
function HasRuntimeAt(Root: Integer): Boolean;
var
  Raw: String;
  Version: Int64;
begin
  Result := RegQueryStringValue(Root, '{#RuntimeKey}', 'pv', Raw) and
    StrToVersion(Raw, Version) and (Version > 0);
end;

function HasRuntime: Boolean;
begin
  Result := HasRuntimeAt(HKLM32) or HasRuntimeAt(HKCU);
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo,
  MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := 'A shortcut will appear in your Start menu.' + NewLine +
    'Your existing workspace stays in place.' + NewLine + NewLine +
    'App folder' + NewLine + Space + ExpandConstant('{app}');
  if not HasRuntime then
    Result := Result + NewLine + NewLine +
      'Setup will download Microsoft Edge WebView2. Stay connected to the internet.';
end;

function AppIsOpen: Boolean;
begin
  Result := (FindWindowByWindowName('the game of life') <> 0) or
    (FindWindowByWindowName('Gr8r Studio') <> 0);
end;

function InitializeUninstall: Boolean;
begin
  Result := not AppIsOpen;
  if not Result then
    SuppressibleMsgBox('Close TGOL before uninstalling it.', mbError, MB_OK, IDOK);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  Progress: TOutputProgressWizardPage;
begin
  Result := '';
  if AppIsOpen then begin
    Result := 'Close TGOL and try again. Your workspace will stay in place.';
    Exit;
  end;
  if CompareText(ExpandConstant('{app}'), ExpandConstant('{localappdata}\Programs\TGOL')) <> 0 then begin
    Result := 'Run Setup again without a custom install folder.';
    Exit;
  end;
  if FileExists(ExpandConstant('{app}\{#AppExe}')) and
     not RegKeyExists(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\TGOL.Desktop_is1') then begin
    Result := 'A portable copy of TGOL is in the install folder. Move that copy before continuing.';
    Exit;
  end;
  if HasRuntime then begin
    Log('TGOL: WebView2 already installed.');
    Exit;
  end;
  Progress := CreateOutputProgressPage('Installing Microsoft Edge WebView2',
    'Stay connected while Microsoft downloads the runtime for TGOL.');
  try
    Progress.Show;
    Progress.SetProgress(0, 0);
    ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
    if Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install',
      '', SW_HIDE, ewWaitUntilTerminated, Code) then
      Log(Format('TGOL: WebView2 installer returned %d.', [Code]))
    else
      Log(Format('TGOL: WebView2 installer could not start (%d).', [Code]));
    if not HasRuntime then begin
      Log('TGOL: WebView2 unavailable after setup.');
      Result := 'WebView2 could not be installed. Check your internet connection and try again. ' +
        'You can also install the Evergreen Runtime from https://developer.microsoft.com/microsoft-edge/webview2/ and run Setup again.';
    end;
  finally
    Progress.Hide;
    Progress.Free;
  end;
end;
