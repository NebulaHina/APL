use serde::Serialize;
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize)]
pub struct ElementMeta {
    pub id: &'static str,
    pub name: &'static str,
    pub name_zh: &'static str,
    pub color: &'static str,
    pub strong_against: &'static [&'static str],
    pub weak_against: &'static [&'static str],
}

#[derive(Debug, Clone, Serialize)]
pub struct CharacterMeta {
    pub id: &'static str,
    pub name: &'static str,
    pub name_zh: &'static str,
    pub reading: &'static str,
    pub rarity: u8,
    pub role: &'static str,
    pub main_el: &'static str,
    pub sub_el: Option<&'static str>,
    pub base_atk: u32,
    pub base_crit: f64,
    pub base_cdmg: f64,
}

pub const ELEMENTS: &[ElementMeta] = &[
    ElementMeta { id: "fire", name: "火", name_zh: "火", color: "#f97316", strong_against: &["ice", "wood"], weak_against: &["water", "earth"] },
    ElementMeta { id: "water", name: "水", name_zh: "水", color: "#38bdf8", strong_against: &["fire", "earth"], weak_against: &["thunder", "wood"] },
    ElementMeta { id: "thunder", name: "雷", name_zh: "雷", color: "#eab308", strong_against: &["water", "wind"], weak_against: &["earth", "ice"] },
    ElementMeta { id: "earth", name: "地", name_zh: "地", color: "#d97706", strong_against: &["thunder", "fire"], weak_against: &["wind", "water"] },
    ElementMeta { id: "wind", name: "風", name_zh: "風", color: "#2dd4bf", strong_against: &["earth", "ice"], weak_against: &["wood", "thunder"] },
    ElementMeta { id: "wood", name: "木", name_zh: "木", color: "#22c55e", strong_against: &["wind", "water"], weak_against: &["fire", "ice"] },
    ElementMeta { id: "ice", name: "氷", name_zh: "冰", color: "#67e8f9", strong_against: &["wood", "thunder"], weak_against: &["fire", "wind"] },
    ElementMeta { id: "light", name: "光", name_zh: "光", color: "#fde047", strong_against: &["dark"], weak_against: &["dark"] },
    ElementMeta { id: "dark", name: "闇", name_zh: "暗", color: "#a855f7", strong_against: &["light"], weak_against: &["light"] },
    ElementMeta { id: "none", name: "無", name_zh: "無", color: "#94a3b8", strong_against: &[], weak_against: &[] },
];

pub const CHARACTERS: &[CharacterMeta] = &[
    // 5-Star (12)
    CharacterMeta { id: "chiyo", name: "源千代", name_zh: "源千代", reading: "みなもとちよ", rarity: 5, role: "爆発", main_el: "dark", sub_el: None, base_atk: 950, base_crit: 10.0, base_cdmg: 55.0 },
    CharacterMeta { id: "kodama", name: "塗山小玉", name_zh: "塗山小玉", reading: "とうざんこだま", rarity: 5, role: "猛攻", main_el: "wind", sub_el: Some("light"), base_atk: 960, base_crit: 10.0, base_cdmg: 50.0 },
    CharacterMeta { id: "rubina", name: "ルビーナ", name_zh: "紅寶石", reading: "るびーな", rarity: 5, role: "猛攻", main_el: "fire", sub_el: Some("thunder"), base_atk: 980, base_crit: 10.0, base_cdmg: 50.0 },
    CharacterMeta { id: "moren", name: "モーレン", name_zh: "末音", reading: "もーれん", rarity: 5, role: "猛攻", main_el: "thunder", sub_el: Some("wind"), base_atk: 950, base_crit: 12.0, base_cdmg: 50.0 },
    CharacterMeta { id: "metsa", name: "メーツァ", name_zh: "米砂", reading: "めーつぁ", rarity: 5, role: "支援", main_el: "wood", sub_el: Some("wind"), base_atk: 790, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "luluka", name: "ルルカ", name_zh: "璐璐卡", reading: "るるか", rarity: 5, role: "支援", main_el: "water", sub_el: Some("ice"), base_atk: 800, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "charle", name: "シャル", name_zh: "夏兒", reading: "しゃる", rarity: 5, role: "爆発", main_el: "water", sub_el: Some("light"), base_atk: 940, base_crit: 8.0, base_cdmg: 55.0 },
    CharacterMeta { id: "peipei", name: "ペイペイ", name_zh: "佩佩", reading: "ぺいぺい", rarity: 5, role: "爆発", main_el: "earth", sub_el: Some("light"), base_atk: 930, base_crit: 8.0, base_cdmg: 55.0 },
    CharacterMeta { id: "faranta", name: "ファランタ", name_zh: "法蘭塔", reading: "ふぁらんた", rarity: 5, role: "破壊", main_el: "wind", sub_el: Some("thunder"), base_atk: 910, base_crit: 8.0, base_cdmg: 50.0 },
    CharacterMeta { id: "casbell", name: "キャスベル", name_zh: "姬瑟貝露", reading: "きゃすべる", rarity: 5, role: "破壊", main_el: "thunder", sub_el: Some("dark"), base_atk: 920, base_crit: 8.0, base_cdmg: 50.0 },
    CharacterMeta { id: "abby", name: "アビィ", name_zh: "阿比", reading: "あびぃ", rarity: 5, role: "破壊", main_el: "water", sub_el: Some("wood"), base_atk: 905, base_crit: 8.0, base_cdmg: 50.0 },
    CharacterMeta { id: "rankoushi", name: "蘭香子", name_zh: "蘭香子", reading: "らんこうし", rarity: 5, role: "増幅", main_el: "ice", sub_el: Some("dark"), base_atk: 860, base_crit: 7.0, base_cdmg: 50.0 },
    // 4-Star (11)
    CharacterMeta { id: "protagonist", name: "主人公（星臨者）", name_zh: "星臨者（主角）", reading: "しゅじんこう", rarity: 4, role: "増幅", main_el: "none", sub_el: None, base_atk: 780, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "anise", name: "アニス", name_zh: "艾妮絲", reading: "あにす", rarity: 4, role: "支援", main_el: "light", sub_el: Some("earth"), base_atk: 720, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "symphoria", name: "シンフォーリア", name_zh: "西芙莉雅", reading: "しんふぉーりあ", rarity: 4, role: "猛攻", main_el: "wind", sub_el: Some("wood"), base_atk: 820, base_crit: 7.0, base_cdmg: 50.0 },
    CharacterMeta { id: "terara", name: "テララ", name_zh: "忒拉拉", reading: "てらら", rarity: 4, role: "猛攻", main_el: "fire", sub_el: Some("wind"), base_atk: 830, base_crit: 7.0, base_cdmg: 50.0 },
    CharacterMeta { id: "ponpon", name: "ポンポン", name_zh: "芃芃", reading: "ぽんぽん", rarity: 4, role: "爆発", main_el: "fire", sub_el: Some("earth"), base_atk: 810, base_crit: 6.0, base_cdmg: 50.0 },
    CharacterMeta { id: "nono", name: "ノノ", name_zh: "諾諾", reading: "のの", rarity: 4, role: "破壊", main_el: "earth", sub_el: None, base_atk: 790, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "kataru", name: "カタル", name_zh: "卡塔露", reading: "かたる", rarity: 4, role: "増幅", main_el: "earth", sub_el: Some("fire"), base_atk: 770, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "maple", name: "メイプル", name_zh: "楓糖", reading: "めいぷる", rarity: 4, role: "増幅", main_el: "light", sub_el: Some("wood"), base_atk: 765, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "mity", name: "ミィティ", name_zh: "米蒂", reading: "みぃてぃ", rarity: 4, role: "増幅", main_el: "thunder", sub_el: None, base_atk: 775, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "lily", name: "リリィ", name_zh: "莉莉", reading: "りりぃ", rarity: 4, role: "増幅", main_el: "wind", sub_el: None, base_atk: 760, base_crit: 5.0, base_cdmg: 50.0 },
    CharacterMeta { id: "kanyuyu", name: "寒悠悠", name_zh: "寒悠悠", reading: "かんゆうゆう", rarity: 4, role: "増幅", main_el: "fire", sub_el: Some("wood"), base_atk: 785, base_crit: 5.0, base_cdmg: 50.0 },
];

pub fn avatar_bytes(id: &str) -> Option<&'static [u8]> {
    match id {
        "chiyo" => Some(include_bytes!("../assets/avatars/chiyo.png")),
        "kodama" => Some(include_bytes!("../assets/avatars/kodama.png")),
        "rubina" => Some(include_bytes!("../assets/avatars/rubina.png")),
        "moren" => Some(include_bytes!("../assets/avatars/moren.png")),
        "metsa" => Some(include_bytes!("../assets/avatars/metsa.png")),
        "luluka" => Some(include_bytes!("../assets/avatars/luluka.png")),
        "charle" => Some(include_bytes!("../assets/avatars/charle.png")),
        "peipei" => Some(include_bytes!("../assets/avatars/peipei.png")),
        "faranta" => Some(include_bytes!("../assets/avatars/faranta.png")),
        "casbell" => Some(include_bytes!("../assets/avatars/casbell.png")),
        "abby" => Some(include_bytes!("../assets/avatars/abby.png")),
        "rankoushi" => Some(include_bytes!("../assets/avatars/rankoushi.png")),
        "protagonist" => Some(include_bytes!("../assets/avatars/protagonist.png")),
        "anise" => Some(include_bytes!("../assets/avatars/anise.png")),
        "symphoria" => Some(include_bytes!("../assets/avatars/symphoria.png")),
        "terara" => Some(include_bytes!("../assets/avatars/terara.png")),
        "ponpon" => Some(include_bytes!("../assets/avatars/ponpon.png")),
        "nono" => Some(include_bytes!("../assets/avatars/nono.png")),
        "kataru" => Some(include_bytes!("../assets/avatars/kataru.png")),
        "maple" => Some(include_bytes!("../assets/avatars/maple.png")),
        "mity" => Some(include_bytes!("../assets/avatars/mity.png")),
        "lily" => Some(include_bytes!("../assets/avatars/lily.png")),
        "kanyuyu" => Some(include_bytes!("../assets/avatars/kanyuyu.png")),
        _ => None,
    }
}

pub fn gamedata_payload() -> Value {
    json!({
        "elements": ELEMENTS,
        "characters": CHARACTERS,
        "multipliers": {
            "advantage": 1.25,
            "neutral": 1.0,
            "disadvantage": 0.75
        }
    })
}
