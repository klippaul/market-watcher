; Ticker installer (Inno Setup 6). Built by .github/workflows/windows.yml:
;   iscc /DAppVersion=1.0.0 /DSrc=<folder with the built Ticker.exe> installer.iss
; Installs for the current user only, so it needs no administrator rights, and adds Ticker to the
; Start menu and to Apps > Installed apps for uninstalling. Settings and saved prices stay in
; %LOCALAPPDATA%\Ticker, so they survive updates.
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef Src
  #define Src "bin\Release\net48"
#endif

[Setup]
AppId={{6C1E7C52-3F4B-4C1B-9B7E-5A0E7D2F8A41}
AppName=Ticker
AppVersion={#AppVersion}
AppVerName=Ticker {#AppVersion}
AppPublisher=market-watcher
AppPublisherURL=https://github.com/klippaul/market-watcher
AppSupportURL=https://github.com/klippaul/market-watcher/issues
AppUpdatesURL=https://github.com/klippaul/market-watcher/releases
DefaultDirName={autopf}\Ticker
DefaultGroupName=Ticker
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
OutputBaseFilename=Ticker-Setup-{#AppVersion}
SetupIconFile=ticker.ico
UninstallDisplayIcon={app}\Ticker.exe
UninstallDisplayName=Ticker
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
AppMutex=TickerApp.Running
CloseApplications=yes
LicenseFile=..\LICENSE

[Tasks]
Name: "desktopicon"; Description: "Add a desktop shortcut"; Flags: unchecked
Name: "startup"; Description: "Start Ticker when I sign in to Windows"; Flags: unchecked

[Files]
Source: "{#Src}\Ticker.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Src}\Ticker.exe.config"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Src}\Microsoft.Web.WebView2.Core.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Src}\Microsoft.Web.WebView2.WinForms.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Src}\runtimes\*"; DestDir: "{app}\runtimes"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{autoprograms}\Ticker"; Filename: "{app}\Ticker.exe"; Comment: "Watch US stock prices"
Name: "{autodesktop}\Ticker"; Filename: "{app}\Ticker.exe"; Tasks: desktopicon

[Registry]
; The same value the tray menu's "Start with Windows" switches on and off.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Ticker"; ValueData: """{app}\Ticker.exe"""; Tasks: startup; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "Ticker"; Flags: dontcreatekey uninsdeletevalue

[Run]
Filename: "{app}\Ticker.exe"; Description: "Open Ticker now"; Flags: nowait postinstall skipifsilent
