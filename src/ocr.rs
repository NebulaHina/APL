use base64::Engine as _;
use image::{imageops::FilterType, DynamicImage, ImageFormat, RgbaImage};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::Cursor;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex, OnceLock,
};
use std::thread;
use std::time::Duration;

use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::DataWriter;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_ABSOLUTE,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEINPUT, VK_F8,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, SetCursorPos, SM_CXSCREEN, SM_CYSCREEN, SW_SHOWNORMAL,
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
    RelBox { x: 0.020, y: 0.955, w: 0.138, h: 0.042 }
}

fn default_pool_box() -> RelBox {
    RelBox { x: 0.135, y: 0.348, w: 0.112, h: 0.292 }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoiConfig {
    pub list_box: RelBox,
    pub page_box: RelBox,
    #[serde(default = "default_uid_box")]
    pub uid_box: RelBox,
    #[serde(default = "default_pool_box")]
    pub pool_box: RelBox,
    pub next_btn: RelPoint,
    pub rows_per_page: usize,
    pub click_delay_sec: f64,
}

impl Default for RoiConfig {
    fn default() -> Self {
        Self {
            // Calibrated for Azur Promilia 16:9 history modal (5 rows inside table)
            list_box: RelBox { x: 0.254, y: 0.413, w: 0.586, h: 0.247 },
            page_box: RelBox { x: 0.512, y: 0.691, w: 0.072, h: 0.059 },
            uid_box: default_uid_box(),
            pool_box: default_pool_box(),
            next_btn: RelPoint { x: 0.834, y: 0.717 },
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

/// Check whether the current process is running with Administrator (elevated) privileges.
pub fn is_elevated_admin() -> bool {
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut ret_len = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut _ as *mut _),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

/// Relaunch the current executable with UAC elevation ("runas").
pub fn relaunch_as_admin() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_str = exe.to_string_lossy().to_string();
    let dir_str = exe
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let verb = HSTRING::from("runas");
    let file = HSTRING::from(exe_str);
    let dir = HSTRING::from(dir_str);
    unsafe {
        let res = ShellExecuteW(None, &verb, &file, None, &dir, SW_SHOWNORMAL);
        if (res.0 as isize) <= 32 {
            return Err("UAC 提權啟動被取消或失敗".to_string());
        }
    }
    Ok(())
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

/// Native Windows WinRT OCR with configurable preferred language tags.
pub fn winrt_ocr_rgba_langs(img: &RgbaImage, preferred_langs: &[&str]) -> Result<String, String> {
    let w = img.width() as i32;
    let h = img.height() as i32;
    if w <= 1 || h <= 1 {
        return Ok(String::new());
    }

    let mut engine_opt = None;
    for tag in preferred_langs {
        if let Ok(lang) = Language::CreateLanguage(&HSTRING::from(*tag)) {
            if let Ok(eng) = OcrEngine::TryCreateFromLanguage(&lang) {
                engine_opt = Some(eng);
                break;
            }
        }
    }
    let engine = engine_opt
        .or_else(|| OcrEngine::TryCreateFromUserProfileLanguages().ok())
        .ok_or_else(|| "Windows OCR エンジンを初期化できませんでした（言語パックを確認してください）".to_string())?;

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

/// Native Windows WinRT Japanese OCR (uses built-in Windows JP OCR language pack, no model download).
pub fn winrt_ocr_rgba(img: &RgbaImage) -> Result<String, String> {
    winrt_ocr_rgba_langs(img, &["ja", "zh-Hant", "zh-Hans", "en-US"])
}

/// Native Windows WinRT Digit/ASCII OCR (prefers en-US so small `/` & numbers never hallucinate kanji/kana).
pub fn winrt_ocr_digits_rgba(img: &RgbaImage) -> Result<String, String> {
    winrt_ocr_rgba_langs(img, &["en-US", "en", "ja"])
}

/// Normalize small/faint digits (like light-gray "/20" next to dark "1") to crisp uniform black-on-white at optimal OCR height (~110px).
pub fn preprocess_small_digits(crop: &RgbaImage, target_h: u32, pad: u32) -> RgbaImage {
    let ch = crop.height().max(1);
    let cw = crop.width().max(1);
    let scale = (target_h as f64 / ch as f64).clamp(1.0, 4.0);
    let up = DynamicImage::ImageRgba8(crop.clone())
        .resize_exact(
            (cw as f64 * scale).round().max(1.0) as u32,
            (ch as f64 * scale).round().max(1.0) as u32,
            FilterType::CatmullRom,
        )
        .to_rgba8();

    let (uw, uh) = up.dimensions();
    let mut hist = [0usize; 256];
    let mut sum_l = 0.0_f64;
    let total = (uw * uh).max(1);

    for p in up.pixels() {
        let l = (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64)
            .round()
            .clamp(0.0, 255.0) as usize;
        hist[l] += 1;
        sum_l += l as f64;
    }
    let mean_l = sum_l / total as f64;
    let invert = mean_l < 118.0; // white text on dark background

    // Estimate background luminance via 85th percentile (light bg) or 15th percentile (dark bg)
    let target_rank = if invert {
        (total as f64 * 0.15) as usize
    } else {
        (total as f64 * 0.85) as usize
    };
    let mut acc = 0usize;
    let mut bg_luma = if invert { 30.0 } else { 240.0 };
    for (v, &cnt) in hist.iter().enumerate() {
        acc += cnt;
        if acc >= target_rank {
            bg_luma = v as f64;
            break;
        }
    }

    let mut out = RgbaImage::from_pixel(uw + pad * 2, uh + pad * 2, image::Rgba([255, 255, 255, 255]));
    for y in 0..uh {
        for x in 0..uw {
            let p = up.get_pixel(x, y);
            let l = 0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64;
            // Distance from background: BOTH dark "16" (diff~190) and faint gray "/19" (diff~55..100) map to crisp black!
            let diff = if invert { l - bg_luma } else { bg_luma - l };
            let ink = ((diff - 18.0) / 34.0).clamp(0.0, 1.0);
            let v = ((1.0 - ink) * 255.0).round().clamp(0.0, 255.0) as u8;
            out.put_pixel(x + pad, y + pad, image::Rgba([v, v, v, 255]));
        }
    }
    out
}

/// Gently thicken dark ink strokes (3x3 min-filter) so ultra-thin single digits like "1"
/// and faint "/" separators become bold enough for WinRT OCR's line detector.
fn bolden_dark_ink(img: &RgbaImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    if w < 3 || h < 3 {
        return img.clone();
    }
    let mut out = img.clone();
    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            let mut min_v = 255u8;
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    let v = img.get_pixel((x as i32 + dx) as u32, (y as i32 + dy) as u32)[0];
                    if v < min_v {
                        min_v = v;
                    }
                }
            }
            // Blend 70% dilated + 30% original to thicken without merging adjacent digits
            let orig = img.get_pixel(x, y)[0] as f64;
            let blended = (min_v as f64 * 0.72 + orig * 0.28).round().clamp(0.0, 255.0) as u8;
            out.put_pixel(x, y, image::Rgba([blended, blended, blended, 255]));
        }
    }
    out
}

/// Parse page numbers such as "1/20", "16 / 19", "1|20", or space-separated "16 19" after normalizing OCR lookalikes.
pub fn parse_page_numbers(raw: &str) -> (Option<usize>, Option<usize>, String) {
    // First convert fullwidth digits/slashes while preserving `|`/`l`/`I` between digits as `/`
    let pre: String = raw
        .chars()
        .map(|c| match c {
            '０'..='９' => char::from_u32(c as u32 - '０' as u32 + '0' as u32).unwrap_or(c),
            '／' | '\\' | '⁄' | '÷' => '/',
            'O' | 'o' | 'D' | 'Q' => '0',
            'S' | 's' => '5',
            'Z' | 'z' => '2',
            'B' => '8',
            _ => c,
        })
        .collect();

    // Handle `1|20`, `2l20`, `3I20`, `1-20` where `/` was misread as vertical bar or I/l between digits
    static SEP_RE: OnceLock<Regex> = OnceLock::new();
    let sep_re = SEP_RE.get_or_init(|| Regex::new(r"([0-9Il|!]{1,3})\s*[/|\\\-:：]\s*(\d{1,3})").unwrap());
    if let Some(cap) = sep_re.captures(&pre) {
        let left_clean: String = cap[1]
            .chars()
            .map(|c| match c {
                'I' | 'l' | '|' | '!' => '1',
                _ => c,
            })
            .collect();
        if let (Ok(cur), Ok(tot)) = (left_clean.parse::<usize>(), cap[2].parse::<usize>()) {
            if cur >= 1 && tot >= 1 && tot <= 999 && cur <= tot + 2 {
                return (Some(cur), Some(tot), format!("{}/{}", cur, tot));
            }
        }
    }

    let cleaned: String = pre
        .chars()
        .map(|c| match c {
            'I' | 'l' | '|' | '!' => '1',
            _ => c,
        })
        .collect();

    static SLASH_RE: OnceLock<Regex> = OnceLock::new();
    let slash_re = SLASH_RE.get_or_init(|| Regex::new(r"(\d{1,3})\s*/\s*(\d{1,3})").unwrap());
    if let Some(cap) = slash_re.captures(&cleaned) {
        if let (Ok(cur), Ok(tot)) = (cap[1].parse::<usize>(), cap[2].parse::<usize>()) {
            if cur >= 1 && tot >= 1 && tot <= 999 {
                return (Some(cur), Some(tot), format!("{}/{}", cur, tot));
            }
        }
    }

    // Fallback when thin `/` is dropped by OCR (e.g. "1 20" or "16 19")
    static PAIR_RE: OnceLock<Regex> = OnceLock::new();
    let pair_re = PAIR_RE.get_or_init(|| Regex::new(r"(\d{1,3})\s+(\d{1,3})").unwrap());
    if let Some(cap) = pair_re.captures(&cleaned) {
        if let (Ok(cur), Ok(tot)) = (cap[1].parse::<usize>(), cap[2].parse::<usize>()) {
            if cur >= 1 && tot >= cur && tot <= 999 {
                return (Some(cur), Some(tot), format!("{}/{}", cur, tot));
            }
        }
    }

    // Partial fallback: `/20` when single-digit current page was dropped, still recover total pages!
    static TOT_ONLY_RE: OnceLock<Regex> = OnceLock::new();
    let tot_only_re = TOT_ONLY_RE.get_or_init(|| Regex::new(r"/\s*(\d{1,3})").unwrap());
    if let Some(cap) = tot_only_re.captures(&cleaned) {
        if let Ok(tot) = cap[1].parse::<usize>() {
            if tot >= 1 && tot <= 999 {
                return (None, Some(tot), format!("?/{}", tot));
            }
        }
    }

    (None, None, raw.trim().to_string())
}

/// Multi-pass page-number OCR tuned so thin single-digit pages ("1/20".."9/20") are detected reliably.
fn scan_page_number_robust(pcrop_raw: &RgbaImage) -> (Option<usize>, Option<usize>, String) {
    let mut best_cur: Option<usize> = None;
    let mut best_tot: Option<usize> = None;
    let mut best_txt = String::new();

    // Pass 1: Crisp 130px high-contrast + generous white padding (en-US digits)
    let p1 = preprocess_small_digits(pcrop_raw, 130, 36);
    let r1 = winrt_ocr_digits_rgba(&p1).unwrap_or_default();
    let (c1, t1, txt1) = parse_page_numbers(&r1);
    if c1.is_some() && t1.is_some() {
        return (c1, t1, txt1);
    }
    if t1.is_some() {
        best_cur = c1;
        best_tot = t1;
        best_txt = txt1;
    } else if !txt1.is_empty() {
        best_txt = txt1;
    }

    // Pass 2: Boldened strokes at 150px + 42px padding (fixes thin "1" & faint "/" on pages 1-9)
    let p2 = bolden_dark_ink(&preprocess_small_digits(pcrop_raw, 150, 42));
    let r2 = winrt_ocr_digits_rgba(&p2).unwrap_or_default();
    let (c2, t2, txt2) = parse_page_numbers(&r2);
    if c2.is_some() && t2.is_some() {
        return (c2, t2, txt2);
    }
    if t2.is_some() && best_tot.is_none() {
        best_cur = c2;
        best_tot = t2;
        best_txt = txt2;
    }

    // Pass 3: Japanese WinRT engine on the boldened image (often more sensitive to short 3-4 char tokens like "1/20")
    let r3 = winrt_ocr_rgba_langs(&p2, &["ja", "en-US"]).unwrap_or_default();
    let (c3, t3, txt3) = parse_page_numbers(&r3);
    if c3.is_some() && t3.is_some() {
        return (c3, t3, txt3);
    }
    if t3.is_some() && best_tot.is_none() {
        best_cur = c3;
        best_tot = t3;
        best_txt = txt3;
    }

    // Pass 4: Tall 180px non-boldened fallback
    let p4 = preprocess_small_digits(pcrop_raw, 180, 44);
    let r4 = winrt_ocr_digits_rgba(&p4).unwrap_or_default();
    let (c4, t4, txt4) = parse_page_numbers(&r4);
    if c4.is_some() && t4.is_some() {
        return (c4, t4, txt4);
    }
    if t4.is_some() && best_tot.is_none() {
        best_cur = c4;
        best_tot = t4;
        best_txt = txt4;
    } else if best_txt.is_empty() && !txt4.is_empty() {
        best_txt = txt4;
    }

    (best_cur, best_tot, best_txt)
}

/// Detect the currently selected gacha pool from the left sidebar tabs in the history modal.
/// Uses dark-pill luminance detection across the 5 tab bands + inverted OCR keyword verification.
pub fn detect_pool_from_image(img: &RgbaImage, roi: &RoiConfig) -> (Option<&'static str>, String) {
    let w = img.width() as f64;
    let h = img.height() as f64;
    if roi.pool_box.w <= 0.01 || roi.pool_box.h <= 0.02 {
        return (None, String::new());
    }
    let px1 = (roi.pool_box.x * w).clamp(0.0, w - 1.0) as u32;
    let py1 = (roi.pool_box.y * h).clamp(0.0, h - 1.0) as u32;
    let pw = (roi.pool_box.w * w).clamp(1.0, w - px1 as f64) as u32;
    let ph = (roi.pool_box.h * h).clamp(5.0, h - py1 as f64) as u32;

    let dyn_img = DynamicImage::ImageRgba8(img.clone());
    let crop = dyn_img.crop_imm(px1, py1, pw, ph).to_rgba8();

    const SLOTS: usize = 5;
    let band_h = (ph / SLOTS as u32).max(1);
    let mut ratios = [0.0_f64; SLOTS];

    for i in 0..SLOTS {
        let y0 = i as u32 * band_h;
        let y1 = if i == SLOTS - 1 { ph } else { ((i as u32 + 1) * band_h).min(ph) };
        let mut dark = 0usize;
        let mut total = 0usize;
        for y in y0..y1 {
            for x in 0..pw {
                let p = crop.get_pixel(x, y);
                let luma = 0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64;
                if luma < 120.0 {
                    dark += 1;
                }
                total += 1;
            }
        }
        ratios[i] = dark as f64 / total.max(1) as f64;
    }

    let mut best_idx = 0usize;
    let mut best_val = -1.0_f64;
    let mut second_val = -1.0_f64;
    for (i, &r) in ratios.iter().enumerate() {
        if r > best_val {
            second_val = best_val;
            best_val = r;
            best_idx = i;
        } else if r > second_val {
            second_val = r;
        }
    }

    // Require a clear dark active pill so we don't misfire outside the history modal
    if best_val < 0.22 || best_val < second_val + 0.08 {
        return (None, String::new());
    }

    // Try inverted OCR on the active pill band to confirm exact tab name (handles 4-tab layout when beginner pool is finished)
    let y0 = best_idx as u32 * band_h;
    let bh = if best_idx == SLOTS - 1 { ph.saturating_sub(y0).max(1) } else { band_h };
    let band_crop = DynamicImage::ImageRgba8(crop).crop_imm(0, y0, pw, bh).to_rgba8();
    let prep = preprocess_small_digits(&band_crop, 96, 14);
    if let Ok(raw_tab) = winrt_ocr_rgba(&prep) {
        let comp = compact_cjk_spaces(&raw_tab);
        if comp.contains("星弦") || comp.contains("限定") {
            return (Some("character_event"), "星弦の観測".to_string());
        }
        if comp.contains("絆心") || comp.contains("绊心") || comp.contains("絆") || comp.contains("靈子") {
            return (Some("weapon_event"), "絆心の観測".to_string());
        }
        if comp.contains("始源") || comp.contains("初心") || comp.contains("新手") {
            return (Some("beginner"), "始源の観測".to_string());
        }
        if comp.contains("恒常") || comp.contains("恆常") || comp.contains("常駐") {
            return (Some("standard"), "恒常観測".to_string());
        }
        if comp.contains("恒序") || comp.contains("恆序") {
            return (Some("standard"), "恒序観測".to_string());
        }
    }

    // Fallback to exact 5-slot order on the left sidebar
    match best_idx {
        0 => (Some("character_event"), "星弦の観測".to_string()),
        1 => (Some("weapon_event"), "絆心の観測".to_string()),
        2 => (Some("beginner"), "始源の観測".to_string()),
        3 => (Some("standard"), "恒常観測".to_string()),
        _ => (Some("standard"), "恒序観測".to_string()),
    }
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

    // Also load complete 77+ animas and synced characters from promilia.ennead.cc sync
    let ennead_path = wiki_dir().join("ennead_data.json");
    if let Ok(raw) = fs::read_to_string(ennead_path) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(arr) = v.get("characters").and_then(|a| a.as_array()) {
                for c in arr {
                    if let Some(n) = c.get("name").and_then(|x| x.as_str()) {
                        let name = n.trim();
                        let rarity = c.get("rarity").or_else(|| c.get("stars")).and_then(|x| x.as_u64()).unwrap_or(5) as u8;
                        if !name.is_empty() && name != "星臨者" && seen.insert(name.to_string()) {
                            items.push(CatalogItem {
                                name: name.to_string(),
                                rarity: rarity.clamp(4, 5),
                            });
                        }
                    }
                }
            }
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
    static TS_RE: OnceLock<Regex> = OnceLock::new();
    let re = TS_RE.get_or_init(|| {
        Regex::new(
            r"(2\s*0\s*\d\s*\d\s*[/\-ー一—–−]\s*\d(?:\s*\d)?\s*[/\-ー一—–−]\s*\d(?:\s*\d)?\s+\d(?:\s*\d)?\s*[:：]\s*\d\s*\d(?:\s*[:：]\s*\d\s*\d)?)",
        )
        .unwrap()
    });

    let matches: Vec<String> = re
        .captures_iter(text)
        .filter_map(|c| c.get(1).map(|m| m.as_str().to_string()))
        .collect();

    if matches.is_empty() {
        return (None, None, 0);
    }

    let raw_m = matches[0].clone();
    static DATE_TIME_RE: OnceLock<Regex> = OnceLock::new();
    let date_time_re = DATE_TIME_RE.get_or_init(|| {
        Regex::new(
            r"^(\d(?:\s*\d){3})\s*[/\-ー一—–−]\s*(\d(?:\s*\d)?)\s*[/\-ー一—–−]\s*(\d(?:\s*\d)?)\s+(\d(?:\s*\d)?)\s*[:：]\s*(\d\s*\d)(?:\s*[:：]\s*(\d\s*\d))?$",
        )
        .unwrap()
    });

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

/// Normalize OCR text from Column 3 (ガチャ名 / Gacha Name) while preserving any future new banner names.
pub fn normalize_banner_name(raw: &str) -> String {
    let comp = compact_cjk_spaces(raw)
        .trim()
        .trim_matches(|c: char| {
            c.is_whitespace() || matches!(c, '|' | '-' | ':' | '/' | '.' | '・' | '·' | '[' | ']')
        })
        .to_string();
    if comp.is_empty() || comp.contains("ガチャ名") {
        return String::new();
    }
    if comp.contains("桃花") || comp.contains("挑花") || comp.contains("兆花") {
        return "桃花の契り".to_string();
    }
    if comp.contains("焔心") || comp.contains("焰心") || comp.contains("秘めし刀") {
        return "焔心を秘めし刀".to_string();
    }
    if comp.contains("孤剣") || comp.contains("孤劍") || comp.contains("鞘へ") {
        return "孤剣は鞘へ".to_string();
    }
    if comp.contains("花霞") {
        return "花霞を胸に".to_string();
    }
    if comp.contains("始源") {
        return "始源の観測".to_string();
    }
    if comp.contains("恒序") {
        return "恒序観測".to_string();
    }
    if comp.contains("恒常") {
        return "恒常観測".to_string();
    }
    if comp.contains("星弦") {
        return "星弦の観測".to_string();
    }
    if comp.contains("絆心") || comp.contains("绊心") {
        return "絆心の観測".to_string();
    }
    // Reject obvious timestamps or non-banner noise
    if comp.chars().filter(|c| c.is_ascii_digit()).count() >= 4 || comp.chars().count() > 22 {
        return String::new();
    }
    comp
}

/// Extract a known banner name if present inside a full-row OCR string (fallback when column 3 crop is empty).
fn detect_known_banner_in_row(compact: &str) -> String {
    for (needle, canonical) in [
        ("桃花の契り", "桃花の契り"),
        ("挑花の契り", "桃花の契り"),
        ("兆花の契り", "桃花の契り"),
        ("焔心を秘めし刀", "焔心を秘めし刀"),
        ("焰心を秘めし刀", "焔心を秘めし刀"),
        ("焔心を秘めし", "焔心を秘めし刀"),
        ("孤剣は鞘へ", "孤剣は鞘へ"),
        ("孤劍は鞘へ", "孤剣は鞘へ"),
        ("花霞を胸に", "花霞を胸に"),
        ("始源の観測", "始源の観測"),
        ("恒序観測", "恒序観測"),
        ("恒常観測", "恒常観測"),
        ("星弦の観測", "星弦の観測"),
        ("絆心の観測", "絆心の観測"),
    ] {
        if compact.contains(needle) {
            return canonical.to_string();
        }
    }
    String::new()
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
        "測試辨識",
        "OCR辨識",
        "OCR 辨識",
        "HSV色相",
        "預設座標",
        "儲存座標",
        "每頁行數",
        "翻頁間隔",
        "開始まで",
        "自動偵測",
        "character_event",
        "character event",
        "weapon_event",
        "最前面にして",
        "辨識結果",
        "自動採集",
        "常時監視",
        "一鍵連掃",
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

    static STAR_RE: OnceLock<Regex> = OnceLock::new();
    let star_re = STAR_RE.get_or_init(|| Regex::new(r"\(?\s*[★☆]\s*([345])\s*\)?").unwrap());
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
        "焔心を秘めし刀",
        "焰心を秘めし刀",
        "焔心を秘めし",
        "焰心を秘めし",
        "孤剣は鞘へ",
        "孤劍は鞘へ",
        "花霞を胸に",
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
        // Strict sanity gate for non-catalog fallback names (blocks app UI text / sentences / log lines!)
        let char_count = cleaned_name.chars().count();
        let has_bad_punct = cleaned_name.chars().any(|c| {
            matches!(
                c,
                '[' | ']' | '「' | '」' | '。' | '，' | '、' | '=' | ':' | '/' | '\\' | '※' | '▶' | '■' | '✦' | '⚠'
            )
        });
        let digit_count = cleaned_name.chars().filter(|c| c.is_ascii_digit()).count();
        let ascii_alpha_count = cleaned_name.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let has_gacha_row_marker = explicit_rank.is_some()
            || compact.contains("アニマ")
            || compact.contains("ア二マ")
            || compact.contains("キャラ")
            || compact.contains("武器")
            || compact.contains("星具")
            || compact.contains("契り")
            || compact.contains("秘めし")
            || compact.contains("鞘へ")
            || compact.contains("花霞")
            || compact.contains("観測")
            || compact.contains("星結");

        if char_count > 16 || has_bad_punct || digit_count >= 2 || ascii_alpha_count >= 6 || !has_gacha_row_marker {
            return Err(format!("rejected_non_catalog_noise:{}", cleaned_name));
        }
        (cleaned_name, explicit_rank.unwrap_or(hsv_rank).clamp(3, 5))
    };

    let row_banner = detect_known_banner_in_row(&compact);

    Ok(GachaRecord {
        id: String::new(),
        pool_id: pool_id.to_string(),
        name: final_name,
        rank: final_rank,
        is_up: false,
        time: ts,
        source: "winrt-ocr".to_string(),
        banner_name: row_banner,
    })
}

pub fn scan_history_image(img: &RgbaImage, roi: &RoiConfig, pool_id: &str, auto_pool: bool) -> Result<Value, String> {
    let w = img.width() as f64;
    let h = img.height() as f64;

    // Detect active pool tab on the left sidebar first
    let (detected_pool, detected_pool_label) = detect_pool_from_image(img, roi);
    let effective_pool = if auto_pool {
        detected_pool.unwrap_or(pool_id)
    } else {
        pool_id
    };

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
        let row_dyn = DynamicImage::ImageRgba8(row_crop.clone());

        // Column 3 (ガチャ名 / Gacha Name): x ~ 0.485..0.725 inside the 4-column history table
        let c3_x = ((cw as f64) * 0.485).round().clamp(0.0, (cw.saturating_sub(1)) as f64) as u32;
        let c3_w = ((cw as f64) * 0.240).round().clamp(1.0, (cw.saturating_sub(c3_x)) as f64) as u32;
        let col3_crop = row_dyn.crop_imm(c3_x, 0, c3_w, rh).to_rgba8();
        let col3_up = DynamicImage::ImageRgba8(col3_crop)
            .resize_exact((c3_w as f64 * 2.0) as u32, (rh as f64 * 2.0) as u32, FilterType::CatmullRom)
            .to_rgba8();
        let col3_raw = winrt_ocr_rgba(&col3_up).unwrap_or_default();
        let col3_banner = normalize_banner_name(&col3_raw);

        // Primary pass: full-row 1.85x OCR
        let up = DynamicImage::ImageRgba8(row_crop)
            .resize_exact((cw as f64 * 1.85) as u32, (rh as f64 * 1.85) as u32, FilterType::CatmullRom)
            .to_rgba8();
        let text = winrt_ocr_rgba(&up)?.trim().to_string();

        let mut parsed = if !text.is_empty() {
            parse_ocr_row(&text, hsv_rank, effective_pool, &catalog)
        } else {
            Err("empty_full_row".to_string())
        };

        // 4-Column Rescue Pass: if full-row OCR missed timestamp or dropped a valid ★3/★4 item,
        // crop Columns 1 (Type), 2 (Name), 3 (Gacha Name), and 4 (Timestamp) independently!
        if parsed.is_err() {
            let c1_w = ((cw as f64) * 0.135).round().clamp(1.0, cw as f64) as u32;
            let c2_x = ((cw as f64) * 0.120).round().clamp(0.0, (cw.saturating_sub(1)) as f64) as u32;
            let c2_w = ((cw as f64) * 0.368).round().clamp(1.0, (cw.saturating_sub(c2_x)) as f64) as u32;
            let c4_x = ((cw as f64) * 0.715).round().clamp(0.0, (cw.saturating_sub(1)) as f64) as u32;
            let c4_w = cw.saturating_sub(c4_x).max(1);

            let col4_crop = row_dyn.crop_imm(c4_x, 0, c4_w, rh).to_rgba8();
            let col4_prep = preprocess_small_digits(&col4_crop, 96, 18);
            let col4_raw = winrt_ocr_digits_rgba(&col4_prep).unwrap_or_default();
            let (ts_opt, _, _) = extract_and_normalize_timestamp(&compact_cjk_spaces(&col4_raw));

            if let Some(ts_str) = ts_opt {
                let col1_crop = row_dyn.crop_imm(0, 0, c1_w, rh).to_rgba8();
                let col1_up = DynamicImage::ImageRgba8(col1_crop)
                    .resize_exact((c1_w as f64 * 2.1) as u32, (rh as f64 * 2.1) as u32, FilterType::CatmullRom)
                    .to_rgba8();
                let col1_raw = winrt_ocr_rgba(&col1_up).unwrap_or_default();

                let col2_crop = row_dyn.crop_imm(c2_x, 0, c2_w, rh).to_rgba8();
                let col2_up = DynamicImage::ImageRgba8(col2_crop)
                    .resize_exact((c2_w as f64 * 2.2) as u32, (rh as f64 * 2.2) as u32, FilterType::CatmullRom)
                    .to_rgba8();
                let col2_raw = winrt_ocr_rgba(&col2_up).unwrap_or_default();

                let marker = if !col1_raw.trim().is_empty() {
                    col1_raw.trim().to_string()
                } else if !col3_banner.is_empty() {
                    "アニマ".to_string()
                } else {
                    String::new()
                };
                let stitched = format!("{} {} {} {}", marker, col2_raw.trim(), col3_banner, ts_str);
                if let Ok(rescued) = parse_ocr_row(&stitched, hsv_rank, effective_pool, &catalog) {
                    parsed = Ok(rescued);
                }
            }
        }

        match parsed {
            Ok(mut rec) => {
                if !col3_banner.is_empty() {
                    rec.banner_name = col3_banner;
                }
                records.push(rec);
            }
            Err(reason) => {
                if reason != "empty_full_row" {
                    skipped += 1;
                    skipped_details.push(format!("row{}: [{}] raw={}", i + 1, reason, text));
                    if reason == "multi_row_overlap" {
                        warnings.push(format!("第 {} 列偵測到多筆時間戳（請微調藍框高度與每頁行數）", i + 1));
                    }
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

    // Multi-pass page number OCR (tuned so thin single-digit pages like "1/20".."9/20" are read reliably)
    let px1 = (roi.page_box.x * w).clamp(0.0, w - 1.0) as u32;
    let py1 = (roi.page_box.y * h).clamp(0.0, h - 1.0) as u32;
    let pw = (roi.page_box.w * w).clamp(1.0, w - px1 as f64) as u32;
    let ph = (roi.page_box.h * h).clamp(1.0, h - py1 as f64) as u32;
    let pcrop_raw = dyn_img.crop_imm(px1, py1, pw, ph).to_rgba8();
    let (page_cur, page_total, page_text) = scan_page_number_robust(&pcrop_raw);

    let (detected_uid, uid_text) = scan_uid_from_image(img, roi);
    let rows_per_page = roi.rows_per_page.max(1);
    let estimated_max_pulls = page_total.map(|t| t * rows_per_page);
    let estimated_min_pulls = page_total.map(|t| if t > 0 { (t - 1) * rows_per_page + 1 } else { 0 });
    let is_short_non_last_page = match (page_cur, page_total) {
        (Some(cur), Some(tot)) if tot > 0 && cur < tot => records.len() < rows_per_page,
        _ => false,
    };
    if is_short_non_last_page {
        warnings.push(format!(
            "非最終頁（第 {}/{} 頁）僅辨識到 {}/{} 筆，疑似漏格",
            page_cur.unwrap_or(0),
            page_total.unwrap_or(0),
            records.len(),
            rows_per_page
        ));
    }

    Ok(json!({
        "records": records,
        "skipped": skipped,
        "skipped_details": skipped_details,
        "warnings": warnings,
        "page_text": page_text,
        "page_cur": page_cur,
        "page_total": page_total,
        "rows_per_page": rows_per_page,
        "estimated_max_pulls": estimated_max_pulls,
        "estimated_min_pulls": estimated_min_pulls,
        "is_short_non_last_page": is_short_non_last_page,
        "detected_uid": detected_uid,
        "uid_text": uid_text,
        "detected_pool": detected_pool,
        "detected_pool_label": detected_pool_label,
        "effective_pool": effective_pool,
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
    let ucrop_raw = dyn_img.crop_imm(ux1, uy1, uw, uh).to_rgba8();

    // 3-pass multi-scale OCR voting to prevent 1-digit slips (e.g. 3 <-> 8) on tiny watermarks
    let prep_hi = preprocess_small_digits(&ucrop_raw, 140, 24);
    let raw_hi = winrt_ocr_digits_rgba(&prep_hi).unwrap_or_default().trim().to_string();
    let uid_hi = extract_uid_digits(&raw_hi);

    let prep_md = preprocess_small_digits(&ucrop_raw, 96, 18);
    let raw_md = winrt_ocr_digits_rgba(&prep_md).unwrap_or_default().trim().to_string();
    let uid_md = extract_uid_digits(&raw_md);

    // Fast path: if both high-contrast passes agree, return immediately
    if uid_hi.is_some() && uid_hi == uid_md {
        return (uid_hi, raw_hi);
    }

    let ucrop_fb = DynamicImage::ImageRgba8(ucrop_raw)
        .resize_exact(((uw as f64) * 2.5) as u32, ((uh as f64) * 2.5) as u32, FilterType::CatmullRom)
        .to_rgba8();
    let raw_fb = winrt_ocr_digits_rgba(&ucrop_fb).unwrap_or_default().trim().to_string();
    let uid_fb = extract_uid_digits(&raw_fb);

    // Majority vote across all 3 passes
    if uid_hi.is_some() && uid_hi == uid_fb {
        return (uid_hi, raw_hi);
    }
    if uid_md.is_some() && uid_md == uid_fb {
        return (uid_md, raw_md);
    }
    // Fallback preference: high-res -> medium -> raw
    if uid_hi.is_some() {
        return (uid_hi, raw_hi);
    }
    if uid_md.is_some() {
        return (uid_md, raw_md);
    }
    (uid_fb, if !raw_fb.is_empty() { raw_fb } else if !raw_hi.is_empty() { raw_hi } else { raw_md })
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

/// Move cursor and perform a realistic held mouse click (65ms hold) so Unity/Unreal game loops never drop 0ms synthetic clicks.
/// Returns `false` if Windows UIPI blocked `SendInput` (e.g. game is running as Administrator while APL is not).
fn click_left_at(x: i32, y: i32, screen_w: u32, screen_h: u32) -> bool {
    unsafe {
        let _ = SetCursorPos(x, y);
        let sw = (screen_w.max(2) - 1) as f64;
        let sh = (screen_h.max(2) - 1) as f64;
        let abs_x = ((x as f64 / sw) * 65535.0).round().clamp(0.0, 65535.0) as i32;
        let abs_y = ((y as f64 / sh) * 65535.0).round().clamp(0.0, 65535.0) as i32;

        let move_in = [INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: abs_x,
                    dy: abs_y,
                    dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE,
                    ..Default::default()
                },
            },
        }];
        let _ = SendInput(&move_in, std::mem::size_of::<INPUT>() as i32);
        thread::sleep(Duration::from_millis(60));

        let down_in = [INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: abs_x,
                    dy: abs_y,
                    dwFlags: MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE,
                    ..Default::default()
                },
            },
        }];
        let sent_down = SendInput(&down_in, std::mem::size_of::<INPUT>() as i32);
        thread::sleep(Duration::from_millis(65));

        let up_in = [INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: abs_x,
                    dy: abs_y,
                    dwFlags: MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE,
                    ..Default::default()
                },
            },
        }];
        let sent_up = SendInput(&up_in, std::mem::size_of::<INPUT>() as i32);
        sent_down > 0 && sent_up > 0
    }
}

/// Sleep up to `total_ms` in 40ms chunks, waking up immediately if `stop_flag` is set (e.g. F8 hotkey).
fn interruptible_sleep(stop_flag: &AtomicBool, total_ms: u64) {
    let mut rem = total_ms;
    while rem > 0 {
        if stop_flag.load(Ordering::SeqCst) {
            return;
        }
        let step = rem.min(40);
        thread::sleep(Duration::from_millis(step));
        rem -= step;
    }
}

/// Check if the global F8 key is currently pressed (works even when the game is fullscreen foreground).
fn is_f8_pressed() -> bool {
    unsafe { (GetAsyncKeyState(VK_F8.0 as i32) as u16 & 0x8000) != 0 }
}

/// Capture and OCR the current history page, retrying up to 2 times if a non-final page
/// detects fewer than `roi.rows_per_page` (usually 5) valid records (e.g. fade-in animation).
fn capture_and_scan_with_retry(
    roi: &RoiConfig,
    pool_id: &str,
    auto_pool: bool,
    known_total: Option<usize>,
) -> Result<(RgbaImage, Value), String> {
    let rows_expected = roi.rows_per_page.max(1);
    let mut best_frame = capture_primary_screen()?;
    let mut best_res = scan_history_image(&best_frame, roi, pool_id, auto_pool)?;

    for _attempt in 0..2 {
        let cur_len = best_res["records"].as_array().map(|a| a.len()).unwrap_or(0);
        if cur_len >= rows_expected {
            break;
        }
        let page_cur = best_res["page_cur"].as_u64().map(|v| v as usize);
        let page_total = best_res["page_total"].as_u64().map(|v| v as usize).or(known_total);
        let is_definitely_last = match (page_cur, page_total) {
            (Some(c), Some(t)) if t > 0 && c >= t => true,
            _ => false,
        };
        if is_definitely_last || cur_len == 0 {
            break;
        }
        thread::sleep(Duration::from_millis(320));
        if let Ok(frame2) = capture_primary_screen() {
            if let Ok(res2) = scan_history_image(&frame2, roi, pool_id, auto_pool) {
                let len2 = res2["records"].as_array().map(|a| a.len()).unwrap_or(0);
                let has_better_page = res2["page_total"].is_u64() && !best_res["page_total"].is_u64();
                if len2 > cur_len || (len2 == cur_len && has_better_page) {
                    best_frame = frame2;
                    best_res = res2;
                }
            }
        }
    }

    Ok((best_frame, best_res))
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct CaptureProgress {
    pub active_pool: Option<String>,
    pub active_pool_label: Option<String>,
    pub current_page: Option<usize>,
    pub max_pages: Option<usize>,
    pub rows_per_page: usize,
    pub estimated_max_pulls: Option<usize>,
    pub estimated_min_pulls: Option<usize>,
    pub scanned_pages: usize,
    pub last_page_rows: usize,
    pub missing_row_pages: usize,
    pub total_added: usize,
    pub scan_to_end: bool,
}

struct CaptureWorkerGuard {
    running: Arc<AtomicBool>,
    worker_active: Arc<AtomicBool>,
}

impl Drop for CaptureWorkerGuard {
    fn drop(&mut self) {
        self.running.store(false, Ordering::SeqCst);
        self.worker_active.store(false, Ordering::SeqCst);
    }
}

#[derive(Clone)]
pub struct CaptureController {
    running: Arc<AtomicBool>,
    worker_active: Arc<AtomicBool>,
    stop_flag: Arc<AtomicBool>,
    logs: Arc<Mutex<Vec<String>>>,
    detected_uid: Arc<Mutex<Option<String>>>,
    progress: Arc<Mutex<CaptureProgress>>,
}

impl CaptureController {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            worker_active: Arc::new(AtomicBool::new(false)),
            stop_flag: Arc::new(AtomicBool::new(false)),
            logs: Arc::new(Mutex::new(Vec::new())),
            detected_uid: Arc::new(Mutex::new(None)),
            progress: Arc::new(Mutex::new(CaptureProgress {
                rows_per_page: 5,
                ..Default::default()
            })),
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

    fn update_progress<F: FnOnce(&mut CaptureProgress)>(&self, f: F) {
        if let Ok(mut g) = self.progress.lock() {
            f(&mut g);
        }
    }

    pub fn status(&self) -> Value {
        let logs = self.logs.lock().map(|g| g.clone()).unwrap_or_default();
        let detected_uid = self.detected_uid.lock().ok().and_then(|g| g.clone());
        let progress = self.progress.lock().map(|g| g.clone()).unwrap_or_default();
        json!({
            "running": self.running.load(Ordering::SeqCst),
            "logs": logs,
            "detected_uid": detected_uid,
            "progress": progress,
        })
    }

    pub fn stop(&self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        self.log("スキャン停止を要求しました…");
    }

    pub fn start_auto<F>(
        &self,
        roi: RoiConfig,
        pool_id: String,
        max_pages: usize,
        stop_on_caught_up: bool,
        watch_only: bool,
        auto_uid: bool,
        auto_pool: bool,
        scan_all_pools: bool,
        scan_to_end: bool,
        on_records: F,
    ) -> Result<(), String>
    where
        F: Fn(Option<String>, Vec<GachaRecord>) -> (usize, usize) + Send + 'static,
    {
        // If a previous worker is currently stopping, wait briefly (up to 1.5s) for clean exit
        if self.worker_active.load(Ordering::SeqCst) && self.stop_flag.load(Ordering::SeqCst) {
            for _ in 0..30 {
                if !self.worker_active.load(Ordering::SeqCst) {
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
        }
        if self
            .worker_active
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("OCR 採集仍在執行或停止中，請稍候 1 秒再試".to_string());
        }
        self.running.store(true, Ordering::SeqCst);
        self.stop_flag.store(false, Ordering::SeqCst);
        if let Ok(mut g) = self.detected_uid.lock() {
            *g = None;
        }
        let rows_expected = roi.rows_per_page.max(1);
        let effective_stop_caught_up = if scan_to_end { false } else { stop_on_caught_up };
        self.update_progress(|p| {
            *p = CaptureProgress {
                active_pool: Some(pool_id.clone()),
                active_pool_label: None,
                current_page: None,
                max_pages: None,
                rows_per_page: rows_expected,
                estimated_max_pulls: None,
                estimated_min_pulls: None,
                scanned_pages: 0,
                last_page_rows: 0,
                missing_row_pages: 0,
                total_added: 0,
                scan_to_end,
            };
        });
        let ctrl = self.clone();

        if scan_all_pools {
            ctrl.log(format!(
                "【全卡池一鍵連掃模式】開始（自動依序點選左側 5 個卡池、每頁 {} 格、{}{}）。3秒內請切回遊戲抽卡紀錄畫面…",
                rows_expected,
                if scan_to_end { "一次掃到底（自動依最大頁數全掃補齊）".to_string() } else { format!("每池上限 {} 頁", max_pages) },
                if effective_stop_caught_up { "、補完即停=ON" } else { "、補完即停=OFF" }
            ));
        } else if watch_only {
            ctrl.log(format!(
                "【手動めくり常時監視モード】開始（每頁 {} 格、左側卡池強制確認={}）。ゲーム側でページをめくるたびに自動保存します。停止ボタンを押すまで継続します✦",
                rows_expected,
                if auto_pool { "ON" } else { "OFF" }
            ));
        } else if scan_to_end {
            ctrl.log(format!(
                "【⚡ 一次掃到底模式】開始（每頁 {} 格、自動偵測右下角最大頁數一路掃到最終頁並補齊漏抽、左側卡池強制確認={}）。3秒內請切回遊戲畫面…",
                rows_expected,
                if auto_pool { "ON" } else { "OFF" }
            ));
        } else {
            ctrl.log(format!(
                "【自動ページ送りモード】開始（上限 {} ページ、每頁 {} 格、補完即停止={}、左側卡池強制確認={}）。3秒以内にゲーム画面を最前面にしてください…",
                max_pages,
                rows_expected,
                if effective_stop_caught_up { "ON" } else { "OFF" },
                if auto_pool { "ON" } else { "OFF" }
            ));
        }

        // Spawn lightweight global F8 emergency-stop watcher (auto-exits when capture ends)
        let f8_ctrl = ctrl.clone();
        thread::spawn(move || {
            // Wait briefly in case F8 was already held when starting
            while is_f8_pressed() && f8_ctrl.running.load(Ordering::SeqCst) {
                thread::sleep(Duration::from_millis(40));
            }
            while f8_ctrl.running.load(Ordering::SeqCst) && !f8_ctrl.stop_flag.load(Ordering::SeqCst) {
                if is_f8_pressed() {
                    f8_ctrl.stop_flag.store(true, Ordering::SeqCst);
                    f8_ctrl.log("🛑 偵測到 F8 快捷鍵，立即停止 OCR 採集！✦");
                    break;
                }
                thread::sleep(Duration::from_millis(40));
            }
        });

        thread::spawn(move || {
            let _guard = CaptureWorkerGuard {
                running: Arc::clone(&ctrl.running),
                worker_active: Arc::clone(&ctrl.worker_active),
            };
            ctrl.log("⌨️ 提示：採集過程中隨時按鍵盤「F8」可立即停止（遊戲全螢幕也有效）✦");
            if !watch_only {
                for s in (1..=3).rev() {
                    if ctrl.stop_flag.load(Ordering::SeqCst) {
                        ctrl.running.store(false, Ordering::SeqCst);
                        return;
                    }
                    ctrl.log(format!("開始まで {} 秒…", s));
                    interruptible_sleep(&ctrl.stop_flag, 1000);
                }
            }

            let delay_ms = (roi.click_delay_sec.clamp(0.3, 5.0) * 1000.0) as u64;
            let mut locked_uid: Option<String> = None;

            if scan_all_pools {
                let mut visited_labels: std::collections::HashSet<String> = std::collections::HashSet::new();
                let mut pools_done = 0usize;
                let mut total_added = 0usize;

                for slot_idx in 0..5usize {
                    if ctrl.stop_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    let frame0 = match capture_primary_screen() {
                        Ok(f) => f,
                        Err(e) => {
                            ctrl.log(format!("キャプチャエラー: {}", e));
                            break;
                        }
                    };
                    let (sw, sh) = frame0.dimensions();
                    let tx = ((roi.pool_box.x + roi.pool_box.w * 0.50) * sw as f64) as i32;
                    let ty = ((roi.pool_box.y + roi.pool_box.h * ((slot_idx as f64 + 0.5) / 5.0)) * sh as f64) as i32;
                    ctrl.log(format!("🖱️ [卡池 {}/5] 點選左側第 {} 個分頁…", slot_idx + 1, slot_idx + 1));
                    if !click_left_at(tx, ty, sw, sh) {
                        ctrl.log("⚠️ 自動點擊被 Windows 權限攔截！請點擊「🛡️ 以管理員身分重啟」後再使用全卡池連掃。");
                        break;
                    }
                    interruptible_sleep(&ctrl.stop_flag, 900);

                    if ctrl.stop_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    let check_frame = match capture_primary_screen() {
                        Ok(f) => f,
                        Err(_) => continue,
                    };
                    let (det_pool_opt, det_label) = detect_pool_from_image(&check_frame, &roi);
                    let Some(det_pool) = det_pool_opt else {
                        ctrl.log(format!("⏭️ [卡池 {}/5] 未偵測到左側高亮分頁（可能已隱藏或視窗被遮擋），略過此槽位。", slot_idx + 1));
                        continue;
                    };
                    if visited_labels.contains(&det_label) {
                        ctrl.log(format!("⏭️ [卡池 {}/5] 偵測到已掃描過的分頁「{}」，略過重複掃描。", slot_idx + 1, det_label));
                        continue;
                    }
                    visited_labels.insert(det_label.clone());
                    pools_done += 1;
                    ctrl.log(format!("🎯 [卡池 {}/5] 已確認左側卡池：{}（{}），開始自動翻頁…✦", slot_idx + 1, det_label, det_pool));

                    let mut prev_sig = String::new();
                    let mut same_streak = 0usize;
                    let mut empty_streak = 0usize;
                    let mut scanned_pages = 0usize;
                    let mut known_max_pages: Option<usize> = None;
                    let mut announced_max = false;
                    let mut pool_missing_pages = 0usize;

                    ctrl.update_progress(|p| {
                        p.active_pool = Some(det_pool.to_string());
                        p.active_pool_label = Some(det_label.clone());
                        p.current_page = None;
                        p.max_pages = None;
                        p.estimated_max_pulls = None;
                        p.estimated_min_pulls = None;
                        p.scanned_pages = 0;
                    });

                    loop {
                        let page_cap = if scan_to_end {
                            known_max_pages.unwrap_or(999).max(max_pages)
                        } else {
                            max_pages
                        };
                        if ctrl.stop_flag.load(Ordering::SeqCst) || scanned_pages >= page_cap {
                            break;
                        }
                        match capture_and_scan_with_retry(&roi, det_pool, true, known_max_pages) {
                            Ok((frame, res)) => {
                                let (w, h) = frame.dimensions();
                                // Strict pool guard: never write if left pool disappeared or switched unexpectedly
                                let cur_det = res["detected_pool"].as_str();
                                if cur_det.is_none() {
                                    empty_streak += 1;
                                    ctrl.log("⚠️ 未偵測到左側卡池，本頁不寫入（請勿遮擋遊戲視窗）");
                                    if empty_streak >= 2 {
                                        break;
                                    }
                                    thread::sleep(Duration::from_millis(500));
                                    continue;
                                }
                                let eff_pool = cur_det.unwrap_or(det_pool);
                                let recs: Vec<GachaRecord> = serde_json::from_value(res["records"].clone()).unwrap_or_default();
                                let skipped = res["skipped"].as_u64().unwrap_or(0) as usize;
                                let page_txt = res["page_text"].as_str().unwrap_or("");
                                let page_cur = res["page_cur"].as_u64().map(|v| v as usize);
                                let page_total = res["page_total"].as_u64().map(|v| v as usize);

                                if let Some(tot) = page_total {
                                    if tot > 0 && tot <= 999 {
                                        let updated = match known_max_pages {
                                            None => true,
                                            Some(prev) => tot > prev && tot <= prev + 50,
                                        };
                                        if updated {
                                            known_max_pages = Some(tot);
                                        }
                                        if !announced_max {
                                            announced_max = true;
                                            let est_max = tot * rows_expected;
                                            let est_min = (tot - 1) * rows_expected + 1;
                                            ctrl.log(format!(
                                                "📊 [{}] 偵測到最大頁數：{} 頁 → 預估最大總抽數：{} × {} = {} 抽（合理範圍 {}～{} 抽）✦",
                                                det_label, tot, rows_expected, tot, est_max, est_min, est_max
                                            ));
                                        }
                                    }
                                }

                                if auto_uid && locked_uid.is_none() {
                                    if let Some(uid_str) = res["detected_uid"].as_str() {
                                        if !uid_str.is_empty() {
                                            let (resolved, snapped) = crate::storage::resolve_similar_existing_uid(uid_str);
                                            locked_uid = Some(resolved.clone());
                                            if let Ok(mut g) = ctrl.detected_uid.lock() {
                                                *g = Some(resolved.clone());
                                            }
                                            if snapped {
                                                ctrl.log(format!("🆔 UID 校正：辨識為 {} → 自動對應既有帳號 {}✦", uid_str, resolved));
                                            } else {
                                                ctrl.log(format!("🆔 識別到畫面 UID：{}（自動存檔至該帳號）✦", resolved));
                                            }
                                        }
                                    }
                                }

                                if recs.is_empty() {
                                    empty_streak += 1;
                                    if empty_streak >= 2 {
                                        ctrl.log(format!("📭 「{}」無更多抽卡紀錄，切換下一個卡池。", det_label));
                                        break;
                                    }
                                    thread::sleep(Duration::from_millis(500));
                                    continue;
                                }
                                empty_streak = 0;

                                let sig = format!(
                                    "pool={}|p={}|{}",
                                    eff_pool,
                                    page_cur.map(|v| v.to_string()).unwrap_or_default(),
                                    recs.iter().map(|r| format!("{}:{}:{}", r.name, r.rank, r.time)).collect::<Vec<_>>().join("|")
                                );
                                if sig == prev_sig {
                                    same_streak += 1;
                                    if same_streak >= 3 {
                                        ctrl.log(format!("✅ 「{}」已翻至最後一頁，切換下一個卡池。", det_label));
                                        break;
                                    }
                                    let nx = (roi.next_btn.x * w as f64) as i32;
                                    let ny = (roi.next_btn.y * h as f64) as i32;
                                    let _ = click_left_at(nx, ny, w, h);
                                    interruptible_sleep(&ctrl.stop_flag, delay_ms);
                                    continue;
                                }

                                same_streak = 0;
                                prev_sig = sig;
                                scanned_pages += 1;

                                let eff_total = page_total.or(known_max_pages);
                                let is_non_last = match (page_cur, eff_total) {
                                    (Some(c), Some(t)) if t > 0 => c < t,
                                    _ => false,
                                };
                                if is_non_last && recs.len() < rows_expected {
                                    pool_missing_pages += 1;
                                    ctrl.log(format!(
                                        "⚠️ [{}] 第 {}/{} 頁非最終頁卻僅辨識到 {}/{} 筆（疑似漏格）！",
                                        det_label,
                                        page_cur.unwrap_or(scanned_pages),
                                        eff_total.unwrap_or(0),
                                        recs.len(),
                                        rows_expected
                                    ));
                                }

                                let mut ordered = recs.clone();
                                ordered.reverse();
                                let (added, dup_hits) = on_records(locked_uid.clone(), ordered);
                                total_added += added;

                                ctrl.update_progress(|p| {
                                    p.current_page = page_cur.or(Some(scanned_pages));
                                    p.max_pages = eff_total;
                                    p.estimated_max_pulls = eff_total.map(|t| t * rows_expected);
                                    p.estimated_min_pulls = eff_total.map(|t| if t > 0 { (t - 1) * rows_expected + 1 } else { 0 });
                                    p.scanned_pages = scanned_pages;
                                    p.last_page_rows = recs.len();
                                    p.missing_row_pages = pool_missing_pages;
                                    p.total_added = total_added;
                                });

                                ctrl.log(format!(
                                    "[{}] 第 {} 頁：有效 {}/{} 筆（新增 {} 筆／Skip 既有 {} 筆／過濾 {} 筆） {}",
                                    det_label, scanned_pages, recs.len(), rows_expected, added, dup_hits, skipped, page_txt
                                ));

                                if effective_stop_caught_up && added == 0 && dup_hits >= recs.len() {
                                    ctrl.log(format!("✅ 「{}」本頁全數為既有紀錄（{} 筆），依設定提前切換下一個卡池✦", det_label, dup_hits));
                                    break;
                                }

                                if let (Some(cur), Some(tot)) = (page_cur, eff_total) {
                                    if tot >= 2 && cur >= tot {
                                        ctrl.log(format!("✅ 「{}」到達最終頁（{}/{}），切換下一個卡池。", det_label, cur, tot));
                                        break;
                                    }
                                }

                                let nx = (roi.next_btn.x * w as f64) as i32;
                                let ny = (roi.next_btn.y * h as f64) as i32;
                                if !click_left_at(nx, ny, w, h) {
                                    ctrl.log("⚠️ 自動點擊被 Windows 權限攔截！");
                                    break;
                                }
                                interruptible_sleep(&ctrl.stop_flag, delay_ms);
                            }
                            Err(e) => {
                                ctrl.log(format!("OCR エラー: {}", e));
                                break;
                            }
                        }
                    }
                }

                ctrl.log(format!(
                    "🎉 全卡池一鍵連掃完成！共確認 {} 個卡池、總計新增 {} 筆紀錄✦",
                    pools_done, total_added
                ));
                ctrl.running.store(false, Ordering::SeqCst);
                return;
            }

            let mut prev_sig = String::new();
            let mut same_streak = 0usize;
            let mut no_pool_streak = 0usize;
            let mut scanned_pages = 0usize;
            let mut last_pool_label = String::new();
            let mut known_max_pages: Option<usize> = None;
            let mut announced_max = false;
            let mut missing_row_pages = 0usize;
            let mut total_added = 0usize;

            loop {
                if ctrl.stop_flag.load(Ordering::SeqCst) {
                    break;
                }
                let page_cap = if scan_to_end {
                    known_max_pages.unwrap_or(999).max(max_pages)
                } else {
                    max_pages
                };
                if !watch_only && scanned_pages >= page_cap {
                    ctrl.log(format!("最大ページ数（{}）に到達したため終了します。", page_cap));
                    break;
                }

                match capture_and_scan_with_retry(&roi, &pool_id, auto_pool, known_max_pages) {
                    Ok((frame, res)) => {
                        let (w, h) = frame.dimensions();
                        // Strict pool guard when auto_pool is enabled: NEVER dump records into wrong fallback pool!
                        if auto_pool && res["detected_pool"].as_str().is_none() {
                            if watch_only {
                                thread::sleep(Duration::from_millis(650));
                                continue;
                            }
                            no_pool_streak += 1;
                            ctrl.log(format!(
                                "⚠️ 未偵測到左側卡池分頁，本頁不寫入以避免塞錯卡池 ({}/3) — 請確認遊戲在最前景且粉紅框對齊左側分頁。",
                                no_pool_streak
                            ));
                            if no_pool_streak >= 3 {
                                ctrl.log("⛔ 連續 3 次無法確認左側卡池，已安全停止（未寫入任何錯誤資料）。");
                                break;
                            }
                            thread::sleep(Duration::from_millis(650));
                            continue;
                        }
                        no_pool_streak = 0;

                        let recs: Vec<GachaRecord> = serde_json::from_value(res["records"].clone()).unwrap_or_default();
                        let skipped = res["skipped"].as_u64().unwrap_or(0) as usize;
                        let page_txt = res["page_text"].as_str().unwrap_or("");
                        let page_cur = res["page_cur"].as_u64().map(|v| v as usize);
                        let page_total = res["page_total"].as_u64().map(|v| v as usize);
                        let eff_pool = res["effective_pool"].as_str().unwrap_or(&pool_id);
                        let det_pool_lbl = res["detected_pool_label"].as_str().unwrap_or("");

                        if auto_pool && !det_pool_lbl.is_empty() && det_pool_lbl != last_pool_label {
                            last_pool_label = det_pool_lbl.to_string();
                            known_max_pages = None;
                            announced_max = false;
                            ctrl.log(format!("🎯 已確認左側卡池：{}（{}）✦", det_pool_lbl, eff_pool));
                        }

                        if let Some(tot) = page_total {
                            if tot > 0 && tot <= 999 {
                                let updated = match known_max_pages {
                                    None => true,
                                    Some(prev) => tot > prev && tot <= prev + 50,
                                };
                                if updated {
                                    known_max_pages = Some(tot);
                                }
                                if !announced_max {
                                    announced_max = true;
                                    let est_max = tot * rows_expected;
                                    let est_min = (tot - 1) * rows_expected + 1;
                                    ctrl.log(format!(
                                        "📊 偵測到最大頁數：{} 頁 → 預估最大總抽數：{} × {} = {} 抽（合理範圍 {}～{} 抽）✦",
                                        tot, rows_expected, tot, est_max, est_min, est_max
                                    ));
                                }
                            }
                        }

                        if auto_uid && locked_uid.is_none() {
                            if let Some(uid_str) = res["detected_uid"].as_str() {
                                if !uid_str.is_empty() {
                                    let (resolved, snapped) = crate::storage::resolve_similar_existing_uid(uid_str);
                                    locked_uid = Some(resolved.clone());
                                    if let Ok(mut g) = ctrl.detected_uid.lock() {
                                        *g = Some(resolved.clone());
                                    }
                                    if snapped {
                                        ctrl.log(format!("🆔 UID 校正：辨識為 {} → 自動對應既有帳號 {}✦", uid_str, resolved));
                                    } else {
                                        ctrl.log(format!("🆔 識別到畫面 UID：{}（本次採集將自動存檔至該帳號）✦", resolved));
                                    }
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
                            "pool={}|p={}|{}",
                            eff_pool,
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
                            if !click_left_at(nx, ny, w, h) {
                                ctrl.log("⚠️ 自動點擊被 Windows 權限攔截！請右鍵「以系統管理員身分執行」AzurPromilia Lab.exe。");
                            }
                            interruptible_sleep(&ctrl.stop_flag, delay_ms);
                            continue;
                        }

                        same_streak = 0;
                        prev_sig = sig;
                        scanned_pages += 1;

                        let eff_total = page_total.or(known_max_pages);
                        let is_non_last = match (page_cur, eff_total) {
                            (Some(c), Some(t)) if t > 0 => c < t,
                            _ => false,
                        };
                        if is_non_last && recs.len() < rows_expected {
                            missing_row_pages += 1;
                            ctrl.log(format!(
                                "⚠️ 第 {}/{} 頁非最終頁卻僅辨識到 {}/{} 筆（疑似漏格，請確認藍框高度）！",
                                page_cur.unwrap_or(scanned_pages),
                                eff_total.unwrap_or(0),
                                recs.len(),
                                rows_expected
                            ));
                        }

                        // Reverse page rows so oldest-on-page is pushed first (chronological order)
                        let mut ordered = recs.clone();
                        ordered.reverse();
                        let (added, dup_hits) = on_records(locked_uid.clone(), ordered);
                        total_added += added;

                        ctrl.update_progress(|p| {
                            p.active_pool = Some(eff_pool.to_string());
                            if !det_pool_lbl.is_empty() {
                                p.active_pool_label = Some(det_pool_lbl.to_string());
                            }
                            p.current_page = page_cur.or(Some(scanned_pages));
                            p.max_pages = eff_total;
                            p.estimated_max_pulls = eff_total.map(|t| t * rows_expected);
                            p.estimated_min_pulls = eff_total.map(|t| if t > 0 { (t - 1) * rows_expected + 1 } else { 0 });
                            p.scanned_pages = scanned_pages;
                            p.last_page_rows = recs.len();
                            p.missing_row_pages = missing_row_pages;
                            p.total_added = total_added;
                        });

                        ctrl.log(format!(
                            "第 {} 頁完成：有效 {}/{} 筆（新增 {} 筆／Skip 既有 {} 筆／過濾雜訊 {} 筆） {}",
                            scanned_pages, recs.len(), rows_expected, added, dup_hits, skipped, page_txt
                        ));
                        if let Some(warns) = res["warnings"].as_array() {
                            for wmsg in warns {
                                if let Some(s) = wmsg.as_str() {
                                    ctrl.log(format!("⚠️ {}", s));
                                }
                            }
                        }

                        if effective_stop_caught_up && added == 0 && dup_hits >= recs.len() {
                            ctrl.log(format!("✅ 本頁全數為既有紀錄（{} 筆），依設定提前停止掃描✦", dup_hits));
                            break;
                        }

                        if !watch_only {
                            if let (Some(cur), Some(tot)) = (page_cur, eff_total) {
                                if tot >= 2 && cur >= tot {
                                    ctrl.log(format!("最終ページ（{}/{}）に到達しました！完了✦", cur, tot));
                                    break;
                                }
                            }
                            let nx = (roi.next_btn.x * w as f64) as i32;
                            let ny = (roi.next_btn.y * h as f64) as i32;
                            if !click_left_at(nx, ny, w, h) {
                                ctrl.log("⚠️ 自動點擊被 Windows 權限攔截！請右鍵「以系統管理員身分執行」AzurPromilia Lab.exe。");
                            }
                            interruptible_sleep(&ctrl.stop_flag, delay_ms);
                        } else {
                            thread::sleep(Duration::from_millis(550));
                        }
                    }
                    Err(e) => {
                        ctrl.log(format!("OCR／キャプチャエラー: {}", e));
                        if watch_only {
                            thread::sleep(Duration::from_millis(1000));
                        } else {
                            break;
                        }
                    }
                }
            }
            if missing_row_pages > 0 {
                ctrl.log(format!(
                    "⚠️ 本次採集共有 {} 頁非最終頁不足 {} 筆，建議確認藍框對齊並可再按「⚡ 一次掃到底」補齊。",
                    missing_row_pages, rows_expected
                ));
            }
            ctrl.log("採集セッションを終了しました✦");
            ctrl.running.store(false, Ordering::SeqCst);
        });
        Ok(())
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

        // 5. APL app UI overlay text next to a real game timestamp MUST be rejected
        assert!(parse_ocr_row(
            "點擊「測試辨識此圖」後，會以HSV色相判定//並顯示日文OCR辨識結果。 2026-12-17 12:16",
            5,
            "character_event",
            &catalog
        )
        .is_err());
        assert!(parse_ocr_row(
            "character event、池自動偵測=0。3秒以内にゲーム画面を最前面にしてくださ[14:39:]開始まで3秒一 2026-12-17 12:16",
            3,
            "character_event",
            &catalog
        )
        .is_err());

        // 6. Banner name "焔心を秘めし刀" must be stripped cleanly
        let r6 = parse_ocr_row(
            "アニマ 道を分かつとも(★3) 焔心を秘めし刀 2026-12-17 12:13",
            3,
            "character_event",
            &catalog
        )
        .expect("should parse non-catalog anima with star/type marker and stripped banner");
        assert_eq!(r6.name, "道を分かつとも");
        assert_eq!(r6.rank, 3);
    }
}
