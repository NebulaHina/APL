<div align="center">

# ✦ AzurPromilia Lab (APL) ✦

**《藍色星原：旅謠（Azur Promilia / アズールプロミリア）》全功能原生桌面工具箱**

🌐 [日本語](./README.md) ｜ **繁體中文**

[![Release](https://img.shields.io/github/v/release/NebulaHina/APL?style=flat-square&color=818cf8)](https://github.com/NebulaHina/APL/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-38bdf8?style=flat-square)]()
[![Built With](https://img.shields.io/badge/Rust%20%2B%20WebView2-Native-f59e0b?style=flat-square)]()
[![License](https://img.shields.io/github/license/NebulaHina/APL?style=flat-square&color=34d399)](./LICENSE)

[📥 前往 Releases 下載安裝包](https://github.com/NebulaHina/APL/releases/latest) · [📖 功能總覽](#-主要功能) · [🛠️ 自行編譯](#️-從原始碼建置) · [🌐 資料來源](#-資料來源與致謝credits--data-sources)

</div>

---

**AzurPromilia Lab (APL)** 是一款以 **Rust + WebView2** 原生編譯打造的《藍色星原：旅謠》本地輔助工具箱。
完全於本機運行、**不注入遊戲、不讀取記憶體、不攔截封包**，內建 **繁體中文（對齊 Bwiki 官方詞彙）／日本語** 即時雙語切換、**深色／亮色主題** 與 **模組化離線資料包（15ms 秒開）**。

## 📥 快速下載與安裝

前往 **[GitHub Releases 最新版本](https://github.com/NebulaHina/APL/releases/latest)** 下載：

| 檔案 | 說明 | 推薦對象 |
|---|---|---|
| **`AzurPromilia-Lab-Setup-v0.2.19.exe`** | 標準 Windows 安裝程式（免管理員權限，安裝時可自訂勾選完整離線包／輕量線上版、桌面捷徑與解除安裝程式） | **一般玩家首選（推薦）** |
| **`AzurPromilia Lab.exe`** | 單檔主程式（支援軟體內「🚀 檢查更新」一鍵熱更新） | 已有資料夾想直接覆蓋更新的玩家 |

## ✨ 主要功能

### 1. 觀測（抽卡）紀錄與備份
- **本地 OCR 採集**：支援自動翻頁（到底或補完即停）、**左側卡池分頁自動偵測** 與手動翻頁常時監視，依 UID 多帳號獨立存檔。
- **視覺化統計與匯出**：各卡池保底計數、★5 出貨率與星運評級、1200px 星雲戰績長圖 PNG 靜默匯出、標準 **UIGF v4.0 JSON** 匯入／匯出。

> [!IMPORTANT]
> **使用「OCR 自動翻頁採集」時請務必以系統管理員身分啟動**  
> 因遊戲本體以系統管理員權限運行，若要使用 **「▶ 自動翻頁採集」** 讓程式自動點擊翻頁，請對 `AzurPromilia Lab.exe` 按右鍵 → **「以系統管理員身分執行」**（或直接點擊程式內的 **「🛡️ 以管理員身分重啟」** 按鈕）。  
> 未提權時 Windows 安全機制（UIPI）會攔截送往遊戲視窗的自動點擊（若不想提權，也可改用 **「🖐️ 手動翻頁常時監視」** 邊翻邊自動收錄）。

### 2. 全圖鑑離線 Wiki（15ms 秒開・455 頁全繁中預烘焙）
- **角色圖鑑（23 名）**：全景大立繪、動態像素 Q 版小人、Lv.1–100 數值拉桿、全技能 Lv.1–12 拉桿。
- **奇波圖鑑（208 隻）**：場景／立繪／8 幀像素動畫切換、Lv.1–100 ＋ 9 段潛力評級（`F–SSS`）試算、戰鬥技能拉桿、奇波對決技能與獨立「＋ 加入隊伍」按鈕。
- **裝備／武器圖鑑（147 件）**：主屬性成長、套裝 2／4 件效果、製作／寶箱／掉落取得方式、各階強化素材消耗與星級突破。
- **靈子圖鑑（77 張）**：0★–4★ 互動技能倍率、Lv.1–100 數值與突破表、可放大完整原畫預覽。
- **奇波因子（122 族 / 234 件）**：6 段天賦底座與皇冠展示、5 排官方圖示篩選膠囊、依系統分組與階級高亮。
- **星祝圖鑑（76 件）＆ 料理食譜（77 道）**：普通 → 至高各品質 Buff 與飽食度對照表、農園交換價值、烹飪設施與食譜。

### 3. 探索大圖與巡迴路線
- **互動探索大圖**：新芽山谷／弗利斯／夏露露村高解析底圖、官方遊戲圖示標記（共 8,262 筆座標）、分類開關、我的收藏、標記已發現與自訂標記。
- **奇波嚴選刷閃路線**：3 欄式佈局、多選奇波最短巡迴路徑、野外頭目與可傳送點標註。
- **奇波蛋取得路線**：最短採蛋巡迴路線、站點打卡進度條與世界難度掉蛋機率表。

### 4. 編隊、奇波對決與實用計算器
- **編隊與算傷**：元素相剋矩陣與隊伍覆蓋率、裝備傷害最佳化（Top 5 配裝與技能佔比，支援直接點擊裝備查詳情）。
- **奇波對決（星冠盃）**：8 隻 Cost 編隊建構器、大師段位實戰 Tier 榜、元素技能威力排行、90 位 NPC 對手陣容對策。
- **五大計算工具**：
  - ⭐ 觀測保底機率計算機
  - 📈 交易所漲價利潤計算器（每日 00:00 自動重置）
  - ⚡ 經驗值計算機（角色／靈子／奇波所需結晶、果實與尤尼）
  - 🍎 討伐經驗值與 Lv.1–100 升級曲線表
  - 💎 奇波潛在能力 SSS 養成規劃器（訓練機率、預期補給與果實試算）

### 5. 模組化離線包 ＆ 自動更新
- 左下角 **`⚙️ 設定`** 可自由切換 **💾 本地離線模式（15ms 秒開）** 或 **🌐 線上即時模式**，並分開管理 **🇯🇵 日文基礎資料包**、**🇹🇼 繁體中文翻譯包** 與 **🗺️ 高清地圖包**。
- 內建背景攻略站更新偵測與 **GitHub Releases 一鍵熱更新**。

## 🛠️ 從原始碼建置

### 環境需求
- Windows 10 / 11（內建 Microsoft Edge WebView2 Runtime）
- Rust Toolchain (`cargo`)
- Python 3.10+（選用，用於背景同步攻略站與更新離線包）
- Inno Setup 6（選用，用於打包 Windows 安裝程式）

### 編譯主程式
```powershell
cargo build --release
Copy-Item target\release\ap-gacha-jp.exe "AzurPromilia Lab.exe"
```

### 打包 Windows 安裝檔
```powershell
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\AzurPromiliaLab.iss
```

## 🌐 資料來源與致謝（Credits & Data Sources）

- **[アズプロ.com (azupuro.com)](https://azupuro.com/)**：奇波圖鑑、奇波對決 Tier 榜／編隊／技能威力／NPC 對手、裝備與算傷、奇波蛋與路線、探索大圖、觀測機率與交易所資料庫。
- **[Azur Promilia DB (promilia.ennead.cc)](https://promilia.ennead.cc/ja/)**：角色／奇波／裝備／靈子／因子／星祝／料理詳細資料、經驗值曲線與潛在能力訓練權重表。
- **[Bwiki — 藍色星原：旅謠維基](https://wiki.biligame.com/ap/%E9%A6%96%E9%A1%B5)**：繁體中文角色名、奇波名、裝備名稱與專有名詞詞彙對照基準。
- **[UIGF v4.0 / AP-Url](https://github.com/33kurumi/AP-Url)**：跨平台觀測紀錄 JSON 匯入／匯出格式參考。

---

> **免責與版權聲明**：本專案為非官方玩家開源輔助工具，完全於本地運行，不修改遊戲程式或記憶體，亦不收集或上傳任何個人資料。遊戲內所有角色、奇波、道具圖像與名稱等智慧財產權均歸原開發商及各資料站原作者所有。
