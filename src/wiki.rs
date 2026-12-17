use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

use crate::storage::app_base_dir;

pub fn wiki_dir() -> PathBuf {
    let dir = app_base_dir().join("data").join("wiki");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn wiki_db_path() -> PathBuf {
    wiki_dir().join("database.json")
}

pub fn default_wiki_db() -> Value {
    json!({
        "schema": 1,
        "note": "本檔案位於 data/wiki/database.json，可直接編輯新增更多奇波、裝備、路線與對手配置，並在軟體內點『重新載入』即時生效，無需重編 EXE。",
        "kibos": [
            { "id": "leefo", "name_jp": "リーフォ", "name_zh": "葉靈（初期木）", "el": "wood", "stage": "幼年期→成熟期", "mount": "陸上", "work": "播種・採集", "kf_role": "支援", "kf_cost": 3, "tier": "S", "factors": "木傷・回復強化" },
            { "id": "momo", "name_jp": "モーモ", "name_zh": "焰萌（初期火）", "el": "fire", "stage": "幼年期→成熟期", "mount": "陸上", "work": "鍛造・生火", "kf_role": "猛攻", "kf_cost": 4, "tier": "S", "factors": "攻擊%・暴擊" },
            { "id": "biriba", "name_jp": "ビリバー", "name_zh": "霹靂巴（初期雷）", "el": "thunder", "stage": "幼年期→成熟期", "mount": "陸上", "work": "發電・加速", "kf_role": "爆発", "kf_cost": 4, "tier": "S", "factors": "冷卻效率・雷傷" },
            { "id": "flame_drake", "name_jp": "フレイムドレイク", "name_zh": "熾龍仔", "el": "fire", "stage": "成熟期", "mount": "飛行", "work": "冶煉 Lv3", "kf_role": "猛攻", "kf_cost": 6, "tier": "SS", "factors": "暴傷・火元素增傷" },
            { "id": "aqua_fin", "name_jp": "アクアフィン", "name_zh": "瀾鰭奇波", "el": "water", "stage": "成熟期", "mount": "水上", "work": "澆水 Lv3", "kf_role": "支援", "kf_cost": 4, "tier": "S", "factors": "治療加成・生命%" },
            { "id": "gale_griff", "name_jp": "ゲイルグリフ", "name_zh": "疾風獅鷲", "el": "wind", "stage": "成熟期", "mount": "飛行", "work": "搬運 Lv3", "kf_role": "破壊", "kf_cost": 5, "tier": "SS", "factors": "架勢破壞・移速" },
            { "id": "terra_golem", "name_jp": "テラゴーレム", "name_zh": "岩核巨像", "el": "earth", "stage": "成熟期", "mount": "陸上", "work": "採礦 Lv3", "kf_role": "タンク", "kf_cost": 5, "tier": "S", "factors": "防禦%・護盾強度" },
            { "id": "frost_fox", "name_jp": "フロストフォックス", "name_zh": "霜尾狐", "el": "ice", "stage": "成熟期", "mount": "陸上", "work": "冷藏 Lv2", "kf_role": "増幅", "kf_cost": 4, "tier": "A", "factors": "敵方減益・冰傷" },
            { "id": "lumen_owl", "name_jp": "ルーメンオウル", "name_zh": "星輝梟", "el": "light", "stage": "成熟期", "mount": "飛行", "work": "巡邏・照明", "kf_role": "支援", "kf_cost": 5, "tier": "SS", "factors": "全元素增傷・超限強度" },
            { "id": "umbra_wolf", "name_jp": "アンブラウルフ", "name_zh": "幽影狼", "el": "dark", "stage": "成熟期", "mount": "陸上", "work": "狩獵・採集", "kf_role": "猛攻", "kf_cost": 5, "tier": "S", "factors": "暴擊率・背擊增傷" }
        ],
        "gear_sets": [
            { "id": "cangfeng", "name_jp": "蔵鋒破勢", "name_zh": "藏鋒破勢", "source_jp": "挑戦依頼・鍛造", "source_zh": "挑戰委託／家園鍛造鋪", "role": "猛攻・爆発", "bonus2_jp": "会心率 +12%", "bonus2_zh": "暴擊率 +12%", "bonus4_jp": "会心発生時、会心ダメージが累積上昇（最大5層）", "bonus4_zh": "觸發暴擊時疊加暴擊傷害（最多 5 層）" },
            { "id": "lieyan", "name_jp": "烈炎の加護", "name_zh": "烈炎之佑", "source_jp": "挑戦依頼（烈炎之佑）", "source_zh": "挑戰委託「烈炎之佑」", "role": "火属性アタッカー", "bonus2_jp": "火属性ダメージ +15%", "bonus2_zh": "火元素傷害 +15%", "bonus4_jp": "スキル命中後、火属性与ダメージ追加上昇", "bonus4_zh": "技能命中後額外提升火元素傷害與灼燒倍率" },
            { "id": "tuanliu", "name_jp": "湍流の守り", "name_zh": "湍流之守", "source_jp": "挑戦依頼（湍流之守）", "source_zh": "挑戰委託「湍流之守」", "role": "水属性・支援", "bonus2_jp": "水属性ダメージ +15% / 治癒効果 +10%", "bonus2_zh": "水元素傷害 +15%／治療效果 +10%", "bonus4_jp": "スキル発動時、チーム全体の攻撃力を強化", "bonus4_zh": "施放技能時為全隊提供攻擊力增益" },
            { "id": "canglei", "name_jp": "蒼雷の衛り", "name_zh": "蒼雷之衛", "source_jp": "挑戦依頼（蒼雷之衛）", "source_zh": "挑戰委託「蒼雷之衛」", "role": "雷属性・破壊", "bonus2_jp": "雷属性ダメージ +15%", "bonus2_zh": "雷元素傷害 +15%", "bonus4_jp": "ブレイク（架勢破壊）時にエネルギー回復＋追撃", "bonus4_zh": "架勢破壞時回復能量並觸發雷元素追擊" },
            { "id": "xinghui", "name_jp": "星輝の調和", "name_zh": "星輝調和", "source_jp": "高難度依頼・交換", "source_zh": "高難度委託／商店兌換", "role": "増幅・支援", "bonus2_jp": "スキルクールタイム効率 +15%", "bonus2_zh": "冷卻效率 +15%", "bonus4_jp": "必殺技発動後、味方全体の全元素ダメージ +18%", "bonus4_zh": "施放終結技後，全隊全元素傷害 +18%" }
        ],
        "skills": [
            { "name_jp": "ブレイズブレス", "name_zh": "熾焰吐息", "el": "fire", "power": 145, "cd": 6, "type_jp": "範囲遠距離", "type_zh": "範圍遠程" },
            { "name_jp": "アクアヒール", "name_zh": "瀾泉治癒", "el": "water", "power": 110, "cd": 8, "type_jp": "味方回復", "type_zh": "隊友治療" },
            { "name_jp": "サンダーボルト", "name_zh": "落雷強襲", "el": "thunder", "power": 160, "cd": 7, "type_jp": "単体高威力", "type_zh": "單體高爆發" },
            { "name_jp": "ゲイルダイブ", "name_zh": "疾風俯衝", "el": "wind", "power": 135, "cd": 5, "type_jp": "突進・破壊", "type_zh": "突進破架勢" },
            { "name_jp": "ロックウォール", "name_zh": "岩壁守護", "el": "earth", "power": 95, "cd": 9, "type_jp": "シールド展開", "type_zh": "展開護盾" },
            { "name_jp": "スターライトノヴァ", "name_zh": "星輝新星", "el": "light", "power": 175, "cd": 10, "type_jp": "広範囲爆発", "type_zh": "廣範圍爆發" },
            { "name_jp": "シャドウバイト", "name_zh": "幽影連咬", "el": "dark", "power": 150, "cd": 6, "type_jp": "単体連撃", "type_zh": "單體連擊" }
        ],
        "egg_routes": [
            { "map": "sprout_valley", "title_jp": "芽吹く谷・北部草原ループ", "title_zh": "新芽山谷・北部草原高密度循環", "est_min": 6, "eggs": "8–12 顆", "steps_jp": "北部ワープ → 川沿い西進 → 高台巣穴3箇所 → 森の入口で回収してリセット", "steps_zh": "北部傳送點 → 沿河岸向西掃描 → 高台巢穴 3 處 → 森林入口收尾循環" },
            { "map": "sprout_valley", "title_jp": "芽吹く谷・渓谷崖上ルート", "title_zh": "新芽山谷・溪谷崖頂飛行路線", "est_min": 8, "eggs": "10–14 顆", "steps_jp": "飛行キボ推奨。渓谷東ワープ → 崖沿いに滑空回収 → 滝裏の隠し巣穴チェック", "steps_zh": "推薦飛行奇波。溪谷東傳送點 → 沿崖滑翔掃點 → 瀑布後方隱藏蛋點確認" },
            { "map": "felis", "title_jp": "フェリス城邦・外周遺跡ルート", "title_zh": "弗利斯城邦・外圍遺跡拾蛋線", "est_min": 9, "eggs": "12–16 顆", "steps_jp": "南門ワープ → 遺跡リング時計回り → 湖畔の高級タマゴ優先確保", "steps_zh": "南門傳送點 → 遺跡外環順時針巡航 → 湖畔優先檢視卓越／高階奇波蛋" }
        ],
        "shiny_routes": [
            { "map": "sprout_valley", "title_jp": "芽吹く谷・固定湧き高速周回", "title_zh": "新芽山谷・固定生怪點高速刷閃", "target": "初期御三家／風・木・火奇波", "tips_jp": "飛行マウントで固定群れを順番に確認し、色違い／良因子のみ星結カードで捕獲。", "tips_zh": "騎乘飛行奇波依序巡檢固定群落，遇到異色／卓越因子再用星結卡收服，其餘直接換點刷新。" },
            { "map": "felis", "title_jp": "フェリス城邦・高レア奇波厳選線", "title_zh": "弗利斯城邦・高稀有奇波嚴選線", "target": "光・闇・雷・水系奇波", "tips_jp": "夜間帯に光・闇系が出現しやすいエリアを優先巡回し、8因子厳選を並行。", "tips_zh": "優先巡檢光／暗／雷系高頻區，搭配 8 因子詞條篩選（保留暴擊／超限／冷卻卓越因子）。" }
        ],
        "kf_teams": [
            { "name_jp": "星冠杯・火風速攻編成", "name_zh": "星冠盃・火風速攻壓制隊", "cost": 15, "members": "岩核巨像(5) + 熾龍仔(6) + 疾風獅鷲(4)", "strategy_jp": "岩壁で前線を固定し、熾龍仔の高火力範囲と疾風獅鷲のブレイクで短期決着。", "strategy_zh": "岩核巨像前排開盾抗傷，疾風獅鷲快速破架勢，熾龍仔範圍爆發速戰速決。" },
            { "name_jp": "安定耐久・光水コントロール", "name_zh": "穩健持久・光水控場隊", "cost": 14, "members": "岩核巨像(5) + 星輝梟(5) + 瀾鰭奇波(4)", "strategy_jp": "瀾鰭奇波の継続回復と星輝梟の全体バフで長期戦を制圧。", "strategy_zh": "瀾鰭奇波持續治療搭配星輝梟全隊增傷，高容錯率穩推星冠盃各關卡。" }
        ],
        "kf_opponents": [
            { "name_jp": "芽吹く谷エリア Lv2 門番編成", "name_zh": "新芽山谷區域 Lv2 守關 NPC", "main_el": "wood", "counter_el": "fire", "tips_jp": "木・風中心。火・氷属性のキボを軸にすれば 1.25× 弱点で安定突破。", "tips_zh": "以木／風奇波為主，攜帶火或冰屬性主力即可全程吃 1.25× 弱點輕鬆過關。" },
            { "name_jp": "星冠杯・決勝バランス編成", "name_zh": "星冠盃・決賽均衡陣容", "main_el": "water", "counter_el": "thunder", "tips_jp": "水タンク＋光アタッカー構成。雷属性で前衛を落とし、闇で後衛を狙うのが有効。", "tips_zh": "水系前排＋光系後排輸出；優先用雷系擊破前排，並用暗系針對後排高傷單位。" }
        ]
    })
}

pub fn load_wiki_db() -> Value {
    let path = wiki_db_path();
    if path.is_file() {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                return val;
            }
        }
    }
    let def = default_wiki_db();
    if let Ok(pretty) = serde_json::to_string_pretty(&def) {
        let _ = fs::write(&path, pretty);
    }
    def
}
