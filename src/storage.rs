use chrono::{Duration, Local, NaiveDateTime};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Mutex, OnceLock};

static PROFILE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static LAST_BATCH_TS: AtomicI64 = AtomicI64::new(0);

pub fn with_profile_lock<F, R>(f: F) -> R
where
    F: FnOnce() -> R,
{
    let m = PROFILE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = m.lock().unwrap_or_else(|e| e.into_inner());
    f()
}

fn next_monotonic_batch_ts() -> i64 {
    let now = Local::now().timestamp_millis();
    let mut prev = LAST_BATCH_TS.load(Ordering::Relaxed);
    loop {
        let next = if now > prev { now } else { prev + 1 };
        match LAST_BATCH_TS.compare_exchange_weak(prev, next, Ordering::SeqCst, Ordering::Relaxed) {
            Ok(_) => return next,
            Err(actual) => prev = actual,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PoolMeta {
    pub id: &'static str,
    pub name_jp: &'static str,
    pub name_zh: &'static str,
    pub pity_hard: usize,
    pub pity_soft: usize,
    pub color: &'static str,
    pub accent: &'static str,
}

pub const POOLS: &[PoolMeta] = &[
    PoolMeta {
        id: "character_event",
        name_jp: "星弦の観測（限定キャラ・90天井・すり抜けなし）",
        name_zh: "星弦觀測（限定角色・90抽・不歪）",
        pity_hard: 90,
        pity_soft: 71,
        color: "#f59e0b",
        accent: "#fbbf24",
    },
    PoolMeta {
        id: "weapon_event",
        name_jp: "絆心の観測（限定アニマ・80天井・すり抜けなし）",
        name_zh: "絆心觀測（限定靈子・80抽・不歪）",
        pity_hard: 80,
        pity_soft: 61,
        color: "#ec4899",
        accent: "#f472b6",
    },
    PoolMeta {
        id: "standard",
        name_jp: "恒常・恒序観測（常駐）",
        name_zh: "恆常／恆序觀測（常駐）",
        pity_hard: 90,
        pity_soft: 71,
        color: "#6366f1",
        accent: "#818cf8",
    },
    PoolMeta {
        id: "beginner",
        name_jp: "始源の観測（初心者・30天井）",
        name_zh: "始源觀測（新手・30抽必出）",
        pity_hard: 30,
        pity_soft: 25,
        color: "#14b8a6",
        accent: "#2dd4bf",
    },
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GachaRecord {
    pub id: String,
    pub pool_id: String,
    pub name: String,
    pub rank: u8,
    #[serde(default)]
    pub is_up: bool,
    #[serde(default)]
    pub time: String,
    #[serde(default = "default_source")]
    pub source: String,
    #[serde(default)]
    pub banner_name: String,
}

fn default_source() -> String {
    "ocr".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    pub uid: String,
    #[serde(default = "default_server")]
    pub server: String,
    pub nickname: String,
    #[serde(default)]
    pub is_demo: bool,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub records: Vec<GachaRecord>,
}

fn default_server() -> String {
    "JP".to_string()
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileSummary {
    pub uid: String,
    pub nickname: String,
    pub server: String,
    pub is_demo: bool,
    pub count: usize,
    pub updated_at: String,
}

pub fn app_base_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            // If running from target/release or target/debug, store data alongside exe
            return dir.to_path_buf();
        }
    }
    PathBuf::from(".")
}

pub fn profiles_dir() -> PathBuf {
    let dir = app_base_dir().join("data").join("profiles");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn config_dir() -> PathBuf {
    let dir = app_base_dir().join("config");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn now_str() -> String {
    Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

pub fn sanitize_uid(uid: &str) -> String {
    let cleaned: String = uid
        .trim()
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        "JP-MAIN".to_string()
    } else {
        cleaned
    }
}

pub fn save_profile(profile: &mut Profile) -> Result<(), String> {
    profile.uid = sanitize_uid(&profile.uid);
    profile.updated_at = now_str();
    let dir = profiles_dir();
    let path = dir.join(format!("{}.json", profile.uid));
    let tmp = dir.join(format!("{}.json.tmp", profile.uid));
    let txt = serde_json::to_string_pretty(profile).map_err(|e| e.to_string())?;
    {
        let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        f.write_all(txt.as_bytes()).map_err(|e| e.to_string())?;
        let _ = f.sync_all();
    }
    fs::rename(&tmp, &path).or_else(|_| {
        let res = fs::write(&path, &txt).map_err(|e| e.to_string());
        let _ = fs::remove_file(&tmp);
        res
    })
}

fn backup_corrupt_profile(path: &PathBuf) {
    if !path.is_file() {
        return;
    }
    let ts = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let mut backup = path.as_os_str().to_os_string();
    backup.push(format!(".corrupt.{}", ts));
    let backup_path = PathBuf::from(backup);
    if !backup_path.exists() {
        let _ = fs::copy(path, &backup_path);
    }
}

fn first_existing_uid() -> Option<String> {
    let dir = profiles_dir();
    let mut paths: Vec<PathBuf> = fs::read_dir(&dir)
        .ok()?
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("json"))
        .collect();
    paths.sort();
    paths
        .into_iter()
        .next()
        .and_then(|p| p.file_stem().and_then(|s| s.to_str()).map(|s| s.to_string()))
}

pub fn list_profiles() -> Vec<ProfileSummary> {
    let dir = profiles_dir();
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        let mut paths: Vec<PathBuf> = entries
            .filter_map(|e| e.ok().map(|x| x.path()))
            .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("json"))
            .collect();
        paths.sort();
        for p in paths {
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(prof) = serde_json::from_str::<Profile>(&raw) {
                    out.push(ProfileSummary {
                        uid: prof.uid,
                        nickname: prof.nickname,
                        server: prof.server,
                        is_demo: prof.is_demo,
                        count: prof.records.len(),
                        updated_at: prof.updated_at,
                    });
                }
            }
        }
    }
    if out.is_empty() {
        // Start clean with 0 records (no fake demo data!)
        let mut blank = Profile {
            uid: "JP-MAIN".to_string(),
            server: "JP".to_string(),
            nickname: "メインアカウント (JP)".to_string(),
            is_demo: false,
            updated_at: now_str(),
            records: Vec::new(),
        };
        let _ = save_profile(&mut blank);
        out.push(ProfileSummary {
            uid: blank.uid,
            nickname: blank.nickname,
            server: blank.server,
            is_demo: false,
            count: 0,
            updated_at: blank.updated_at,
        });
    }
    out
}

/// Read-only profile loader for GET endpoints:
/// - Never creates ghost profile files on disk for arbitrary `?uid=...` queries.
/// - Never overwrites a corrupt JSON file (backs it up to `.corrupt.<ts>` instead).
/// - Avoids parsing all profiles when a specific `uid` is requested.
pub fn load_profile_readonly(uid: Option<&str>) -> Profile {
    let target = match uid.map(str::trim).filter(|s| !s.is_empty()) {
        Some(u) => sanitize_uid(u),
        None => first_existing_uid().unwrap_or_else(|| "JP-MAIN".to_string()),
    };
    let path = profiles_dir().join(format!("{}.json", target));
    if path.is_file() {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(prof) = serde_json::from_str::<Profile>(&raw) {
                return prof;
            }
        }
        // Corrupt file: preserve it safely without overwriting!
        backup_corrupt_profile(&path);
        return Profile {
            uid: target.clone(),
            server: "JP".to_string(),
            nickname: format!("{} (資料待修復)", target),
            is_demo: false,
            updated_at: now_str(),
            records: Vec::new(),
        };
    }
    // Requested UID does not exist: fall back to first existing profile if any, without writing disk
    if uid.is_some() {
        if let Some(existing) = first_existing_uid() {
            let ep = profiles_dir().join(format!("{}.json", existing));
            if let Ok(raw) = fs::read_to_string(&ep) {
                if let Ok(prof) = serde_json::from_str::<Profile>(&raw) {
                    return prof;
                }
            }
        }
    }
    Profile {
        uid: target.clone(),
        server: "JP".to_string(),
        nickname: if target == "JP-MAIN" {
            "メインアカウント (JP)".to_string()
        } else {
            target
        },
        is_demo: false,
        updated_at: now_str(),
        records: Vec::new(),
    }
}

/// Loader for write operations (call inside `with_profile_lock`).
/// Preserves corrupt files via backup instead of silently clobbering them with a blank file.
pub fn load_profile(uid: Option<&str>) -> Profile {
    let target = match uid.map(str::trim).filter(|s| !s.is_empty()) {
        Some(u) => sanitize_uid(u),
        None => first_existing_uid().unwrap_or_else(|| "JP-MAIN".to_string()),
    };
    let path = profiles_dir().join(format!("{}.json", target));
    if path.is_file() {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(prof) = serde_json::from_str::<Profile>(&raw) {
                return prof;
            }
        }
        backup_corrupt_profile(&path);
    }
    Profile {
        uid: target.clone(),
        server: "JP".to_string(),
        nickname: target,
        is_demo: false,
        updated_at: now_str(),
        records: Vec::new(),
    }
}

pub fn normalize_record_time(t: &str) -> String {
    let s = t.trim();
    if s.is_empty() {
        return String::new();
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S") {
        return dt.format("%Y-%m-%d %H:%M:%S").to_string();
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M") {
        return dt.format("%Y-%m-%d %H:%M").to_string();
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y/%m/%d %H:%M:%S") {
        return dt.format("%Y-%m-%d %H:%M:%S").to_string();
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y/%m/%d %H:%M") {
        return dt.format("%Y-%m-%d %H:%M").to_string();
    }
    s.to_string()
}

fn parse_ocr_id_parts(id: &str) -> Option<(i64, usize)> {
    // Format: r-<batch_ts_ms>-<row_idx>
    let rest = id.strip_prefix("r-")?;
    let (ts_s, idx_s) = rest.rsplit_once('-')?;
    let ts = ts_s.parse::<i64>().ok()?;
    let idx = idx_s.parse::<usize>().ok()?;
    Some((ts, idx))
}

/// Sort records in true chronological order (oldest -> newest).
/// Because OCR scans Page 1 (newest) first and deeper pages (older) later,
/// within the SAME timestamp minute (`YYYY-MM-DD HH:MM`), an EARLIER scan batch
/// (smaller `batch_ts`) is NEWER than a LATER scan batch (larger `batch_ts`),
/// while within the same batch a larger `idx` is NEWER (already reversed per page).
pub fn sort_profile_records(records: &mut [GachaRecord]) {
    records.sort_by(|a, b| {
        let key_a = if a.time.is_empty() {
            "9999-99-99 99:99:99".to_string()
        } else if a.time.len() == 16 {
            format!("{}:00", a.time)
        } else {
            a.time.clone()
        };
        let key_b = if b.time.is_empty() {
            "9999-99-99 99:99:99".to_string()
        } else if b.time.len() == 16 {
            format!("{}:00", b.time)
        } else {
            b.time.clone()
        };
        key_a.cmp(&key_b).then_with(|| {
            match (parse_ocr_id_parts(&a.id), parse_ocr_id_parts(&b.id)) {
                (Some((ts_a, idx_a)), Some((ts_b, idx_b))) => {
                    // Larger batch_ts = scanned later = older page -> comes FIRST
                    ts_b.cmp(&ts_a).then_with(|| idx_a.cmp(&idx_b))
                }
                _ => a.id.cmp(&b.id),
            }
        })
    });
}

/// Snap a newly OCR-detected UID (e.g. `JP-849188003293`) to an existing profile
/// if the numeric part has the same length (>= 8) and differs by at most 2 digits
/// (prevents 1-digit OCR slips like 3<->8 from spawning duplicate ghost profiles).
pub fn resolve_similar_existing_uid(detected_uid: &str) -> (String, bool) {
    let clean = sanitize_uid(detected_uid);
    let profiles = list_profiles();
    if profiles.iter().any(|p| p.uid == clean) {
        return (clean, false);
    }
    let det_digits: String = clean.chars().filter(|c| c.is_ascii_digit()).collect();
    if det_digits.len() < 8 {
        return (clean, false);
    }
    let mut best: Option<(usize, usize, String)> = None; // (hamming_dist, record_count, uid)
    for p in profiles {
        let p_digits: String = p.uid.chars().filter(|c| c.is_ascii_digit()).collect();
        if p_digits.len() != det_digits.len() {
            continue;
        }
        let dist = det_digits
            .bytes()
            .zip(p_digits.bytes())
            .filter(|(a, b)| a != b)
            .count();
        if dist <= 2 {
            let better = match &best {
                None => true,
                Some((bd, bc, _)) => dist < *bd || (dist == *bd && p.count > *bc),
            };
            if better {
                best = Some((dist, p.count, p.uid));
            }
        }
    }
    if let Some((_, _, matched_uid)) = best {
        (matched_uid, true)
    } else {
        (clean, false)
    }
}

pub type SigCounts = HashMap<(String, String, String), usize>;

pub fn build_sig_counts(profile: &Profile) -> SigCounts {
    let mut counts: SigCounts = HashMap::new();
    for r in &profile.records {
        let t = normalize_record_time(&r.time);
        if t.is_empty() {
            continue;
        }
        let sig = (r.pool_id.clone(), t, r.name.trim().to_string());
        *counts.entry(sig).or_insert(0) += 1;
    }
    counts
}

pub fn merge_records(profile: &mut Profile, incoming: Vec<GachaRecord>) -> Result<usize, String> {
    merge_records_with_budget(profile, incoming, None).map(|(added, _)| added)
}

/// Merge incoming records into `profile`, returning `(added_count, existing_duplicate_hits)`.
/// Uses multiset (frequency) matching instead of a plain HashSet so multiple identical
/// items pulled in the SAME minute (e.g. two identical ★3 animas in one 10-pull) are NEVER dropped!
#[allow(dead_code)]
pub fn merge_records_detailed(profile: &mut Profile, incoming: Vec<GachaRecord>) -> Result<(usize, usize), String> {
    merge_records_with_budget(profile, incoming, None)
}

/// Merge incoming records using an optional session-level `existing_budget` snapshot taken
/// BEFORE an OCR scan started. Records consumed from `existing_budget` are counted as
/// `existing_duplicate_hits`; any additional occurrences (including same-minute duplicates
/// across adjacent pages in the same scan session) are preserved without loss.
pub fn merge_records_with_budget(
    profile: &mut Profile,
    incoming: Vec<GachaRecord>,
    existing_budget: Option<&mut SigCounts>,
) -> Result<(usize, usize), String> {
    let valid_pools: HashSet<&str> = POOLS.iter().map(|p| p.id).collect();
    let mut seen_ids: HashSet<String> = profile.records.iter().map(|r| r.id.clone()).collect();
    let mut local_budget = if existing_budget.is_none() {
        build_sig_counts(profile)
    } else {
        HashMap::new()
    };
    let budget: &mut SigCounts = match existing_budget {
        Some(b) => b,
        None => &mut local_budget,
    };

    let mut added = 0usize;
    let mut existing_hits = 0usize;
    let base_ts = next_monotonic_batch_ts();
    for (idx, mut rec) in incoming.into_iter().enumerate() {
        if !valid_pools.contains(rec.pool_id.as_str()) {
            rec.pool_id = "character_event".to_string();
        }
        rec.name = rec.name.trim().to_string();
        rec.time = normalize_record_time(&rec.time);
        rec.banner_name = rec.banner_name.trim().to_string();

        // Reject OCR rows without valid timestamp or empty name
        if rec.source.contains("ocr") && (rec.time.is_empty() || rec.name.is_empty()) {
            continue;
        }
        if rec.name.is_empty() {
            rec.name = "不明アイテム".to_string();
        }
        if rec.rank < 3 || rec.rank > 5 {
            rec.rank = 3;
        }
        if rec.id.trim().is_empty() {
            rec.id = format!("r-{}-{:04}", base_ts, idx);
        }
        if seen_ids.contains(&rec.id) {
            existing_hits += 1;
            continue;
        }
        if !rec.time.is_empty() {
            let sig = (rec.pool_id.clone(), rec.time.clone(), rec.name.clone());
            if let Some(rem) = budget.get_mut(&sig) {
                if *rem > 0 {
                    *rem -= 1;
                    existing_hits += 1;
                    // Backfill banner_name on existing record if it was missing
                    if !rec.banner_name.is_empty() {
                        if let Some(ex) = profile.records.iter_mut().find(|r| {
                            r.pool_id == rec.pool_id
                                && normalize_record_time(&r.time) == rec.time
                                && r.name.trim() == rec.name
                                && r.banner_name.trim().is_empty()
                        }) {
                            ex.banner_name = rec.banner_name.clone();
                        }
                    }
                    continue;
                }
            }
        }
        seen_ids.insert(rec.id.clone());
        profile.records.push(rec);
        added += 1;
    }

    sort_profile_records(&mut profile.records);

    if added > 0 && profile.is_demo {
        profile.is_demo = false;
    }
    save_profile(profile)?;
    Ok((added, existing_hits))
}

pub fn delete_record(profile: &mut Profile, record_id: &str) -> Result<bool, String> {
    let before = profile.records.len();
    profile.records.retain(|r| r.id != record_id);
    if profile.records.len() != before {
        save_profile(profile)?;
        Ok(true)
    } else {
        Ok(false)
    }
}

pub fn generate_demo_profile() -> Profile {
    let base = NaiveDateTime::parse_from_str("2026-12-16 20:00:00", "%Y-%m-%d %H:%M:%S")
        .unwrap_or_else(|_| Local::now().naive_local());
    let mut records = Vec::new();
    let mut seq = 1usize;

    let four_chars = ["テララ", "ノノ", "ミミ", "シャオ", "リリィ", "ルルカ", "星影の短剣", "碧風の弓"];
    let three_items = ["新芽の剣", "星屑の杖", "旅人の弓", "蒼穹の槍", "白羽の護符", "木霊の鈴"];

    let mut add_pool = |pool_id: &str, count: usize, fives: &[(usize, &str, bool)], day_off: i64| {
        let mut t = base - Duration::days(day_off);
        for i in 1..=count {
            t += Duration::seconds(11);
            let (name, rank, is_up) = if let Some((_, n, up)) = fives.iter().find(|(p, _, _)| *p == i) {
                ((*n).to_string(), 5u8, *up)
            } else if i % 10 == 0 || (i % 9 == 4 && i > 10) {
                (four_chars[(i + seq) % four_chars.len()].to_string(), 4u8, false)
            } else {
                (three_items[(i * 3 + seq) % three_items.len()].to_string(), 3u8, false)
            };
            records.push(GachaRecord {
                id: format!("demo-{:06}", seq),
                pool_id: pool_id.to_string(),
                name,
                rank,
                is_up,
                time: t.format("%Y-%m-%d %H:%M:%S").to_string(),
                source: "demo".to_string(),
                banner_name: String::new(),
            });
            seq += 1;
        }
    };

    add_pool("character_event", 162, &[(42, "アビー（限定）", true), (114, "ハナユメ", false), (143, "ルル（限定）", true)], 12);
    add_pool("weapon_event", 64, &[(51, "星海の歌・専用星具", true)], 6);
    add_pool("standard", 95, &[(72, "シャルル", false)], 18);
    add_pool("beginner", 40, &[(36, "ハナユメ", false)], 20);

    Profile {
        uid: "JP-DEMO".to_string(),
        server: "JP".to_string(),
        nickname: "デモデータ (見本)".to_string(),
        is_demo: true,
        updated_at: now_str(),
        records,
    }
}

pub fn compute_analytics(profile: &Profile) -> Value {
    let mut sorted_records = profile.records.clone();
    sort_profile_records(&mut sorted_records);
    let total_pulls = sorted_records.len();
    let mut total_5 = 0usize;
    let mut total_4 = 0usize;
    let mut total_3 = 0usize;
    let mut all_5_pities: Vec<usize> = Vec::new();
    let mut pools_out = Vec::new();

    for pool in POOLS {
        let mut pity = 0usize;
        let mut c4 = 0usize;
        let mut c3 = 0usize;
        let mut fives = Vec::new();
        let mut count = 0usize;

        for r in sorted_records.iter().filter(|r| r.pool_id == pool.id) {
            count += 1;
            pity += 1;
            match r.rank {
                5 => {
                    fives.push(json!({
                        "name": r.name,
                        "pity": pity,
                        "is_up": r.is_up,
                        "time": r.time,
                        "pull_index": count
                    }));
                    all_5_pities.push(pity);
                    pity = 0;
                }
                4 => c4 += 1,
                _ => c3 += 1,
            }
        }

        let c5 = fives.len();
        total_5 += c5;
        total_4 += c4;
        total_3 += c3;
        let avg_5 = if c5 > 0 {
            let sum: usize = fives.iter().filter_map(|x| x["pity"].as_u64()).map(|v| v as usize).sum();
            ((sum as f64 / c5 as f64) * 10.0).round() / 10.0
        } else {
            0.0
        };
        let rate_5 = if count > 0 { ((c5 as f64 / count as f64) * 10000.0).round() / 100.0 } else { 0.0 };
        let rate_4 = if count > 0 { ((c4 as f64 / count as f64) * 10000.0).round() / 100.0 } else { 0.0 };
        fives.reverse();

        pools_out.push(json!({
            "id": pool.id,
            "name_jp": pool.name_jp,
            "name_zh": pool.name_zh,
            "pity_hard": pool.pity_hard,
            "pity_soft": pool.pity_soft,
            "color": pool.color,
            "accent": pool.accent,
            "total": count,
            "current_pity": pity,
            "count_5": c5,
            "count_4": c4,
            "count_3": c3,
            "rate_5": rate_5,
            "rate_4": rate_4,
            "avg_5_pity": avg_5,
            "five_stars": fives,
        }));
    }

    let overall_avg = if !all_5_pities.is_empty() {
        let sum: usize = all_5_pities.iter().sum();
        ((sum as f64 / all_5_pities.len() as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };
    let overall_rate_5 = if total_pulls > 0 {
        ((total_5 as f64 / total_pulls as f64) * 10000.0).round() / 100.0
    } else {
        0.0
    };

    let (luck_grade, luck_label) = if all_5_pities.is_empty() {
        ("-", "まだ記録がありません")
    } else if overall_avg <= 38.0 {
        ("SSS", "星海の愛し子（超神引き）")
    } else if overall_avg <= 50.0 {
        ("S", "幸運の旅人（強運）")
    } else if overall_avg <= 62.0 {
        ("A", "安定した星運（やや欧）")
    } else if overall_avg <= 70.0 {
        ("B", "標準的な確率（平均）")
    } else {
        ("C", "天井の守護者（次回に期待）")
    };

    let mut banner_map: HashMap<String, (usize, String)> = HashMap::new();
    for r in &sorted_records {
        let bn = r.banner_name.trim();
        if !bn.is_empty() {
            let entry = banner_map.entry(bn.to_string()).or_insert((0, r.pool_id.clone()));
            entry.0 += 1;
        }
    }
    let mut banner_stats: Vec<Value> = banner_map
        .into_iter()
        .map(|(name, (count, pool_id))| json!({ "name": name, "count": count, "pool_id": pool_id }))
        .collect();
    banner_stats.sort_by(|a, b| b["count"].as_u64().cmp(&a["count"].as_u64()));

    let recent: Vec<&GachaRecord> = sorted_records.iter().rev().take(3000).collect();

    json!({
        "uid": profile.uid,
        "nickname": profile.nickname,
        "server": profile.server,
        "is_demo": profile.is_demo,
        "updated_at": profile.updated_at,
        "summary": {
            "total_pulls": total_pulls,
            "total_5": total_5,
            "total_4": total_4,
            "total_3": total_3,
            "rate_5": overall_rate_5,
            "avg_5_pity": overall_avg,
            "luck_grade": luck_grade,
            "luck_label": luck_label,
        },
        "pools": pools_out,
        "banner_stats": banner_stats,
        "recent_records": recent,
    })
}

pub fn export_uigf(profile: &Profile) -> Value {
    let list: Vec<Value> = profile
        .records
        .iter()
        .map(|r| {
            json!({
                "id": r.id,
                "gacha_type": r.pool_id,
                "banner_name": r.banner_name,
                "name": r.name,
                "rank_type": r.rank.to_string(),
                "time": r.time,
                "is_up": r.is_up,
            })
        })
        .collect();

    json!({
        "info": {
            "export_timestamp": Local::now().timestamp(),
            "export_app": "AzurPromilia Lab",
            "export_app_version": env!("CARGO_PKG_VERSION"),
            "version": "v4.0",
            "game": "azur_promilia",
            "region": profile.server,
            "lang": "ja-jp",
        },
        "azur_promilia": [{
            "uid": profile.uid,
            "timezone": 9,
            "list": list,
        }]
    })
}

pub fn parse_import_json(payload: &Value) -> Result<(Option<String>, Vec<GachaRecord>), String> {
    if let Some(arr) = payload.get("azur_promilia").and_then(|v| v.as_array()) {
        if let Some(first) = arr.first() {
            let uid = first.get("uid").and_then(|v| v.as_str()).map(|s| s.to_string());
            let mut out = Vec::new();
            if let Some(list) = first.get("list").and_then(|v| v.as_array()) {
                for item in list {
                    let rank = item
                        .get("rank_type")
                        .and_then(|v| v.as_str().and_then(|s| s.parse::<u8>().ok()).or_else(|| v.as_u64().map(|n| n as u8)))
                        .or_else(|| item.get("rank").and_then(|v| v.as_u64().map(|n| n as u8)))
                        .unwrap_or(3);
                    out.push(GachaRecord {
                        id: item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        pool_id: item
                            .get("gacha_type")
                            .or_else(|| item.get("pool_id"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("character_event")
                            .to_string(),
                        name: item.get("name").and_then(|v| v.as_str()).unwrap_or("不明").to_string(),
                        rank,
                        is_up: item.get("is_up").and_then(|v| v.as_bool()).unwrap_or(false),
                        time: item.get("time").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        source: "import".to_string(),
                        banner_name: item.get("banner_name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    });
                }
            }
            return Ok((uid, out));
        }
    }

    if let Some(recs) = payload.get("records").and_then(|v| v.as_array()) {
        let uid = payload.get("uid").and_then(|v| v.as_str()).map(|s| s.to_string());
        let parsed: Vec<GachaRecord> = recs
            .iter()
            .filter_map(|v| serde_json::from_value::<GachaRecord>(v.clone()).ok())
            .collect();
        return Ok((uid, parsed));
    }

    Err("サポートされていない JSON 形式です（UIGF v4.0 または AzurPromilia Lab 形式を使用してください）".to_string())
}
