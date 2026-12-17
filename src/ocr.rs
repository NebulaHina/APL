use base64::Engine as _;
use image::{imageops::FilterType, DynamicImage, ImageFormat, RgbaImage};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::Cursor;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use std::time::Duration;

use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::DataWriter;
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEINPUT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, SetCursorPos, SM_CXSCREEN, SM_CYSCREEN,
};

use crate::gamedata::CHARACTERS;
use crate::storage::{config_dir, GachaRecord};
use crate::wiki::wiki_dir;
use chrono::{Datelike, Local, NaiveDate, NaiveDateTime};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelBox {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelPoint {
    pub x: f64,
    pub y: f64,
}

fn default_uid_box() -> RelBox {
    RelBox { x: 0.78, y: 0.945, w: 0.20, h: 0.045 }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoiConfig {
    pub list_box: RelBox,
    pub page_box: RelBox,
    #[serde(default = "default_uid_box")]
    pub uid_box: RelBox,
    pub next_btn: RelPoint,
    pub rows_per_page: usize,
    pub click_delay_sec: f64,
}

impl Default for RoiConfig {
    fn default() -> Self {
        Self {
            // Tuned for Azur Promilia JP 16:9 history modal (5 rows inside table)
            list_box: RelBox { x: 0.265, y: 0.425, w: 0.585, h: 0.255 },
            page_box: RelBox { x: 0.515, y: 0.700, w: 0.080, h: 0.050 },
            uid_box: default_uid_box(),
            next_btn: RelPoint { x: 0.600, y: 0.725 },
            rows_per_page: 5,
            click_delay_sec: 0.90,
        }
    }
}

pub fn load_roi() -> RoiConfig {
    let p = config_dir().join("roi_jp.json");
    if let Ok(txt) = fs::read_to_string(p) {
        if let Ok(cfg) = serde_json::from_str::<RoiConfig>(&txt) {
            return cfg;
        }
    }
    RoiConfig::default()
}

pub fn save_roi(cfg: &RoiConfig) -> Result<RoiConfig, String> {
    let p = config_dir().join("roi_jp.json");
    let txt = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(p, txt).map_err(|e| e.to_string())?;
    Ok(cfg.clone())
}

/// Capture primary Windows display using native Win32 GDI (zero external binaries).
pub fn capture_primary_screen() -> Result<RgbaImage, String> {
    unsafe {
        let w = GetSystemMetrics(SM_CXSCREEN);
        let h = GetSystemMetrics(SM_CYSCREEN);
        if w <= 0 || h <= 0 {
            return Err("画面サイズを取得できませんでした".to_string());
        }

        let hdc_screen = GetDC(None);
        if hdc_screen.is_invalid() {
            return Err("GetDC に失敗しました".to_string());
        }
        let hdc_mem = CreateCompatibleDC(hdc_screen);
        let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
        let old = SelectObject(hdc_mem, hbm);

        let blt_ok = BitBlt(hdc_mem, 0, 0, w, h, hdc_screen, 0, 0, SRCCOPY);

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut bgra = vec![0u8; (w * h * 4) as usize];
        let lines = GetDIBits(
            hdc_mem,
            hbm,
            0,
            h as u32,
            Some(bgra.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        );

        SelectObject(hdc_mem, old);
        let _ = DeleteObject(hbm);
        let _ = DeleteDC(hdc_mem);
        ReleaseDC(None, hdc_screen);

        if blt_ok.is_err() || lines == 0 {
            return Err("画面キャプチャに失敗しました".to_string());
        }

        // BGRA -> RGBA
        for px in bgra.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        RgbaImage::from_raw(w as u32, h as u32, bgra)
            .ok_or_else(|| "RGBA 変換に失敗しました".to_string())
    }
}

pub fn rgba_to_jpeg_data_url(img: &RgbaImage, max_width: u32) -> Result<String, String> {
    let dyn_img = DynamicImage::ImageRgba8(img.clone());
    let resized = if img.width() > max_width {
        let nh = (img.height() as f64 * (max_width as f64 / img.width() as f64)) as u32;
        dyn_img.resize_exact(max_width, nh.max(1), FilterType::Triangle)
    } else {
        dyn_img
    };
    let mut buf = Cursor::new(Vec::new());
    resized
        .to_rgb8()
        .write_to(&mut buf, ImageFormat::Jpeg)
        .map_err(|e| e.to_string())?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(buf.into_inner());
    Ok(format!("data:image/jpeg;base64,{}", b64))
}

/// Native Windows WinRT Japanese OCR (uses built-in Windows JP OCR language pack, no model download).
pub fn winrt_ocr_rgba(img: &RgbaImage) -> Result<String, String> {
    let w = img.width() as i32;
    let h = img.height() as i32;
    if w <= 1 || h <= 1 {
        return Ok(String::new());
    }

    let engine = Language::CreateLanguage(&HSTRING::from("ja"))
        .ok()
        .and_then(|lang| OcrEngine::TryCreateFromLanguage(&lang).ok())
        .or_else(|| OcrEngine::TryCreateFromUserProfileLanguages().ok())
        .ok_or_else(|| "Windows OCR エンジンを初期化できませんでした（日本語言語パックを確認してください）".to_string())?;

    let writer = DataWriter::new().map_err(|e| e.to_string())?;
    writer.WriteBytes(img.as_raw()).map_err(|e| e.to_string())?;
    let ibuf = writer.DetachBuffer().map_err(|e| e.to_string())?;

    let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
        &ibuf,
        BitmapPixelFormat::Rgba8,
        w,
        h,
        BitmapAlphaMode::Premultiplied,
    )
    .map_err(|e| e.to_string())?;

    let result = engine
        .RecognizeAsync(&bitmap)
        .map_err(|e| e.to_string())?
        .get()
        .map_err(|e| e.to_string())?;

    Ok(result.Text().map(|s| s.to_string()).unwrap_or_default())
}

/// Classify row rarity (5=Gold, 4=Purple, 3=Blue) via HSV color distribution.
pub fn classify_row_rank_hsv(img: &RgbaImage) -> u8 {
    let mut gold = 0usize;
    let mut purple = 0usize;
    let total = (img.width() * img.height()).max(1) as f64;

    for p in img.pixels() {
        let r = p[0] as f64 / 255.0;
        let g = p[1] as f64 / 255.0;
        let b = p[2] as f64 / 255.0;
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        let delta = max - min;
        let sat = if max > 0.0 { delta / max } else { 0.0 };
        let val = max;
        if sat < 0.22 || val < 0.32 {
            continue;
        }
        let hue = if delta == 0.0 {
            0.0
        } else if (max - r).abs() < 1e-9 {
            60.0 * (((g - b) / delta).rem_euclid(6.0))
        } else if (max - g).abs() < 1e-9 {
            60.0 * (((b - r) / delta) + 2.0)
        } else {
            60.0 * (((r - g) / delta) + 4.0)
        };

        // Gold/Amber: 28..66 deg, high saturation
        if (28.0..=66.0).contains(&hue) && sat >= 0.30 && val >= 0.45 {
            gold += 1;
        }
        // Purple/Violet: 245..318 deg
        else if (245.0..=318.0).contains(&hue) && sat >= 0.22 && val >= 0.32 {
            purple += 1;
        }
    }

    if (gold as f64 / total) >= 0.035 {
        5
    } else if (purple as f64 / total) >= 0.035 {
        4
    } else {
        3
    }
}

#[derive(Debug, Clone)]
pub struct CatalogItem {
    pub name: String,
    pub rarity: u8,
}

/// Load official JP character + anima catalog from built-in CHARACTERS and synced gear_opt_data.json.
pub fn load_item_catalog() -> Vec<CatalogItem> {
    let mut items: Vec<CatalogItem> = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for c in CHARACTERS {
        if c.id == "protagonist" {
            continue;
        }
        if seen.insert(c.name.to_string()) {
            items.push(CatalogItem {
                name: c.name.to_string(),
                rarity: c.rarity,
            });
        }
    }

    let gear_path = wiki_dir().join("gear_opt_data.json");
    if let Ok(raw) = fs::read_to_string(gear_path) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(arr) = v.get("animas").and_then(|a| a.as_array()) {
                for a in arr {
                    if let Some(n) = a.get("n").and_then(|x| x.as_str()) {
                        let name = n.trim();
                        let rarity = a.get("r").and_then(|x| x.as_u64()).unwrap_or(3) as u8;
                        if !name.is_empty() && seen.insert(name.to_string()) {
                            items.push(CatalogItem {
                                name: name.to_string(),
                                rarity: rarity.clamp(3, 5),
                            });
                        }
                    }
                }
            }
        }
    }

    // Also load complete 77+ animas from promilia.ennead.cc sync (covers 闇に潜む者 etc.)
    let ennead_path = wiki_dir().join("ennead_data.json");
    if let Ok(raw) = fs::read_to_string(ennead_path) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(arr) = v.get("animas").and_then(|a| a.as_array()) {
                for a in arr {
                    if let Some(n) = a.get("name").and_then(|x| x.as_str()) {
                        let name = n.trim();
                        let rarity = a.get("stars").and_then(|x| x.as_u64()).unwrap_or(3) as u8;
                        if !name.is_empty() && seen.insert(name.to_string()) {
                            items.push(CatalogItem {
                                name: name.to_string(),
                                rarity: rarity.clamp(3, 5),
                            });
                        }
                    }
                }
            }
        }
    }

    // Longest names first so more specific names match before shorter substrings
    items.sort_by(|a, b| b.name.chars().count().cmp(&a.name.chars().count()));
    items
}

/// Normalize full-width digits/punctuation and remove spaces inserted by WinRT JP OCR between CJK chars.
pub fn compact_cjk_spaces(raw: &str) -> String {
    let normalized: String = raw
        .chars()
        .map(|c| match c {
            '０'..='９' => char::from_u32(c as u32 - '０' as u32 + '0' as u32).unwrap_or(c),
            'Ａ'..='Ｚ' => char::from_u32(c as u32 - 'Ａ' as u32 + 'A' as u32).unwrap_or(c),
            'ａ'..='ｚ' => char::from_u32(c as u32 - 'ａ' as u32 + 'a' as u32).unwrap_or(c),
            '：' => ':',
            '／' => '/',
            '－' | '―' | '‐' => '-',
            '（' => '(',
            '）' => ')',
            '　' => ' ',
            _ => c,
        })
        .collect();

    let chars: Vec<char> = normalized.chars().collect();
    let mut out = String::with_capacity(normalized.len());
    let is_ascii_alnum = |c: char| c.is_ascii_alphanumeric();

    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            // Collapse whitespace run; keep a single space ONLY if surrounded by ASCII alphanumeric/date chars
            let prev = out.chars().last();
            while i < chars.len() && chars[i].is_whitespace() {
                i += 1;
            }
            let next = chars.get(i).copied();
            if let (Some(p), Some(n)) = (prev, next) {
                if is_ascii_alnum(p) && is_ascii_alnum(n) {
                    out.push(' ');
                }
            }
            continue;
        }
        out.push(c);
        i += 1;
    }
    out.trim().to_string()
}

/// Extract and strictly validate a gacha timestamp (handles WinRT spaced digits like `2026-11-26 1 3 : 41`).
/// Returns `(normalized_ts, matched_raw_substring, total_matches_count)`.
pub fn extract_and_normalize_timestamp(text: &str) -> (Option<String>, Option<String>, usize) {
    // WinRT JP OCR frequently reads `-` as katakana `ー` (U+30FC), kanji `一`, en/em dash, or minus sign
    let re = Regex::new(
        r"(2\s*0\s*\d\s*\d\s*[/\-ー一—–−]\s*\d(?:\s*\d)?\s*[/\-ー一—–−]\s*\d(?:\s*\d)?\s+\d(?:\s*\d)?\s*[:：]\s*\d\s*\d(?:\s*[:：]\s*\d\s*\d)?)",
    )
    .unwrap();

    let matches: Vec<String> = re
        .captures_iter(text)
        .filter_map(|c| c.get(1).map(|m| m.as_str().to_string()))
        .collect();

    if matches.is_empty() {
        return (None, None, 0);
    }

    let raw_m = matches[0].clone();
    let date_time_re = Regex::new(
        r"^(\d(?:\s*\d){3})\s*[/\-ー一—–−]\s*(\d(?:\s*\d)?)\s*[/\-ー一—–−]\s*(\d(?:\s*\d)?)\s+(\d(?:\s*\d)?)\s*[:：]\s*(\d\s*\d)(?:\s*[:：]\s*(\d\s*\d))?$",
    )
    .unwrap();

    let strip_ws = |s: &str| -> String { s.chars().filter(|c| !c.is_whitespace()).collect() };

    if let Some(cap) = date_time_re.captures(&raw_m) {
        let y: i32 = strip_ws(&cap[1]).parse().unwrap_or(0);
        let mo: u32 = strip_ws(&cap[2]).parse().unwrap_or(0);
        let d: u32 = strip_ws(&cap[3]).parse().unwrap_or(0);
        let hh: u32 = strip_ws(&cap[4]).parse().unwrap_or(99);
        let mm: u32 = strip_ws(&cap[5]).parse().unwrap_or(99);
        let ss_opt: Option<u32> = cap.get(6).and_then(|m| strip_ws(m.as_str()).parse().ok());

        let now_year = Local::now().year();
        if y >= 2024
            && y <= now_year + 1
            && (1..=12).contains(&mo)
            && (1..=31).contains(&d)
            && hh <= 23
            && mm <= 59
            && ss_opt.map(|s| s <= 59).unwrap_or(true)
        {
            if let Some(nd) = NaiveDate::from_ymd_opt(y, mo, d) {
                let ss = ss_opt.unwrap_or(0);
                if let Some(ndt) = nd.and_hms_opt(hh, mm, ss) {
                    // Reject timestamps more than 2 days in the future (OCR misread)
                    let max_allowed = Local::now().naive_local() + chrono::Duration::days(2);
                    if ndt <= max_allowed {
                        let formatted = if let Some(s) = ss_opt {
                            format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", y, mo, d, hh, mm, s)
                        } else {
                            format!("{:04}-{:02}-{:02} {:02}:{:02}", y, mo, d, hh, mm)
                        };
                        return (Some(formatted), Some(raw_m), matches.len());
                    }
                }
            }
        }
    }

    (None, None, matches.len())
}

fn levenshtein_chars(a: &str, b: &str) -> usize {
    let av: Vec<char> = a.chars().collect();
    let bv: Vec<char> = b.chars().collect();
    let m = av.len();
    let n = bv.len();
    if m == 0 {
        return n;
    }
    if n == 0 {
        return m;
    }
    let mut prev: Vec<usize> = (0..=n).collect();
    let mut curr = vec![0usize; n + 1];
    for i in 1..=m {
        curr[0] = i;
        for j in 1..=n {
            let cost = if av[i - 1] == bv[j - 1] { 0 } else { 1 };
            curr[j] = (prev[j] + 1).min(curr[j - 1] + 1).min(prev[j - 1] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[n]
}

fn match_catalog_item(cleaned: &str, catalog: &[CatalogItem]) -> Option<(String, u8)> {
    if cleaned.is_empty() {
        return None;
    }
    // 1. Exact match
    for item in catalog {
        if cleaned == item.name {
            return Some((item.name.clone(), item.rarity));
        }
    }
    // 2. Substring match (catalog is sorted longest-first)
    for item in catalog {
        if item.name.chars().count() >= 2 && cleaned.contains(&item.name) {
            return Some((item.name.clone(), item.rarity));
        }
    }
    // 3. Fuzzy match (edit distance <= 1 for names with >= 3 chars, handles 1-char OCR typos)
    let clen = cleaned.chars().count();
    if clen >= 3 {
        let mut best: Option<(&CatalogItem, usize)> = None;
        for item in catalog {
            let ilen = item.name.chars().count();
            if ilen >= 3 && (clen as isize - ilen as isize).abs() <= 1 {
                let d = levenshtein_chars(cleaned, &item.name);
                if d <= 1 {
                    if best.map(|(_, bd)| d < bd).unwrap_or(true) {
                        best = Some((item, d));
                    }
                }
            }
        }
        if let Some((item, _)) = best {
            return Some((item.name.clone(), item.rarity));
        }
    }
    None
}

/// Parse a single OCR text line + HSV fallback rank into a verified `GachaRecord`.
/// Returns `Err(reason)` if the row is UI noise, header, misaligned multi-row, or lacks a valid timestamp.
pub fn parse_ocr_row(
    raw_text: &str,
    hsv_rank: u8,
    pool_id: &str,
    catalog: &[CatalogItem],
) -> Result<GachaRecord, String> {
    let compact = compact_cjk_spaces(raw_text);
    if compact.is_empty() {
        return Err("empty".to_string());
    }

    // Reject UI/header/disclaimer noise (including our own app's UI!)
    for bad in [
        "過去6ヶ月",
        "過去6か月",
        "提供確率",
        "是供確率",
        "反映には",
        "観測記録一覧",
        "觀測紀錄一覧",
        "自動めくり",
        "手動めくり",
        "全走査",
        "ガチャ履歴",
        "ページ送り",
        "座標を保存",
    ] {
        if compact.contains(bad) {
            return Err(format!("ui_noise:{}", bad));
        }
    }
    if compact.contains("種類") && compact.contains("名称") {
        return Err("table_header".to_string());
    }

    // Strictly require a valid timestamp
    let (ts_opt, raw_ts_opt, ts_count) = extract_and_normalize_timestamp(&compact);
    if ts_count >= 2 {
        return Err("multi_row_overlap".to_string());
    }
    let (ts, raw_ts) = match (ts_opt, raw_ts_opt) {
        (Some(t), Some(rt)) => (t, rt),
        _ => return Err("missing_or_invalid_timestamp".to_string()),
    };

    let star_re = Regex::new(r"\(?\s*[★☆]\s*([345])\s*\)?").unwrap();
    let mut explicit_rank: Option<u8> = None;
    if let Some(cap) = star_re.captures(&compact) {
        if let Ok(r) = cap[1].parse::<u8>() {
            explicit_rank = Some(r);
        }
    } else if compact.to_uppercase().contains("SSR") {
        explicit_rank = Some(5);
    } else if compact.to_uppercase().contains("SR") {
        explicit_rank = Some(4);
    }

    // Remove timestamp, star tags, item type labels, and banner names
    let mut name = compact.replace(&raw_ts, "");
    name = star_re.replace_all(&name, "").to_string();
    for noise in [
        "キャラクター",
        "キャラ",
        "アニマ",
        "ア二マ",
        "武器",
        "星具",
        "奇波",
        "キボ",
        "桃花の契り",
        "挑花の契り",
        "オ兆花の契り",
        "木兆花の契り",
        "兆花の契り",
        "恒常星結",
        "イベント星結",
        "旅立ち星結",
        "始源の観測",
        "恒序観測",
        "恒常観測",
        "星弦の観測",
        "絆心の観測",
        "限定キャラ",
    ] {
        name = name.replace(noise, "");
    }

    let cleaned_name = name
        .trim()
        .trim_matches(|c: char| {
            c.is_whitespace()
                || matches!(
                    c,
                    '-' | '|' | '・' | '·' | '(' | ')' | '（' | '）' | '[' | ']' | ':' | '/' | '.' | '、' | ','
                )
        })
        .to_string();

    if cleaned_name.is_empty()
        || cleaned_name.chars().all(|c| c.is_ascii_digit() || c.is_ascii_punctuation())
    {
        return Err("empty_name_after_clean".to_string());
    }

    // Match against official JP Character + Anima catalog for exact name & authoritative rarity
    let (final_name, final_rank) = if let Some((cat_name, cat_rarity)) = match_catalog_item(&cleaned_name, catalog) {
        (cat_name, cat_rarity)
    } else {
        (cleaned_name, explicit_rank.unwrap_or(hsv_rank).clamp(3, 5))
    };

    Ok(GachaRecord {
        id: String::new(),
        pool_id: pool_id.to_string(),
        name: final_name,
        rank: final_rank,
        is_up: false,
        time: ts,
        source: "winrt-ocr".to_string(),
    })
}

pub fn scan_history_image(img: &RgbaImage, roi: &RoiConfig, pool_id: &str) -> Result<Value, String> {
    let w = img.width() as f64;
    let h = img.height() as f64;
    let x1 = (roi.list_box.x * w).clamp(0.0, w - 1.0) as u32;
    let y1 = (roi.list_box.y * h).clamp(0.0, h - 1.0) as u32;
    let cw = (roi.list_box.w * w).clamp(1.0, w - x1 as f64) as u32;
    let ch = (roi.list_box.h * h).clamp(1.0, h - y1 as f64) as u32;

    let dyn_img = DynamicImage::ImageRgba8(img.clone());
    let list_crop = dyn_img.crop_imm(x1, y1, cw, ch);
    let rows_n = roi.rows_per_page.max(1) as u32;
    let row_h = (ch / rows_n).max(1);

    let catalog = load_item_catalog();
    let mut records: Vec<GachaRecord> = Vec::new();
    let mut skipped: usize = 0;
    let mut skipped_details: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    for i in 0..rows_n {
        let ry = i * row_h;
        let rh = if i == rows_n - 1 { ch.saturating_sub(ry).max(1) } else { row_h };
        let row_crop = list_crop.crop_imm(0, ry, cw, rh).to_rgba8();
        let hsv_rank = classify_row_rank_hsv(&row_crop);

        // Upscale 1.85x for crisp Japanese kanji/kana OCR
        let up = DynamicImage::ImageRgba8(row_crop)
            .resize_exact((cw as f64 * 1.85) as u32, (rh as f64 * 1.85) as u32, FilterType::CatmullRom)
            .to_rgba8();
        let text = winrt_ocr_rgba(&up)?.trim().to_string();
        if text.is_empty() {
            continue;
        }

        match parse_ocr_row(&text, hsv_rank, pool_id, &catalog) {
            Ok(rec) => records.push(rec),
            Err(reason) => {
                skipped += 1;
                skipped_details.push(format!("row{}: [{}] raw={}", i + 1, reason, text));
                if reason == "multi_row_overlap" {
                    warnings.push(format!("第 {} 列偵測到多筆時間戳（請微調藍框高度與每頁行數）", i + 1));
                }
            }
        }
    }

    // Timeline sanity check within the page: gacha history is newest-first (row 0 >= row 1 >= ...)
    if records.len() >= 2 {
        let parse_dt = |s: &str| -> Option<NaiveDateTime> {
            NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S")
                .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M"))
                .ok()
        };
        for pair in records.windows(2) {
            if let (Some(t_top), Some(t_bot)) = (parse_dt(&pair[0].time), parse_dt(&pair[1].time)) {
                if t_bot > t_top + chrono::Duration::minutes(2) {
                    warnings.push(format!(
                        "時間線異常：{} ({}) 晚於上方 {} ({})",
                        pair[1].name, pair[1].time, pair[0].name, pair[0].time
                    ));
                }
            }
        }
    }

    // Page number OCR (parse e.g. "1/11")
    let px1 = (roi.page_box.x * w).clamp(0.0, w - 1.0) as u32;
    let py1 = (roi.page_box.y * h).clamp(0.0, h - 1.0) as u32;
    let pw = (roi.page_box.w * w).clamp(1.0, w - px1 as f64) as u32;
    let ph = (roi.page_box.h * h).clamp(1.0, h - py1 as f64) as u32;
    let pcrop = dyn_img
        .crop_imm(px1, py1, pw, ph)
        .resize_exact(pw * 2, ph * 2, FilterType::CatmullRom)
        .to_rgba8();
    let page_text = winrt_ocr_rgba(&pcrop).unwrap_or_default().trim().to_string();
    let page_re = Regex::new(r"(\d+)\s*/\s*(\d+)").unwrap();
    let (page_cur, page_total) = page_re
        .captures(&page_text)
        .map(|c| (c[1].parse::<usize>().ok(), c[2].parse::<usize>().ok()))
        .unwrap_or((None, None));

    let (detected_uid, uid_text) = scan_uid_from_image(img, roi);

    Ok(json!({
        "records": records,
        "skipped": skipped,
        "skipped_details": skipped_details,
        "warnings": warnings,
        "page_text": page_text,
        "page_cur": page_cur,
        "page_total": page_total,
        "detected_uid": detected_uid,
        "uid_text": uid_text,
    }))
}

pub fn scan_uid_from_image(img: &RgbaImage, roi: &RoiConfig) -> (Option<String>, String) {
    let w = img.width() as f64;
    let h = img.height() as f64;
    if roi.uid_box.w <= 0.005 || roi.uid_box.h <= 0.005 {
        return (None, String::new());
    }
    let ux1 = (roi.uid_box.x * w).clamp(0.0, w - 1.0) as u32;
    let uy1 = (roi.uid_box.y * h).clamp(0.0, h - 1.0) as u32;
    let uw = (roi.uid_box.w * w).clamp(1.0, w - ux1 as f64) as u32;
    let uh = (roi.uid_box.h * h).clamp(1.0, h - uy1 as f64) as u32;
    let dyn_img = DynamicImage::ImageRgba8(img.clone());
    let ucrop = dyn_img
        .crop_imm(ux1, uy1, uw, uh)
        .resize_exact(((uw as f64) * 2.5) as u32, ((uh as f64) * 2.5) as u32, FilterType::CatmullRom)
        .to_rgba8();
    let raw = winrt_ocr_rgba(&ucrop).unwrap_or_default().trim().to_string();
    if raw.is_empty() {
        return (None, raw);
    }
    let uid = extract_uid_digits(&raw);
    (uid, raw)
}

fn extract_uid_digits(raw: &str) -> Option<String> {
    // Normalize common OCR digit confusions in UID region
    let uid_lbl_re = Regex::new(r"(?i)(?:UID|ID)\s*[:：\-]?\s*([0-9OoIl|]{6,14})").ok()?;
    let normalize = |s: &str| -> String {
        s.chars()
            .filter_map(|c| match c {
                '0'..='9' => Some(c),
                'O' | 'o' => Some('0'),
                'I' | 'l' | '|' => Some('1'),
                _ => None,
            })
            .collect()
    };
    if let Some(cap) = uid_lbl_re.captures(raw) {
        let digits = normalize(&cap[1]);
        if digits.len() >= 6 && digits.len() <= 14 {
            return Some(format!("JP-{}", digits));
        }
    }
    // Fallback: longest standalone 7-13 digit sequence
    let num_re = Regex::new(r"([0-9OoIl]{7,13})").ok()?;
    let mut best: Option<String> = None;
    for cap in num_re.captures_iter(raw) {
        let digits = normalize(&cap[1]);
        if digits.len() >= 7 && digits.len() <= 13 {
            if best.as_ref().map(|b| digits.len() > b.len()).unwrap_or(true) {
                best = Some(digits);
            }
        }
    }
    best.map(|d| format!("JP-{}", d))
}

fn click_left_at(x: i32, y: i32) {
    unsafe {
        let _ = SetCursorPos(x, y);
        thread::sleep(Duration::from_millis(60));
        let inputs = [
            INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 {
                    mi: MOUSEINPUT { dwFlags: MOUSEEVENTF_LEFTDOWN, ..Default::default() },
                },
            },
            INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 {
                    mi: MOUSEINPUT { dwFlags: MOUSEEVENTF_LEFTUP, ..Default::default() },
                },
            },
        ];
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[derive(Clone)]
pub struct CaptureController {
    running: Arc<AtomicBool>,
    stop_flag: Arc<AtomicBool>,
    logs: Arc<Mutex<Vec<String>>>,
    detected_uid: Arc<Mutex<Option<String>>>,
}

impl CaptureController {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            stop_flag: Arc::new(AtomicBool::new(false)),
            logs: Arc::new(Mutex::new(Vec::new())),
            detected_uid: Arc::new(Mutex::new(None)),
        }
    }

    pub fn log(&self, msg: impl Into<String>) {
        let ts = chrono::Local::now().format("%H:%M:%S");
        if let Ok(mut guard) = self.logs.lock() {
            guard.push(format!("[{}] {}", ts, msg.into()));
            if guard.len() > 80 {
                let drain = guard.len() - 80;
                guard.drain(0..drain);
            }
        }
    }

    pub fn status(&self) -> Value {
        let logs = self.logs.lock().map(|g| g.clone()).unwrap_or_default();
        let detected_uid = self.detected_uid.lock().ok().and_then(|g| g.clone());
        json!({
            "running": self.running.load(Ordering::SeqCst),
            "logs": logs,
            "detected_uid": detected_uid,
        })
    }

    pub fn stop(&self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        self.running.store(false, Ordering::SeqCst);
        self.log("スキャンを停止しました。");
    }

    pub fn start_auto<F>(
        &self,
        roi: RoiConfig,
        pool_id: String,
        max_pages: usize,
        stop_on_caught_up: bool,
        watch_only: bool,
        auto_uid: bool,
        on_records: F,
    ) where
        F: Fn(Option<String>, Vec<GachaRecord>) -> usize + Send + 'static,
    {
        if self.running.swap(true, Ordering::SeqCst) {
            return;
        }
        self.stop_flag.store(false, Ordering::SeqCst);
        if let Ok(mut g) = self.detected_uid.lock() {
            *g = None;
        }
        let ctrl = self.clone();

        if watch_only {
            ctrl.log(format!(
                "【手動めくり常時監視モード】開始（対象: {}）。ゲーム側でページをめくるたびに自動保存します。停止ボタンを押すまで継続します✦",
                pool_id
            ));
        } else {
            ctrl.log(format!(
                "【自動ページ送りモード】開始（対象: {}、上限 {} ページ、補完即停止={}）。3秒以内にゲーム画面を最前面にしてください…",
                pool_id,
                max_pages,
                if stop_on_caught_up { "ON" } else { "OFF" }
            ));
        }

        thread::spawn(move || {
            if !watch_only {
                for s in (1..=3).rev() {
                    if ctrl.stop_flag.load(Ordering::SeqCst) {
                        ctrl.running.store(false, Ordering::SeqCst);
                        return;
                    }
                    ctrl.log(format!("開始まで {} 秒…", s));
                    thread::sleep(Duration::from_secs(1));
                }
            }

            let mut prev_sig = String::new();
            let mut same_streak = 0usize;
            let mut caught_up_streak = 0usize;
            let mut scanned_pages = 0usize;
            let mut locked_uid: Option<String> = None;
            let delay_ms = (roi.click_delay_sec.clamp(0.3, 5.0) * 1000.0) as u64;

            loop {
                if ctrl.stop_flag.load(Ordering::SeqCst) {
                    break;
                }
                if !watch_only && scanned_pages >= max_pages {
                    ctrl.log(format!("最大ページ数（{}）に到達したため終了します。", max_pages));
                    break;
                }

                match capture_primary_screen() {
                    Ok(frame) => {
                        let (w, h) = frame.dimensions();
                        match scan_history_image(&frame, &roi, &pool_id) {
                            Ok(res) => {
                                let recs: Vec<GachaRecord> = serde_json::from_value(res["records"].clone()).unwrap_or_default();
                                let skipped = res["skipped"].as_u64().unwrap_or(0) as usize;
                                let page_txt = res["page_text"].as_str().unwrap_or("");
                                let page_cur = res["page_cur"].as_u64().map(|v| v as usize);
                                let page_total = res["page_total"].as_u64().map(|v| v as usize);

                                if auto_uid && locked_uid.is_none() {
                                    if let Some(uid_str) = res["detected_uid"].as_str() {
                                        if !uid_str.is_empty() {
                                            locked_uid = Some(uid_str.to_string());
                                            if let Ok(mut g) = ctrl.detected_uid.lock() {
                                                *g = Some(uid_str.to_string());
                                            }
                                            ctrl.log(format!("🆔 識別到畫面 UID：{}（本次採集將自動存檔至該帳號）✦", uid_str));
                                        }
                                    }
                                }

                                if recs.is_empty() {
                                    if watch_only {
                                        thread::sleep(Duration::from_millis(650));
                                        continue;
                                    }
                                    same_streak += 1;
                                    if same_streak >= 3 {
                                        ctrl.log("有效抽卡列（含正確時間戳）連續 3 次未檢出，自動停止。請確認遊戲抽卡紀錄視窗在最前景且藍框對齊。");
                                        break;
                                    }
                                    thread::sleep(Duration::from_millis(600));
                                    continue;
                                }

                                let sig = format!(
                                    "p={}|{}",
                                    page_cur.map(|v| v.to_string()).unwrap_or_default(),
                                    recs.iter()
                                        .map(|r| format!("{}:{}:{}", r.name, r.rank, r.time))
                                        .collect::<Vec<_>>()
                                        .join("|")
                                );

                                if sig == prev_sig {
                                    if watch_only {
                                        thread::sleep(Duration::from_millis(550));
                                        continue;
                                    }
                                    same_streak += 1;
                                    if same_streak >= 3 {
                                        ctrl.log("3回連続でページが進みませんでした（最終ページ到達、または黄点座標ズレ／管理者権限不足の可能性）。終了します。");
                                        break;
                                    }
                                    ctrl.log(format!("ページ未変化のため再クリック試行中… ({}/3)", same_streak));
                                    let nx = (roi.next_btn.x * w as f64) as i32;
                                    let ny = (roi.next_btn.y * h as f64) as i32;
                                    click_left_at(nx, ny);
                                    thread::sleep(Duration::from_millis(delay_ms));
                                    continue;
                                }

                                same_streak = 0;
                                prev_sig = sig;
                                scanned_pages += 1;

                                // Reverse page rows so oldest-on-page is pushed first (chronological order)
                                let mut ordered = recs.clone();
                                ordered.reverse();
                                let added = on_records(locked_uid.clone(), ordered);
                                ctrl.log(format!(
                                    "第 {} 頁完成：有效 {} 筆（新增 {} 筆／過濾雜訊 {} 筆） {}",
                                    scanned_pages, recs.len(), added, skipped, page_txt
                                ));
                                if let Some(warns) = res["warnings"].as_array() {
                                    for wmsg in warns {
                                        if let Some(s) = wmsg.as_str() {
                                            ctrl.log(format!("⚠️ {}", s));
                                        }
                                    }
                                }

                                if stop_on_caught_up && added == 0 {
                                    caught_up_streak += 1;
                                    if caught_up_streak >= 2 {
                                        ctrl.log("既存記録に追いつきました（補完完了）！自動で停止します✦");
                                        break;
                                    }
                                } else {
                                    caught_up_streak = 0;
                                }

                                if !watch_only {
                                    if let (Some(cur), Some(tot)) = (page_cur, page_total) {
                                        if tot > 0 && cur >= tot {
                                            ctrl.log(format!("最終ページ（{}/{}）に到達しました！完了✦", cur, tot));
                                            break;
                                        }
                                    }
                                    let nx = (roi.next_btn.x * w as f64) as i32;
                                    let ny = (roi.next_btn.y * h as f64) as i32;
                                    click_left_at(nx, ny);
                                    thread::sleep(Duration::from_millis(delay_ms));
                                } else {
                                    thread::sleep(Duration::from_millis(550));
                                }
                            }
                            Err(e) => {
                                ctrl.log(format!("OCR エラー: {}", e));
                                if watch_only {
                                    thread::sleep(Duration::from_millis(1000));
                                } else {
                                    break;
                                }
                            }
                        }
                    }
                    Err(e) => {
                        ctrl.log(format!("キャプチャエラー: {}", e));
                        break;
                    }
                }
            }
            ctrl.log("採集セッションを終了しました✦");
            ctrl.running.store(false, Ordering::SeqCst);
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_real_world_ocr_rows() {
        let catalog = vec![
            CatalogItem { name: "塗山小玉".to_string(), rarity: 5 },
            CatalogItem { name: "ルビーナ".to_string(), rarity: 5 },
            CatalogItem { name: "暗星花".to_string(), rarity: 3 },
            CatalogItem { name: "狼魂のトーテム".to_string(), rarity: 3 },
        ];

        // 1. Spaced-out timestamp + spaced JP chars + banner name
        let r1 = parse_ocr_row(
            "キ ャ ラ ・ ・ 塗 山 小 玉 桃 花 の 契 り 2026-11-26 1 3 : 41",
            3,
            "character_event",
            &catalog,
        )
        .expect("should parse kodama");
        assert_eq!(r1.name, "塗山小玉");
        assert_eq!(r1.rank, 5); // Verified from catalog even if HSV guessed 3!
        assert_eq!(r1.time, "2026-11-26 13:41");

        // 2. With and without 'ア ニ マ' prefix must produce IDENTICAL name + time
        let r2a = parse_ocr_row(
            "ア ニ マ 闇 に 潜 む 者 桃 花 の 契 り 2026-11-26 13:40",
            4,
            "character_event",
            &catalog,
        )
        .expect("should parse r2a");
        let r2b = parse_ocr_row(
            "闇 に 潜 む 者 桃 花 の 契 り 2026-11-26 13:40",
            4,
            "character_event",
            &catalog,
        )
        .expect("should parse r2b");
        assert_eq!(r2a.name, "闇に潜む者");
        assert_eq!(r2a.name, r2b.name);
        assert_eq!(r2a.time, r2b.time);

        // 3. Fuzzy 1-char OCR typo correction (ルビィナ -> ルビーナ, rank 5)
        let r3 = parse_ocr_row(
            "キ ャ ラ ル ビ ィ ナ 桃 花 の 契 り 2026-11-26 13:41",
            4,
            "character_event",
            &catalog,
        )
        .expect("should fuzzy-match rubina");
        assert_eq!(r3.name, "ルビーナ");
        assert_eq!(r3.rank, 5);

        // 4. App UI / header / no-timestamp rows MUST be rejected
        assert!(parse_ocr_row(
            "ま で 全 走 査 ) ー 觀 測 紀 録 ー 覽 自 動 め く り 採 集",
            5,
            "character_event",
            &catalog
        )
        .is_err());
        assert!(parse_ocr_row(
            "是 供 確 率 詳 細 本 ペ ー ジ で は 過 去 6 ヶ 月 分 の ガ チ ャ 履 歴",
            3,
            "character_event",
            &catalog
        )
        .is_err());
        assert!(parse_ocr_row(
            "2026-11-29 21 : 35 2026-11-29 21 : 35 ア ニ マ 恒 序 観 測",
            3,
            "character_event",
            &catalog
        )
        .is_err());
    }
}
