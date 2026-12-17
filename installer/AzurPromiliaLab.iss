; AzurPromilia Lab — Windows Setup Installer Script (Inno Setup 6)
#define MyAppName "AzurPromilia Lab"
#define MyAppVersion "0.2.10"
#define MyAppPublisher "AzurPromilia Lab"
#define MyAppExeName "AzurPromilia Lab.exe"

[Setup]
AppId={{8D6B2A1E-9C4F-4E3B-A712-5B8E4C91F204}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=Output
OutputBaseFilename=AzurPromilia-Lab-Setup-v{#MyAppVersion}
SetupIconFile=..\assets\app.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes

[Languages]
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "完整離線安裝（核心程式 + 日文詳情包 + 繁中翻譯包 + 高清地圖）"
Name: "compact"; Description: "輕量線上安裝（僅核心程式，開啟後可自由下載離線包）"
Name: "custom"; Description: "自訂安裝組件"; Flags: iscustom

[Components]
Name: "core"; Description: "核心主程式與基礎圖鑑資料庫（必選）"; Types: full compact custom; Flags: fixed
Name: "pack_ja"; Description: "日文離線詳細資料包（全部 455 頁角色／奇波／裝備／料理，15ms 秒開）"; Types: full
Name: "pack_zh"; Description: "繁體中文翻譯包（Bwiki 官方詞彙表 + 2,267 條模板譯文）"; Types: full
Name: "pack_maps"; Description: "高解析探索大圖包（新芽山谷／弗利斯／夏露露村離線地圖）"; Types: full

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Core executable
Source: "..\target\release\ap-gacha-jp.exe"; DestDir: "{app}"; DestName: "{#MyAppExeName}"; Components: core; Flags: ignoreversion

; Core wiki databases & scripts (excluding private profiles & cache_details)
Source: "..\data\wiki\*.json"; DestDir: "{app}\data\wiki"; Excludes: "sync_status.json,pack_status.json,zh_dict.json,tpl_zh_dict.json"; Components: core; Flags: ignoreversion
Source: "..\data\wiki\sync_engine.py"; DestDir: "{app}\data\wiki"; Components: core; Flags: ignoreversion
Source: "..\data\wiki\detail_fetcher.py"; DestDir: "{app}\data\wiki"; Components: core; Flags: ignoreversion
Source: "..\data\cache\*"; DestDir: "{app}\data\cache"; Components: core; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist

; Optional JA Offline Detail Pack (455 pages)
Source: "..\data\wiki\cache_details\*.json"; DestDir: "{app}\data\wiki\cache_details"; Components: pack_ja; Flags: ignoreversion

; Optional Traditional Chinese Pack
Source: "..\data\wiki\zh_dict.json"; DestDir: "{app}\data\wiki"; Components: pack_zh; Flags: ignoreversion
Source: "..\data\wiki\tpl_zh_dict.json"; DestDir: "{app}\data\wiki"; Components: pack_zh; Flags: ignoreversion

; Optional High-Res Maps Pack
Source: "..\maps\*"; DestDir: "{app}\maps"; Components: pack_maps; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
