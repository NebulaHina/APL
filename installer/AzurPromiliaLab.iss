; AzurPromilia Lab — Windows Setup Installer Script (Inno Setup 6)
#define MyAppName "AzurPromilia Lab"
#define MyAppVersion "0.2.20"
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
ShowLanguageDialog=yes
OutputDir=Output
OutputBaseFilename=AzurPromilia-Lab-Setup-v{#MyAppVersion}
SetupIconFile=..\assets\app.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes

[Languages]
Name: "chinesetraditional"; MessagesFile: "Languages\ChineseTraditional.isl"
Name: "chinesesimplified"; MessagesFile: "Languages\ChineseSimplified.isl"
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
; Traditional Chinese
chinesetraditional.TypeFull=完整離線安裝（核心程式 + 日文詳情包 + 繁中翻譯包 + 高清地圖）
chinesetraditional.TypeCompact=輕量線上安裝（僅核心程式，開啟後可自由下載離線包）
chinesetraditional.TypeCustom=自訂安裝組件
chinesetraditional.CompCore=核心主程式與基礎圖鑑資料庫（必選）
chinesetraditional.CompPackJa=日文離線詳細資料包（全部 455 頁角色／奇波／裝備／料理，15ms 秒開）
chinesetraditional.CompPackZh=繁體中文翻譯包（官方詞彙表 + Bwiki 詞彙 + 模板譯文）
chinesetraditional.CompPackMaps=高解析探索大圖包（新芽山谷／弗利斯／夏露露村離線地圖）

; Simplified Chinese
chinesesimplified.TypeFull=完整离线安装（核心程序 + 日文详情包 + 中文翻译包 + 高清地图）
chinesesimplified.TypeCompact=轻量在线安装（仅核心程序，启动后可自由下载离线包）
chinesesimplified.TypeCustom=自定义安装组件
chinesesimplified.CompCore=核心主程序与基础图鉴数据库（必选）
chinesesimplified.CompPackJa=日文离线详细数据包（全部 455 页角色／奇波／装备／料理，15ms 秒开）
chinesesimplified.CompPackZh=中文翻译包（官方词汇表 + Bwiki 词汇 + 模板译文）
chinesesimplified.CompPackMaps=高解析探索大图包（新芽山谷／弗利斯／夏露露村离线地图）

; Japanese
japanese.TypeFull=完全オフラインインストール（本体 + 日本語詳細パック + 繁体字翻訳パック + 高解像度マップ）
japanese.TypeCompact=軽量オンラインインストール（本体のみ・起動後に任意ダウンロード可能）
japanese.TypeCustom=カスタムインストール
japanese.CompCore=コア本体・基礎図鑑データベース（必須）
japanese.CompPackJa=日本語オフライン詳細データパック（全455ページ キャラ／キボ／装備／料理・15ms高速表示）
japanese.CompPackZh=繁体字中国語翻訳パック（公式用語辞書・テンプレート翻訳）
japanese.CompPackMaps=高解像度探索マップパック（芽吹の谷／フリス／シャルル村）

; English
english.TypeFull=Full Offline Installation (Core App + JP Detail Pack + ZH Translation Pack + HD Maps)
english.TypeCompact=Compact Online Installation (Core App only; download packs in-app later)
english.TypeCustom=Custom Installation
english.CompCore=Core Application & Base Codex Database (Required)
english.CompPackJa=Japanese Offline Detail Pack (All 455 Character / Kibo / Gear / Food pages)
english.CompPackZh=Traditional Chinese Translation Pack (Official Glossary & Template Translations)
english.CompPackMaps=High-Resolution Interactive Maps Pack (Sprout Valley / Felis / Charle Village)

[Types]
Name: "full"; Description: "{cm:TypeFull}"
Name: "compact"; Description: "{cm:TypeCompact}"
Name: "custom"; Description: "{cm:TypeCustom}"; Flags: iscustom

[Components]
Name: "core"; Description: "{cm:CompCore}"; Types: full compact custom; Flags: fixed
Name: "pack_ja"; Description: "{cm:CompPackJa}"; Types: full
Name: "pack_zh"; Description: "{cm:CompPackZh}"; Types: full
Name: "pack_maps"; Description: "{cm:CompPackMaps}"; Types: full

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Core executable
Source: "..\target\release\ap-gacha-jp.exe"; DestDir: "{app}"; DestName: "{#MyAppExeName}"; Components: core; Flags: ignoreversion

; Core wiki databases & scripts (excluding private profiles & cache_details)
Source: "..\data\wiki\*.json"; DestDir: "{app}\data\wiki"; Excludes: "sync_status.json,pack_status.json,zh_dict.json,tpl_zh_dict.json"; Components: core; Flags: ignoreversion
Source: "..\src\sync_engine.py"; DestDir: "{app}\data\wiki"; Components: core; Flags: ignoreversion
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
