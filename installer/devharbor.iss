[Setup]
AppId=dev.devharbor.desktop
AppName=DevHarbor
AppVersion={#AppVersion}
AppPublisher=swat1x
AppPublisherURL=https://github.com/swat1x/devharbor
AppSupportURL=https://github.com/swat1x/devharbor/issues
AppUpdatesURL=https://github.com/swat1x/devharbor/releases
VersionInfoVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\DevHarbor
DefaultGroupName=DevHarbor
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableDirPage=auto
UninstallDisplayIcon={app}\DevHarbor.exe
SetupIconFile=..\dist\icon.ico
WizardStyle=modern dynamic polar includetitlebar
WizardImageFile=..\build\welcome.png
WizardSmallImageFile=..\dist\icon.png
WizardImageStretch=yes
OutputBaseFilename=DevHarbor-Setup
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
LanguageDetectionMethod=uilanguage
ShowLanguageDialog=auto

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#AppFolder}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\DevHarbor"; Filename: "{app}\DevHarbor.exe"; WorkingDir: "{app}"; AppUserModelID: "dev.devharbor.desktop"
Name: "{autodesktop}\DevHarbor"; Filename: "{app}\DevHarbor.exe"; WorkingDir: "{app}"; Tasks: desktopicon; AppUserModelID: "dev.devharbor.desktop"

[Run]
Filename: "{app}\DevHarbor.exe"; Description: "{cm:LaunchProgram,DevHarbor}"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent

[CustomMessages]
english.WebView=DevHarbor needs the Microsoft Edge WebView2 Runtime. Install Evergreen from Microsoft, then click Retry.
russian.WebView=Для DevHarbor нужен Microsoft Edge WebView2 Runtime. Установите Evergreen с сайта Microsoft и нажмите «Повторить».
english.GetWebView=Open Microsoft's WebView2 download page?
russian.GetWebView=Открыть страницу загрузки WebView2 на сайте Microsoft?

[Code]
var
  LegacyInstall: Boolean;

function HasWebView(Root: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root,
    'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0');
end;

function InitializeSetup: Boolean;
var
  Code: Integer;
begin
  Result := False;
  if not (HasWebView(HKLM32) or HasWebView(HKCU32)) then begin
    if WizardSilent then Exit;
    if MsgBox(CustomMessage('WebView') + #13#10 + CustomMessage('GetWebView'),
       mbConfirmation, MB_YESNO) <> IDYES then Exit;
    ShellExec('open', 'https://developer.microsoft.com/microsoft-edge/webview2/#download',
      '', '', SW_SHOWNORMAL, ewNoWait, Code);
    while not (HasWebView(HKLM32) or HasWebView(HKCU32)) do
      if MsgBox(CustomMessage('WebView'), mbInformation, MB_RETRYCANCEL) <> IDRETRY then Exit;
  end;
  Result := True;
end;

procedure RemoveIfOriginal(const Relative, Digest: String);
var
  Path: String;
begin
  Path := ExpandConstant('{app}\') + Relative;
  if FileExists(Path) then begin
    try
      if CompareText(GetSHA256OfFile(Path), Digest) = 0 then
        if not DeleteFile(Path) then Log('Could not remove old runtime file: ' + Relative);
    except
      Log('Kept unreadable runtime file: ' + Relative);
    end;
  end;
end;

#include "v1-files.iss"

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Binary: String;
begin
  Result := '';
  LegacyInstall := False;
  Binary := ExpandConstant('{app}\DevHarbor.exe');
  if FileExists(Binary) and FileExists(ExpandConstant('{app}\resources\app\main.mjs')) then
    LegacyInstall := LegacyBinary(GetSHA256OfFile(Binary));
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and LegacyInstall then RemoveBrowserFiles;
end;
