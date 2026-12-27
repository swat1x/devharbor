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
Compression=lzma2/fast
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
