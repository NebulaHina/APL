use base64::Engine as _;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

use crate::gamedata::{avatar_bytes, gamedata_payload};
use crate::wiki::{load_wiki_db, wiki_dir};
use crate::ocr::{
    capture_primary_screen, is_elevated_admin, load_roi, relaunch_as_admin, rgba_to_jpeg_data_url,
    save_roi, scan_history_image, scan_uid_from_image, CaptureController, RoiConfig,
};
use crate::storage::{
    build_sig_counts, compute_analytics, delete_record, export_uigf, generate_demo_profile,
    list_profiles, load_profile, load_profile_readonly, merge_records, merge_records_with_budget,
    parse_import_json, resolve_similar_existing_uid, save_profile, with_profile_lock, GachaRecord,
    Profile, SigCounts, POOLS,
};

const INDEX_HTML: &str = include_str!("../ui/index.html");
const STYLE_CSS: &str = include_str!("../ui/style.css");
const APP_JS: &str = include_str!("../ui/app.js");
const SYNC_ENGINE_PY: &str = include_str!("sync_engine.py");
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const OFFICIAL_GITHUB_REPO: &str = "NebulaHina/APL";
const MAX_JSON_BODY_BYTES: u64 = 32 * 1024 * 1024; // 32 MB cap (allows base64 PNG export)

static SYNC_RUNNING: AtomicBool = AtomicBool::new(false);

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn sha256_file_hex(path: &std::path::Path) -> Result<String, String> {
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{:02x}", b);
    }
    Ok(out)
}

fn fetch_expected_release_sha256(exe_url: &str) -> Option<String> {
    let fname = exe_url.rsplit('/').next()?.trim();
    if fname.is_empty() {
        return None;
    }
    let api_url = format!("https://api.github.com/repos/{}/releases/latest", OFFICIAL_GITHUB_REPO);
    let mut cmd = std::process::Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "-m",
        "12",
        "-H",
        "User-Agent: AzurPromilia-Lab",
        "-H",
        "Accept: application/vnd.github+json",
        &api_url,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let rel: Value = serde_json::from_slice(&out.stdout).ok()?;
    let assets = rel["assets"].as_array()?;
    let mut sums_url: Option<String> = None;
    for a in assets {
        let an = a["name"].as_str().unwrap_or("");
        let dl = a["browser_download_url"].as_str().unwrap_or("");
        if dl == exe_url || an.eq_ignore_ascii_case(fname) {
            if let Some(d) = a["digest"].as_str() {
                if let Some(hex) = d.strip_prefix("sha256:") {
                    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
                        return Some(hex.to_ascii_lowercase());
                    }
                }
            }
        }
        if an.eq_ignore_ascii_case("SHA256SUMS.txt") && dl.starts_with(&format!("https://github.com/{}/releases/download/", OFFICIAL_GITHUB_REPO)) {
            sums_url = Some(dl.to_string());
        }
    }
    if let Some(su) = sums_url {
        let mut sc = std::process::Command::new("curl.exe");
        sc.args(["-fsSL", "-m", "12", "-H", "User-Agent: AzurPromilia-Lab", &su]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            sc.creation_flags(0x08000000);
        }
        if let Ok(sout) = sc.output() {
            if sout.status.success() {
                let txt = String::from_utf8_lossy(&sout.stdout);
                for line in txt.lines() {
                    let mut parts = line.split_whitespace();
                    if let (Some(hash), Some(name)) = (parts.next(), parts.next()) {
                        let clean_name = name.trim_start_matches('*');
                        if clean_name.eq_ignore_ascii_case(fname)
                            && hash.len() == 64
                            && hash.chars().all(|c| c.is_ascii_hexdigit())
                        {
                            return Some(hash.to_ascii_lowercase());
                        }
                    }
                }
            }
        }
    }
    None
}

fn update_config_path() -> std::path::PathBuf {
    crate::storage::app_base_dir().join("data").join("update_config.json")
}

fn read_update_config() -> Value {
    let p = update_config_path();
    let mut cfg = std::fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}));
    if !cfg.is_object() {
        cfg = json!({});
    }
    let auto_check = cfg["auto_check"].as_bool().unwrap_or(true);
    json!({
        "current_version": APP_VERSION,
        "github_repo": OFFICIAL_GITHUB_REPO,
        "auto_check": auto_check
    })
}

fn parse_semver_tuple(v: &str) -> (u64, u64, u64) {
    let s = v.trim().trim_start_matches(['v', 'V']);
    let core = s.split('-').next().unwrap_or(s);
    let mut parts = core.split('.');
    let a = parts.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
    let b = parts.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
    let c = parts.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
    (a, b, c)
}

pub const ICON_PNG: &[u8] = include_bytes!("../assets/icon.png");

fn json_resp(status: u16, val: &Value) -> Response<std::io::Cursor<Vec<u8>>> {
    let body = serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec());
    Response::from_data(body)
        .with_status_code(StatusCode(status))
        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap())
}

fn read_json_body(req: &mut Request) -> Result<Value, String> {
    let mut buf = Vec::new();
    let mut limited = req.as_reader().take(MAX_JSON_BODY_BYTES + 1);
    limited.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    if buf.len() as u64 > MAX_JSON_BODY_BYTES {
        return Err("Request body too large".to_string());
    }
    if buf.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_slice(&buf).map_err(|e| e.to_string())
}

fn query_param<'a>(url: &'a str, key: &str) -> Option<String> {
    let (_, qs) = url.split_once('?')?;
    for pair in qs.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(url_decode(v));
            }
        }
    }
    None
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn url_decode(s: &str) -> String {
    let mut out = Vec::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn app_settings_path() -> std::path::PathBuf {
    crate::storage::app_base_dir().join("data").join("app_settings.json")
}

fn load_app_settings() -> Value {
    let p = app_settings_path();
    if let Ok(raw) = std::fs::read_to_string(&p) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            return v;
        }
    }
    json!({ "data_mode": "local" })
}

fn is_local_only_mode() -> bool {
    load_app_settings()["data_mode"].as_str().unwrap_or("local") == "local"
}

fn dir_stats(dir: &std::path::Path, ext_filter: Option<&str>) -> (usize, u64) {
    let mut cnt = 0usize;
    let mut bytes = 0u64;
    if let Ok(rd) = std::fs::read_dir(dir) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file() {
                if let Some(ext) = ext_filter {
                    if p.extension().and_then(|e| e.to_str()) != Some(ext) {
                        continue;
                    }
                }
                cnt += 1;
                bytes += std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    (cnt, bytes)
}

fn try_read_detail_cache(kind: &str, key1: &str, key2: &str, key3: &str) -> Option<Vec<u8>> {
    let slugs_path = wiki_dir().join("ennead_slugs.json");
    let raw = std::fs::read_to_string(&slugs_path).ok()?;
    let idx: Value = serde_json::from_str(&raw).ok()?;
    let slug_raw = match kind {
        "kibo" => idx["kibo_by_id"][key1]
            .as_str()
            .or_else(|| idx["kibo_by_name"][key2].as_str())
            .or_else(|| idx["kibo_by_codex"][key3].as_str()),
        "gear" => idx["gear_by_name"][key1].as_str(),
        "food" => idx["food_by_name"][key1].as_str(),
        "char" => idx["char_by_name"][key1].as_str(),
        _ => None,
    }?;
    let tail = slug_raw.trim_end_matches('/').rsplit('/').next().unwrap_or(slug_raw);
    let safe: String = tail
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    let cache_path = wiki_dir().join("cache_details").join(format!("{}_{}.json", kind, safe));
    if cache_path.is_file() {
        return std::fs::read(&cache_path).ok();
    }
    None
}

pub fn run_http_server(server: Arc<Server>, capture: CaptureController, port: u16, api_token: String) {
    let token = Arc::new(api_token);
    for req in server.incoming_requests() {
        let cap = capture.clone();
        let tok = Arc::clone(&token);
        std::thread::spawn(move || {
            handle_http_request(req, cap, port, &tok);
        });
    }
}

fn is_valid_host_and_origin(req: &tiny_http::Request, port: u16) -> bool {
    let expected_ip = format!("127.0.0.1:{}", port);
    let expected_local = format!("localhost:{}", port);
    let expected_origin_ip = format!("http://127.0.0.1:{}", port);
    let expected_origin_local = format!("http://localhost:{}", port);

    let mut host_ok = false;
    for h in req.headers() {
        if h.field.equiv("Host") {
            let v = h.value.as_str().trim();
            host_ok = v.eq_ignore_ascii_case(&expected_ip) || v.eq_ignore_ascii_case(&expected_local);
        } else if h.field.equiv("Origin") {
            let v = h.value.as_str().trim();
            if !v.eq_ignore_ascii_case(&expected_origin_ip) && !v.eq_ignore_ascii_case(&expected_origin_local) {
                return false;
            }
        }
    }
    host_ok
}

fn has_valid_api_token(req: &tiny_http::Request, expected_token: &str) -> bool {
    for h in req.headers() {
        if h.field.equiv("X-APL-Token") {
            return constant_time_eq(h.value.as_str().trim().as_bytes(), expected_token.as_bytes());
        }
    }
    false
}

fn is_public_readonly_media(method: &Method, path: &str) -> bool {
    *method == Method::Get
        && (path.starts_with("/api/asset/") || path == "/api/map/image")
}

fn handle_http_request(mut req: tiny_http::Request, capture: CaptureController, port: u16, api_token: &str) {
        let method = req.method().clone();
        let url = req.url().to_string();
        let path = url.split('?').next().unwrap_or("/");

        // 1. Strict Host & Origin check on ALL requests (blocks DNS rebinding & cross-origin attacks)
        if !is_valid_host_and_origin(&req, port) {
            let _ = req.respond(json_resp(403, &json!({"error": "Forbidden host/origin"})));
            return;
        }

        // 2. Require per-launch secret X-APL-Token on all /api/* routes except read-only <img> media
        if path.starts_with("/api/") && !is_public_readonly_media(&method, path) {
            if !has_valid_api_token(&req, api_token) {
                let _ = req.respond(json_resp(403, &json!({"error": "Missing or invalid API token"})));
                return;
            }
        }

        match (&method, path) {
            (Method::Get, "/") => {
                let r = Response::from_string(INDEX_HTML)
                    .with_header(Header::from_bytes(&b"Content-Type"[..], &b"text/html; charset=utf-8"[..]).unwrap());
                let _ = req.respond(r);
            }
            (Method::Get, "/static/style.css") => {
                let r = Response::from_string(STYLE_CSS)
                    .with_header(Header::from_bytes(&b"Content-Type"[..], &b"text/css; charset=utf-8"[..]).unwrap());
                let _ = req.respond(r);
            }
            (Method::Get, "/static/app.js") => {
                let r = Response::from_string(APP_JS)
                    .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/javascript; charset=utf-8"[..]).unwrap());
                let _ = req.respond(r);
            }
            (Method::Get, "/static/icon.png") => {
                let r = Response::from_data(ICON_PNG.to_vec())
                    .with_header(Header::from_bytes(&b"Content-Type"[..], &b"image/png"[..]).unwrap());
                let _ = req.respond(r);
            }
            (Method::Get, p) if p.starts_with("/static/avatars/") && p.ends_with(".png") => {
                let id = &p["/static/avatars/".len()..p.len() - ".png".len()];
                if let Some(bytes) = avatar_bytes(id) {
                    let r = Response::from_data(bytes.to_vec())
                        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"image/png"[..]).unwrap())
                        .with_header(Header::from_bytes(&b"Cache-Control"[..], &b"public, max-age=86400"[..]).unwrap());
                    let _ = req.respond(r);
                } else {
                    let _ = req.respond(json_resp(404, &json!({"error": "Avatar not found"})));
                }
            }
            (Method::Get, "/api/state") => {
                let uid = query_param(&url, "uid");
                let (profiles, profile) = with_profile_lock(|| {
                    (list_profiles(), load_profile_readonly(uid.as_deref()))
                });
                let analytics = compute_analytics(&profile);
                let val = json!({
                    "profiles": profiles,
                    "analytics": analytics,
                    "roi": load_roi(),
                    "capture": capture.status(),
                    "pools": POOLS,
                    "gamedata": gamedata_payload(),
                    "wiki": load_wiki_db(),
                    "is_admin": is_elevated_admin(),
                });
                let _ = req.respond(json_resp(200, &val));
            }
            (Method::Post, "/api/profile/create") => {
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let uid = body["uid"].as_str().unwrap_or("").trim();
                        if uid.is_empty() {
                            json_resp(400, &json!({"error": "UID を入力してください"}))
                        } else {
                            let nickname = body["nickname"].as_str().unwrap_or(uid).trim().to_string();
                            let mut prof = Profile {
                                uid: uid.to_string(),
                                server: "JP".to_string(),
                                nickname: if nickname.is_empty() { uid.to_string() } else { nickname },
                                is_demo: false,
                                updated_at: String::new(),
                                records: Vec::new(),
                            };
                            let save_res = with_profile_lock(|| save_profile(&mut prof));
                            match save_res {
                                Ok(_) => json_resp(200, &json!({"ok": true, "uid": prof.uid})),
                                Err(e) => json_resp(500, &json!({"error": e})),
                            }
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/profile/load-demo") => {
                let mut demo = generate_demo_profile();
                let res = match with_profile_lock(|| save_profile(&mut demo)) {
                    Ok(_) => json_resp(200, &json!({"ok": true, "uid": demo.uid})),
                    Err(e) => json_resp(500, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, p) if p.starts_with("/api/profile/") && p.ends_with("/clear") => {
                let uid = url_decode(&p["/api/profile/".len()..p.len() - "/clear".len()]);
                let res = with_profile_lock(|| {
                    let mut prof = load_profile(Some(&uid));
                    prof.records.clear();
                    prof.is_demo = false;
                    match save_profile(&mut prof) {
                        Ok(_) => json_resp(200, &json!({"ok": true})),
                        Err(e) => json_resp(500, &json!({"error": e})),
                    }
                });
                let _ = req.respond(res);
            }
            (Method::Post, p) if p.starts_with("/api/profile/") && p.ends_with("/delete-record") => {
                let uid = url_decode(&p["/api/profile/".len()..p.len() - "/delete-record".len()]);
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let rec_id = body["id"].as_str().unwrap_or("").trim();
                        if rec_id.is_empty() {
                            json_resp(400, &json!({"error": "Missing record id"}))
                        } else {
                            with_profile_lock(|| {
                                let mut prof = load_profile(Some(&uid));
                                match delete_record(&mut prof, rec_id) {
                                    Ok(deleted) => json_resp(200, &json!({"ok": true, "deleted": deleted, "total": prof.records.len()})),
                                    Err(e) => json_resp(500, &json!({"error": e})),
                                }
                            })
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, p) if p.starts_with("/api/profile/") && p.ends_with("/manual-add") => {
                let uid = url_decode(&p["/api/profile/".len()..p.len() - "/manual-add".len()]);
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let rec = GachaRecord {
                            id: String::new(),
                            pool_id: body["pool_id"].as_str().unwrap_or("character_event").to_string(),
                            name: body["name"].as_str().unwrap_or("不明").to_string(),
                            rank: body["rank"].as_u64().unwrap_or(5) as u8,
                            is_up: body["is_up"].as_bool().unwrap_or(false),
                            time: body["time"].as_str().unwrap_or("").to_string(),
                            source: "manual".to_string(),
                            banner_name: body["banner_name"].as_str().unwrap_or("").to_string(),
                        };
                        with_profile_lock(|| {
                            let mut prof = load_profile(Some(&uid));
                            match merge_records(&mut prof, vec![rec]) {
                                Ok(added) => json_resp(200, &json!({"ok": true, "added": added})),
                                Err(e) => json_resp(500, &json!({"error": e})),
                            }
                        })
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Get, "/api/export/uigf") => {
                let uid = query_param(&url, "uid");
                let prof = with_profile_lock(|| load_profile_readonly(uid.as_deref()));
                let data = export_uigf(&prof);
                let body = serde_json::to_vec_pretty(&data).unwrap_or_default();
                let disp = format!("attachment; filename=\"azurpromilia_lab_{}_uigf.json\"", prof.uid);
                let r = Response::from_data(body)
                    .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap())
                    .with_header(Header::from_bytes(&b"Content-Disposition"[..], disp.as_bytes()).unwrap());
                let _ = req.respond(r);
            }
            (Method::Post, "/api/import/json") => {
                let uid_q = query_param(&url, "uid");
                let res = match read_json_body(&mut req) {
                    Ok(body) => match parse_import_json(&body) {
                        Ok((parsed_uid, recs)) => {
                            let target = uid_q.or(parsed_uid).unwrap_or_else(|| "JP-IMPORT".to_string());
                            with_profile_lock(|| {
                                let mut prof = load_profile(Some(&target));
                                match merge_records(&mut prof, recs) {
                                    Ok(added) => json_resp(200, &json!({"ok": true, "uid": prof.uid, "added": added, "total": prof.records.len()})),
                                    Err(e) => json_resp(500, &json!({"error": e})),
                                }
                            })
                        }
                        Err(e) => json_resp(400, &json!({"error": e})),
                    },
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/roi") => {
                let res = match read_json_body(&mut req)
                    .and_then(|v| serde_json::from_value::<RoiConfig>(v).map_err(|e| e.to_string()))
                    .and_then(|cfg| save_roi(&cfg))
                {
                    Ok(saved) => json_resp(200, &serde_json::to_value(saved).unwrap()),
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/capture/screen") => {
                let res = match capture_primary_screen() {
                    Ok(img) => {
                        let (w, h) = img.dimensions();
                        match rgba_to_jpeg_data_url(&img, 1280) {
                            Ok(url) => json_resp(200, &json!({"width": w, "height": h, "image": url})),
                            Err(e) => json_resp(500, &json!({"error": e})),
                        }
                    }
                    Err(e) => json_resp(500, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/capture/detect-uid") => {
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let raw_url = body["image"].as_str().unwrap_or("");
                        let auto_create = body["auto_create"].as_bool().unwrap_or(true);
                        let img_res = if !raw_url.is_empty() {
                            let b64 = raw_url.split_once(',').map(|(_, b)| b).unwrap_or(raw_url);
                            base64::engine::general_purpose::STANDARD
                                .decode(b64)
                                .map_err(|e| e.to_string())
                                .and_then(|bytes| image::load_from_memory(&bytes).map_err(|e| e.to_string()))
                                .map(|d| d.to_rgba8())
                        } else {
                            capture_primary_screen()
                        };
                        match img_res {
                            Ok(rgba) => {
                                let roi = load_roi();
                                let (uid_opt, uid_text) = scan_uid_from_image(&rgba, &roi);
                                if let Some(raw_uid) = uid_opt {
                                    let (uid_str, snapped) = resolve_similar_existing_uid(&raw_uid);
                                    let existing = list_profiles().iter().any(|p| p.uid == uid_str);
                                    if auto_create && !existing {
                                        let mut prof = Profile {
                                            uid: uid_str.clone(),
                                            server: "JP".to_string(),
                                            nickname: uid_str.clone(),
                                            is_demo: false,
                                            updated_at: String::new(),
                                            records: Vec::new(),
                                        };
                                        let _ = save_profile(&mut prof);
                                    }
                                    json_resp(200, &json!({
                                        "ok": true,
                                        "uid": uid_str,
                                        "raw_uid": raw_uid,
                                        "snapped": snapped,
                                        "uid_text": uid_text,
                                        "created": auto_create && !existing
                                    }))
                                } else {
                                    json_resp(200, &json!({
                                        "ok": false,
                                        "uid": null,
                                        "uid_text": uid_text,
                                        "error": "未在 UID 框內識別到有效數字（請拖曳綠色 UID 框對齊畫面上的 UID）"
                                    }))
                                }
                            }
                            Err(e) => json_resp(400, &json!({"error": e})),
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/capture/scan-image") => {
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let raw_url = body["image"].as_str().unwrap_or("");
                        let b64 = raw_url.split_once(',').map(|(_, b)| b).unwrap_or(raw_url);
                        let pool_id = body["pool_id"].as_str().unwrap_or("character_event").to_string();
                        let uid = body["uid"].as_str().map(|s| s.to_string());
                        let save_flag = body["save"].as_bool().unwrap_or(false);
                        let auto_uid = body["auto_uid"].as_bool().unwrap_or(true);
                        let auto_pool = body["auto_pool"].as_bool().unwrap_or(true);
                        match base64::engine::general_purpose::STANDARD
                            .decode(b64)
                            .map_err(|e| e.to_string())
                            .and_then(|bytes| image::load_from_memory(&bytes).map_err(|e| e.to_string()))
                        {
                            Ok(dyn_img) => {
                                let rgba = dyn_img.to_rgba8();
                                let roi = load_roi();
                                match scan_history_image(&rgba, &roi, &pool_id, auto_pool) {
                                    Ok(mut result) => {
                                        let mut added = 0usize;
                                        let mut saved_uid = uid.clone();
                                        if save_flag {
                                            let recs: Vec<GachaRecord> =
                                                serde_json::from_value(result["records"].clone()).unwrap_or_default();
                                            let target_uid = if auto_uid {
                                                result["detected_uid"]
                                                    .as_str()
                                                    .map(|s| s.to_string())
                                                    .or(uid.clone())
                                            } else {
                                                uid.clone()
                                            };
                                            if let Some(ref tu) = target_uid {
                                                let exists = list_profiles().iter().any(|p| p.uid == *tu);
                                                if !exists {
                                                    let mut new_p = Profile {
                                                        uid: tu.clone(),
                                                        server: "JP".to_string(),
                                                        nickname: tu.clone(),
                                                        is_demo: false,
                                                        updated_at: String::new(),
                                                        records: Vec::new(),
                                                    };
                                                    let _ = save_profile(&mut new_p);
                                                }
                                            }
                                            saved_uid = target_uid.clone();
                                            let mut prof = load_profile(target_uid.as_deref());
                                            added = merge_records(&mut prof, recs).unwrap_or(0);
                                        }
                                        result["added"] = json!(added);
                                        result["saved_uid"] = json!(saved_uid);
                                        json_resp(200, &result)
                                    }
                                    Err(e) => json_resp(500, &json!({"error": e})),
                                }
                            }
                            Err(e) => json_resp(400, &json!({"error": e})),
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/roi/reset") => {
                let def = RoiConfig::default();
                let res = match save_roi(&def) {
                    Ok(saved) => json_resp(200, &serde_json::to_value(saved).unwrap()),
                    Err(e) => json_resp(500, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/capture/start") => {
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let uid = body["uid"].as_str().map(|s| s.to_string());
                        let pool_id = body["pool_id"].as_str().unwrap_or("character_event").to_string();
                        let max_pages = body["max_pages"].as_u64().unwrap_or(50).clamp(1, 999) as usize;
                        let stop_on_caught_up = body["stop_on_caught_up"].as_bool().unwrap_or(true);
                        let watch_only = body["watch_only"].as_bool().unwrap_or(false);
                        let auto_uid = body["auto_uid"].as_bool().unwrap_or(true);
                        let auto_pool = body["auto_pool"].as_bool().unwrap_or(true);
                        let scan_all_pools = body["scan_all_pools"].as_bool().unwrap_or(false);
                        let scan_to_end = body["scan_to_end"].as_bool().unwrap_or(false);
                        let roi = load_roi();
                        let session_budgets: Arc<std::sync::Mutex<std::collections::HashMap<String, SigCounts>>> =
                            Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
                        match capture.start_auto(roi, pool_id, max_pages, stop_on_caught_up, watch_only, auto_uid, auto_pool, scan_all_pools, scan_to_end, move |det_uid, recs| {
                            with_profile_lock(|| {
                                let target = det_uid.or_else(|| uid.clone());
                                let mut prof = load_profile(target.as_deref());
                                let budget_key = prof.uid.clone();
                                let mut guard = session_budgets.lock().unwrap_or_else(|e| e.into_inner());
                                let budget = guard.entry(budget_key).or_insert_with(|| build_sig_counts(&prof));
                                merge_records_with_budget(&mut prof, recs, Some(budget)).unwrap_or((0, 0))
                            })
                        }) {
                            Ok(()) => json_resp(200, &json!({"ok": true, "capture": capture.status()})),
                            Err(e) => json_resp(409, &json!({"ok": false, "error": e, "capture": capture.status()})),
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Post, "/api/capture/stop") => {
                capture.stop();
                let _ = req.respond(json_resp(200, &json!({"ok": true, "capture": capture.status()})));
            }
            (Method::Post, "/api/system/relaunch-admin") => {
                match relaunch_as_admin() {
                    Ok(()) => {
                        let _ = req.respond(json_resp(200, &json!({"ok": true})));
                        std::thread::spawn(|| {
                            std::thread::sleep(std::time::Duration::from_millis(350));
                            std::process::exit(0);
                        });
                    }
                    Err(e) => {
                        let _ = req.respond(json_resp(400, &json!({"ok": false, "error": e})));
                    }
                }
            }
            (Method::Get, "/api/wiki") | (Method::Post, "/api/wiki/reload") => {
                let _ = req.respond(json_resp(200, &load_wiki_db()));
            }
            (Method::Get, "/api/wiki/kibos-full") => {
                let p = wiki_dir().join("kibos_full.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!([])));
                    }
                }
            }
            (Method::Get, "/api/wiki/gear-opt") => {
                let p = wiki_dir().join("gear_opt_data.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({})));
                    }
                }
            }
            (Method::Get, "/api/wiki/kibo-duel-meta") => {
                let p = wiki_dir().join("kibo_duel_meta.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({})));
                    }
                }
            }
            (Method::Get, "/api/wiki/zh-dict") => {
                let p = wiki_dir().join("zh_dict.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({})));
                    }
                }
            }
            (Method::Get, "/api/wiki/ennead") => {
                let p = wiki_dir().join("ennead_data.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({
                            "animas": [], "factors": [], "factor_types": [], "blessings": [], "food": [], "food_types": []
                        })));
                    }
                }
            }
            (Method::Get, "/api/wiki/ennead-tools") => {
                let p = wiki_dir().join("ennead_tools.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({})));
                    }
                }
            }
            (Method::Get, "/api/wiki/kibo-detail") => {
                let kid = query_param(&url, "id").unwrap_or_default();
                let kname = query_param(&url, "name").unwrap_or_default();
                let kno = query_param(&url, "no").unwrap_or_default();
                if let Some(cached) = try_read_detail_cache("kibo", &kid, &kname, &kno) {
                    let r = Response::from_data(cached)
                        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                    let _ = req.respond(r);
                    return;
                }
                if is_local_only_mode() {
                    let _ = req.respond(json_resp(200, &json!({"error": "offline_missing", "offline_missing": true})));
                    return;
                }
                let script = wiki_dir().join("detail_fetcher.py");
                let mut cmd = std::process::Command::new("python");
                cmd.env("PYTHONIOENCODING", "utf-8")
                    .arg(&script)
                    .arg("kibo")
                    .arg(&kid)
                    .arg(&kname)
                    .arg(&kno);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                match cmd.output() {
                    Ok(out) if !out.stdout.is_empty() => {
                        let r = Response::from_data(out.stdout)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    _ => {
                        let _ = req.respond(json_resp(200, &json!({"error": "detail fetch failed"})));
                    }
                }
            }
            (Method::Get, "/api/wiki/gear-detail") => {
                let gname = query_param(&url, "name").unwrap_or_default();
                if let Some(cached) = try_read_detail_cache("gear", &gname, "", "") {
                    let r = Response::from_data(cached)
                        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                    let _ = req.respond(r);
                    return;
                }
                if is_local_only_mode() {
                    let _ = req.respond(json_resp(200, &json!({"error": "offline_missing", "offline_missing": true})));
                    return;
                }
                let script = wiki_dir().join("detail_fetcher.py");
                let mut cmd = std::process::Command::new("python");
                cmd.env("PYTHONIOENCODING", "utf-8")
                    .arg(&script)
                    .arg("gear")
                    .arg(&gname);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                match cmd.output() {
                    Ok(out) if !out.stdout.is_empty() => {
                        let r = Response::from_data(out.stdout)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    _ => {
                        let _ = req.respond(json_resp(200, &json!({"error": "detail fetch failed"})));
                    }
                }
            }
            (Method::Get, "/api/wiki/food-detail") => {
                let fname = query_param(&url, "name").unwrap_or_default();
                if let Some(cached) = try_read_detail_cache("food", &fname, "", "") {
                    let r = Response::from_data(cached)
                        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                    let _ = req.respond(r);
                    return;
                }
                if is_local_only_mode() {
                    let _ = req.respond(json_resp(200, &json!({"error": "offline_missing", "offline_missing": true})));
                    return;
                }
                let script = wiki_dir().join("detail_fetcher.py");
                let mut cmd = std::process::Command::new("python");
                cmd.env("PYTHONIOENCODING", "utf-8")
                    .arg(&script)
                    .arg("food")
                    .arg(&fname);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                match cmd.output() {
                    Ok(out) if !out.stdout.is_empty() => {
                        let r = Response::from_data(out.stdout)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    _ => {
                        let _ = req.respond(json_resp(200, &json!({"error": "detail fetch failed"})));
                    }
                }
            }
            (Method::Get, "/api/wiki/char-detail") => {
                let cname = query_param(&url, "name").unwrap_or_default();
                if let Some(cached) = try_read_detail_cache("char", &cname, "", "") {
                    let r = Response::from_data(cached)
                        .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                    let _ = req.respond(r);
                    return;
                }
                if is_local_only_mode() {
                    let _ = req.respond(json_resp(200, &json!({"error": "offline_missing", "offline_missing": true})));
                    return;
                }
                let script = wiki_dir().join("detail_fetcher.py");
                let mut cmd = std::process::Command::new("python");
                cmd.env("PYTHONIOENCODING", "utf-8")
                    .arg(&script)
                    .arg("char")
                    .arg(&cname);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                match cmd.output() {
                    Ok(out) if !out.stdout.is_empty() => {
                        let r = Response::from_data(out.stdout)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    _ => {
                        let _ = req.respond(json_resp(200, &json!({"error": "detail fetch failed"})));
                    }
                }
            }
            (Method::Get, "/api/wiki/market") => {
                let p = wiki_dir().join("market_data.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({
                            "tags": [], "sets": [], "quality": [], "items": []
                        })));
                    }
                }
            }
            (Method::Get, "/api/wiki/eggs") => {
                let p = wiki_dir().join("eggs_data.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({
                            "eggs": [], "kiboList": [], "defaultEgg": "e008", "defaultKibo": "500037"
                        })));
                    }
                }
            }
            (Method::Get, "/api/wiki/egg-routes") => {
                let p = wiki_dir().join("egg_routes_data.json");
                match std::fs::read(&p) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({
                            "routes": [], "links": [], "others": []
                        })));
                    }
                }
            }
            (Method::Get, "/api/sync/status") => {
                let p = wiki_dir().join("sync_status.json");
                match std::fs::read_to_string(&p) {
                    Ok(txt) => {
                        let stale = !SYNC_RUNNING.load(Ordering::SeqCst)
                            && std::fs::metadata(&p)
                                .and_then(|m| m.modified())
                                .ok()
                                .and_then(|t| t.elapsed().ok())
                                .map(|d| d.as_secs() > 300)
                                .unwrap_or(false);
                        let mut val = serde_json::from_str::<Value>(&txt).unwrap_or_else(|_| json!({
                            "running": false,
                            "stage": "idle",
                            "progress": 0,
                            "logs": [],
                            "error": null,
                            "summary": {},
                            "last_sync_at": null
                        }));
                        if stale && val["running"].as_bool().unwrap_or(false) {
                            val["running"] = json!(false);
                            val["stage"] = json!("idle");
                            let _ = std::fs::write(&p, serde_json::to_string_pretty(&val).unwrap_or_default());
                        }
                        let _ = req.respond(json_resp(200, &val));
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(200, &json!({
                            "running": false,
                            "stage": "idle",
                            "progress": 0,
                            "logs": [],
                            "error": null,
                            "summary": {},
                            "last_sync_at": null
                        })));
                    }
                }
            }
            (Method::Get, "/api/app/update/config") => {
                let _ = req.respond(json_resp(200, &read_update_config()));
            }
            (Method::Post, "/api/app/update/config") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                // Security: lock update source to official repository to prevent supply-chain hijack
                let auto_check = body["auto_check"].as_bool().unwrap_or(true);
                let cfg = json!({
                    "github_repo": OFFICIAL_GITHUB_REPO,
                    "auto_check": auto_check
                });
                let p = update_config_path();
                if let Some(parent) = p.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = std::fs::write(&p, serde_json::to_string_pretty(&cfg).unwrap_or_default());
                let _ = req.respond(json_resp(200, &read_update_config()));
            }
            (Method::Get, "/api/app/update/check") => {
                let cfg = read_update_config();
                let repo = cfg["github_repo"].as_str().unwrap_or("").to_string();
                if repo.is_empty() {
                    let _ = req.respond(json_resp(200, &json!({
                        "ok": true,
                        "configured": false,
                        "current_version": APP_VERSION,
                        "has_update": false,
                        "github_repo": ""
                    })));
                } else {
                    let api_url = format!("https://api.github.com/repos/{}/releases/latest", repo);
                    let mut cmd = std::process::Command::new("curl.exe");
                    cmd.args([
                        "-fsSL",
                        "-m",
                        "12",
                        "-H",
                        "User-Agent: AzurPromilia-Lab",
                        "-H",
                        "Accept: application/vnd.github+json",
                        &api_url,
                    ]);
                    #[cfg(windows)]
                    {
                        use std::os::windows::process::CommandExt;
                        cmd.creation_flags(0x08000000);
                    }
                    match cmd.output() {
                        Ok(out) if out.status.success() => {
                            let txt = String::from_utf8_lossy(&out.stdout);
                            if let Ok(rel) = serde_json::from_str::<Value>(&txt) {
                                let tag = rel["tag_name"].as_str().unwrap_or("").to_string();
                                let has_update = !tag.is_empty() && parse_semver_tuple(&tag) > parse_semver_tuple(APP_VERSION);
                                let mut exe_url = String::new();
                                let mut exe_name = String::new();
                                let mut zip_url = String::new();
                                if let Some(assets) = rel["assets"].as_array() {
                                    for a in assets {
                                        let an = a["name"].as_str().unwrap_or("");
                                        let dl = a["browser_download_url"].as_str().unwrap_or("");
                                        let low = an.to_lowercase();
                                        if low.ends_with(".exe") && !low.contains("setup") && (exe_url.is_empty() || low.contains("azurpromilia") || low.contains("lab")) {
                                            exe_url = dl.to_string();
                                            exe_name = an.to_string();
                                        } else if low.ends_with(".zip") && zip_url.is_empty() {
                                            zip_url = dl.to_string();
                                        }
                                    }
                                }
                                let _ = req.respond(json_resp(200, &json!({
                                    "ok": true,
                                    "configured": true,
                                    "github_repo": repo,
                                    "current_version": APP_VERSION,
                                    "latest_version": tag.trim_start_matches(['v', 'V']),
                                    "tag_name": tag,
                                    "has_update": has_update,
                                    "release_name": rel["name"].as_str().unwrap_or(""),
                                    "notes": rel["body"].as_str().unwrap_or(""),
                                    "html_url": rel["html_url"].as_str().unwrap_or(&format!("https://github.com/{}/releases", repo)),
                                    "published_at": rel["published_at"].as_str().unwrap_or(""),
                                    "exe_url": exe_url,
                                    "exe_name": exe_name,
                                    "zip_url": zip_url
                                })));
                            } else {
                                let _ = req.respond(json_resp(200, &json!({
                                    "ok": false,
                                    "configured": true,
                                    "github_repo": repo,
                                    "current_version": APP_VERSION,
                                    "has_update": false,
                                    "error": "GitHub 回應格式無法解析"
                                })));
                            }
                        }
                        _ => {
                            let _ = req.respond(json_resp(200, &json!({
                                "ok": false,
                                "configured": true,
                                "github_repo": repo,
                                "current_version": APP_VERSION,
                                "has_update": false,
                                "error": "尚無 GitHub Release 或暫時無法連線至 GitHub API"
                            })));
                        }
                    }
                }
            }
            (Method::Post, "/api/app/update/apply") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                let exe_url = body["exe_url"].as_str().unwrap_or("").trim().to_string();
                let allowed_prefix = format!("https://github.com/{}/releases/download/", OFFICIAL_GITHUB_REPO);
                if !exe_url.starts_with(&allowed_prefix) || !exe_url.to_ascii_lowercase().ends_with(".exe") {
                    let _ = req.respond(json_resp(400, &json!({"error": "僅允許從官方 GitHub Releases (NebulaHina/APL) 下載更新檔"})));
                } else {
                    let cur_exe = std::env::current_exe().unwrap_or_else(|_| crate::storage::app_base_dir().join("AzurPromilia Lab.exe"));
                    let new_exe = cur_exe.with_extension("exe.new");
                    let mut dl = std::process::Command::new("curl.exe");
                    dl.args(["-fSL", "-m", "180", "-H", "User-Agent: AzurPromilia-Lab", "-o", &new_exe.to_string_lossy(), &exe_url]);
                    #[cfg(windows)]
                    {
                        use std::os::windows::process::CommandExt;
                        dl.creation_flags(0x08000000);
                    }
                    let dl_ok = dl.status().map(|s| s.success()).unwrap_or(false)
                        && std::fs::metadata(&new_exe).map(|m| m.len() > 500_000).unwrap_or(false)
                        && std::fs::File::open(&new_exe)
                            .and_then(|mut f| {
                                let mut hdr = [0u8; 2];
                                f.read_exact(&mut hdr)?;
                                Ok(hdr == *b"MZ")
                            })
                            .unwrap_or(false);
                    if !dl_ok {
                        let _ = std::fs::remove_file(&new_exe);
                        let _ = req.respond(json_resp(500, &json!({"error": "下載更新檔失敗或檔案不完整，請改由 GitHub 頁面手動下載"})));
                    } else {
                        // Verify SHA-256 against official GitHub Release API digest / SHA256SUMS.txt
                        let hash_ok = match fetch_expected_release_sha256(&exe_url) {
                            Some(expected) => sha256_file_hex(&new_exe)
                                .map(|actual| constant_time_eq(actual.as_bytes(), expected.as_bytes()))
                                .unwrap_or(false),
                            None => false,
                        };
                        if !hash_ok {
                            let _ = std::fs::remove_file(&new_exe);
                            let _ = req.respond(json_resp(500, &json!({"error": "更新檔 SHA-256 完整性驗證失敗，已取消覆蓋以保護系統安全"})));
                        } else {
                            let bat = crate::storage::app_base_dir().join("data").join("apply_update.cmd");
                            let script = format!(
                                "@echo off\r\nchcp 65001 >nul\r\ntimeout /t 2 /nobreak >nul\r\nmove /Y \"{}\" \"{}\" >nul\r\nstart \"\" explorer.exe \"{}\"\r\ndel \"%~f0\"\r\n",
                                new_exe.to_string_lossy(),
                                cur_exe.to_string_lossy(),
                                cur_exe.to_string_lossy()
                            );
                            let _ = std::fs::write(&bat, script);
                            #[cfg(windows)]
                            {
                                use std::os::windows::process::CommandExt;
                                let mut run = std::process::Command::new("cmd");
                                run.args(["/C", &bat.to_string_lossy()]);
                                run.creation_flags(0x08000000);
                                let _ = run.spawn();
                            }
                            let _ = req.respond(json_resp(200, &json!({"ok": true, "restarting": true})));
                            std::thread::spawn(|| {
                                std::thread::sleep(std::time::Duration::from_millis(600));
                                std::process::exit(0);
                            });
                        }
                    }
                }
            }
            (Method::Post, "/api/save-export") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                let raw_name = body["filename"].as_str().unwrap_or("export.dat");
                let safe_name: String = std::path::Path::new(raw_name)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("export.dat")
                    .chars()
                    .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '_' })
                    .collect();
                let exp_dir = crate::storage::app_base_dir().join("exports");
                let _ = std::fs::create_dir_all(&exp_dir);
                let out_path = exp_dir.join(&safe_name);
                let write_res = if let Some(b64) = body["data_base64"].as_str() {
                    let clean = b64.split(',').last().unwrap_or(b64);
                    use base64::Engine;
                    match base64::engine::general_purpose::STANDARD.decode(clean) {
                        Ok(bytes) => std::fs::write(&out_path, bytes).map_err(|e| e.to_string()),
                        Err(e) => Err(format!("base64 decode error: {}", e)),
                    }
                } else if let Some(txt) = body["text"].as_str() {
                    std::fs::write(&out_path, txt.as_bytes()).map_err(|e| e.to_string())
                } else {
                    Err("missing content".into())
                };
                match write_res {
                    Ok(_) => {
                        let _ = req.respond(json_resp(200, &json!({
                            "ok": true,
                            "filename": safe_name,
                            "path": out_path.to_string_lossy()
                        })));
                    }
                    Err(e) => {
                        let _ = req.respond(json_resp(500, &json!({"error": e})));
                    }
                }
            }
            (Method::Post, "/api/reveal-file") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                let raw_name = body["filename"].as_str().unwrap_or("");
                let safe_name = std::path::Path::new(raw_name)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("");
                let exp_dir = crate::storage::app_base_dir().join("exports");
                let _ = std::fs::create_dir_all(&exp_dir);
                let target = if !safe_name.is_empty() { exp_dir.join(safe_name) } else { exp_dir.clone() };
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    let mut cmd = std::process::Command::new("explorer.exe");
                    if target.is_file() {
                        let win_path = target.to_string_lossy().replace('/', "\\");
                        cmd.raw_arg(format!("/select,\"{}\"", win_path));
                    } else {
                        let win_dir = exp_dir.to_string_lossy().replace('/', "\\");
                        cmd.arg(win_dir);
                    }
                    let _ = cmd.spawn();
                }
                let _ = req.respond(json_resp(200, &json!({"ok": true})));
            }
            (Method::Post, "/api/open-url") => {
                let url = read_json_body(&mut req)
                    .ok()
                    .and_then(|v| v["url"].as_str().map(|s| s.trim().to_string()))
                    .unwrap_or_default();
                if url.starts_with("https://") || url.starts_with("http://") {
                    #[cfg(windows)]
                    {
                        use std::os::windows::process::CommandExt;
                        let mut cmd = std::process::Command::new("cmd");
                        cmd.args(["/C", "start", "", &url]);
                        cmd.creation_flags(0x08000000);
                        let _ = cmd.spawn();
                    }
                    let _ = req.respond(json_resp(200, &json!({"ok": true})));
                } else {
                    let _ = req.respond(json_resp(400, &json!({"error": "invalid url"})));
                }
            }
            (Method::Get, "/api/sync/check") => {
                let wdir = wiki_dir();
                let _ = std::fs::create_dir_all(&wdir);
                let script_p = wdir.join("sync_engine.py");
                let _ = std::fs::write(&script_p, SYNC_ENGINE_PY);
                let base_dir = crate::storage::app_base_dir();
                let mut cmd = std::process::Command::new("python");
                cmd.args(["-u", &script_p.to_string_lossy(), &base_dir.to_string_lossy(), "--check"]);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                match cmd.output() {
                    Ok(out) if out.status.success() => {
                        let stdout = String::from_utf8_lossy(&out.stdout);
                        if let Ok(val) = serde_json::from_str::<Value>(stdout.trim()) {
                            let _ = req.respond(json_resp(200, &val));
                        } else {
                            let _ = req.respond(json_resp(200, &json!({"ok": false, "has_update": false})));
                        }
                    }
                    _ => {
                        let _ = req.respond(json_resp(200, &json!({"ok": false, "has_update": false})));
                    }
                }
            }
            (Method::Post, "/api/sync/start") => {
                let wdir = wiki_dir();
                let _ = std::fs::create_dir_all(&wdir);
                let status_p = wdir.join("sync_status.json");
                let stale = std::fs::metadata(&status_p)
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.elapsed().ok())
                    .map(|d| d.as_secs() > 300)
                    .unwrap_or(false);
                let file_running = !stale && std::fs::read_to_string(&status_p)
                    .ok()
                    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                    .and_then(|v| v["running"].as_bool())
                    .unwrap_or(false);
                if file_running || SYNC_RUNNING.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
                    let _ = req.respond(json_resp(200, &json!({"ok": true, "already_running": true})));
                } else {
                    let script_p = wdir.join("sync_engine.py");
                    let _ = std::fs::write(&script_p, SYNC_ENGINE_PY);
                    let init_status = json!({
                        "running": true,
                        "stage": "starting",
                        "progress": 2,
                        "logs": ["正在啟動同步引擎…"],
                        "error": null,
                        "summary": {},
                        "last_sync_at": null
                    });
                    let _ = std::fs::write(&status_p, serde_json::to_string_pretty(&init_status).unwrap_or_default());
                    let base_dir = crate::storage::app_base_dir();
                    let mut cmd = std::process::Command::new("python");
                    cmd.args(["-u", &script_p.to_string_lossy(), &base_dir.to_string_lossy()]);
                    #[cfg(windows)]
                    {
                        use std::os::windows::process::CommandExt;
                        cmd.creation_flags(0x08000000);
                    }
                    match cmd.spawn() {
                        Ok(mut child) => {
                            std::thread::spawn(move || {
                                let _ = child.wait();
                                SYNC_RUNNING.store(false, Ordering::SeqCst);
                            });
                            let _ = req.respond(json_resp(200, &json!({"ok": true, "started": true})));
                        }
                        Err(e) => {
                            SYNC_RUNNING.store(false, Ordering::SeqCst);
                            let err_status = json!({
                                "running": false,
                                "stage": "error",
                                "progress": 0,
                                "logs": [format!("無法啟動 Python 同步引擎：{}", e)],
                                "error": format!("{}", e),
                                "summary": {},
                                "last_sync_at": null
                            });
                            let _ = std::fs::write(&status_p, serde_json::to_string_pretty(&err_status).unwrap_or_default());
                            let _ = req.respond(json_resp(500, &json!({"error": format!("無法啟動 Python：{}", e)})));
                        }
                    }
                }
            }
            (Method::Get, "/api/wiki/glossary") => {
                let user_p = wiki_dir().join("user_glossary.json");
                let bwiki_p = wiki_dir().join("bwiki_glossary.json");
                let ale_p = wiki_dir().join("projectale_glossary.json");
                let user_val: Value = std::fs::read_to_string(&user_p)
                    .ok()
                    .and_then(|s| serde_json::from_str(&s).ok())
                    .unwrap_or_else(|| json!({}));
                let bwiki_cnt = std::fs::read_to_string(&bwiki_p)
                    .ok()
                    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                    .and_then(|v| v.as_object().map(|m| m.len()))
                    .unwrap_or(0);
                let projectale_cnt = std::fs::read_to_string(&ale_p)
                    .ok()
                    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                    .and_then(|v| v.get("ja_to_zh").and_then(|m| m.as_object()).map(|m| m.len()))
                    .unwrap_or(0);
                let _ = req.respond(json_resp(200, &json!({
                    "user": user_val,
                    "bwiki_count": bwiki_cnt,
                    "projectale_count": projectale_cnt
                })));
            }
            (Method::Post, "/api/wiki/glossary") => {
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let ja = body["ja"].as_str().unwrap_or("").trim();
                        let zh = body["zh"].as_str().unwrap_or("").trim();
                        let del = body["delete"].as_bool().unwrap_or(false);
                        if ja.is_empty() {
                            json_resp(400, &json!({"error": "日文原文不可為空"}))
                        } else {
                            let user_p = wiki_dir().join("user_glossary.json");
                            let dict_p = wiki_dir().join("zh_dict.json");
                            let mut user_map = std::fs::read_to_string(&user_p)
                                .ok()
                                .and_then(|s| serde_json::from_str::<serde_json::Map<String, Value>>(&s).ok())
                                .unwrap_or_default();
                            let mut dict_map = std::fs::read_to_string(&dict_p)
                                .ok()
                                .and_then(|s| serde_json::from_str::<serde_json::Map<String, Value>>(&s).ok())
                                .unwrap_or_default();
                            if del {
                                user_map.remove(ja);
                            } else {
                                user_map.insert(ja.to_string(), json!(zh));
                                dict_map.insert(ja.to_string(), json!(zh));
                            }
                            let _ = std::fs::write(&user_p, serde_json::to_string_pretty(&user_map).unwrap_or_default());
                            let _ = std::fs::write(&dict_p, serde_json::to_string_pretty(&dict_map).unwrap_or_default());
                            json_resp(200, &json!({"ok": true, "user": user_map}))
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Get, p) if p.starts_with("/api/asset/") => {
                let rest = &p["/api/asset/".len()..];
                let parts: Vec<&str> = rest.split('/').collect();
                let safe_file = parts.len() == 2
                    && matches!(parts[0], "kibo" | "gear" | "anima")
                    && !parts[1].is_empty()
                    && !parts[1].contains("..")
                    && !parts[1].contains('\\')
                    && !parts[1].contains(':')
                    && !parts[1].starts_with('.')
                    && parts[1]
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'));
                if safe_file {
                    let cat = parts[0];
                    let file = parts[1];
                    let cache_dir = crate::storage::app_base_dir().join("data").join("cache").join(cat);
                    let _ = std::fs::create_dir_all(&cache_dir);
                    let fpath = cache_dir.join(file);
                    // On-demand download if missing in local cache
                    if !fpath.is_file() {
                        let remote = match cat {
                            "kibo" => format!("https://azupuro.com/hideout/kibo/{}", file),
                            "gear" => format!("https://azupuro.com/hideout/accessories/{}", file),
                            "anima" => format!("https://azupuro.com/hideout/soulessence/{}", file),
                            _ => String::new(),
                        };
                        if !remote.is_empty() {
                            let mut cmd = std::process::Command::new("curl.exe");
                            cmd.args(["-sSL", "--max-time", "12", "-f", "-o", &fpath.to_string_lossy(), &remote]);
                            #[cfg(windows)]
                            {
                                use std::os::windows::process::CommandExt;
                                cmd.creation_flags(0x08000000);
                            }
                            let _ = cmd.status();
                        }
                    }
                    let within_base = std::fs::canonicalize(&cache_dir)
                        .ok()
                        .zip(std::fs::canonicalize(&fpath).ok())
                        .map(|(base, canon)| canon.starts_with(&base))
                        .unwrap_or(false);
                    if within_base {
                        if let Ok(bytes) = std::fs::read(&fpath) {
                            let ct = if file.ends_with(".png") { "image/png" } else { "image/webp" };
                            let r = Response::from_data(bytes)
                                .with_header(Header::from_bytes(&b"Content-Type"[..], ct.as_bytes()).unwrap())
                                .with_header(Header::from_bytes(&b"Cache-Control"[..], &b"public, max-age=604800"[..]).unwrap());
                            let _ = req.respond(r);
                        } else {
                            let _ = req.respond(json_resp(404, &json!({"error": "Asset not found"})));
                        }
                    } else {
                        let _ = req.respond(json_resp(404, &json!({"error": "Asset not found"})));
                    }
                } else {
                    let _ = req.respond(json_resp(400, &json!({"error": "Invalid asset path"})));
                }
            }
            (Method::Post, "/api/wiki/open-folder") => {
                let dir = wiki_dir();
                let _ = std::process::Command::new("explorer").arg(&dir).spawn();
                let _ = req.respond(json_resp(200, &json!({"ok": true, "path": dir.to_string_lossy()})));
            }
            (Method::Get, "/api/capture/status") => {
                let _ = req.respond(json_resp(200, &capture.status()));
            }
            (Method::Get, "/api/map/status") => {
                let mdir = crate::storage::app_base_dir().join("maps");
                let mut list = Vec::new();
                for (slug, area) in [("sprout_valley", "100000"), ("felis", "101000"), ("charle_village", "200000")] {
                    let wp = mdir.join(format!("{}.webp", slug));
                    let pp = mdir.join(format!("{}.png", slug));
                    let jp = mdir.join(format!("area_{}.json", area));
                    let img_exists = wp.is_file() || pp.is_file();
                    let size = wp.metadata().or_else(|_| pp.metadata()).map(|m| m.len()).unwrap_or(0);
                    list.push(json!({
                        "name": slug,
                        "area": area,
                        "downloaded": img_exists,
                        "has_points": jp.is_file(),
                        "size_kb": size / 1024
                    }));
                }
                let _ = req.respond(json_resp(200, &json!({"maps": list})));
            }
            (Method::Post, "/api/map/download") => {
                let res = match read_json_body(&mut req) {
                    Ok(body) => {
                        let name = body["name"].as_str().unwrap_or("sprout_valley");
                        let (slug, area) = match name {
                            "felis" => ("felis", "101000"),
                            "charle_village" => ("charle_village", "200000"),
                            _ => ("sprout_valley", "100000"),
                        };
                        let mdir = crate::storage::app_base_dir().join("maps");
                        let _ = std::fs::create_dir_all(&mdir);
                        let img_dst = mdir.join(format!("{}.webp", slug));
                        let json_dst = mdir.join(format!("area_{}.json", area));
                        let img_url = format!("https://azupuro.com/datamine/minimap/tex_miniMap_{}.webp", area);
                        let json_url = format!("https://azupuro.com/datamine/map/area_{}.json", area);

                        let mut c1 = std::process::Command::new("curl.exe");
                        c1.args(["-sSL", "--max-time", "45", "-f", "-o", &img_dst.to_string_lossy(), &img_url]);
                        let mut c2 = std::process::Command::new("curl.exe");
                        c2.args(["-sSL", "--max-time", "45", "-f", "-o", &json_dst.to_string_lossy(), &json_url]);
                        #[cfg(windows)]
                        {
                            use std::os::windows::process::CommandExt;
                            c1.creation_flags(0x08000000);
                            c2.creation_flags(0x08000000);
                        }
                        let s1 = c1.status();
                        let s2 = c2.status();
                        let ok1 = s1.map(|s| s.success()).unwrap_or(false) && img_dst.is_file();
                        let ok2 = s2.map(|s| s.success()).unwrap_or(false) && json_dst.is_file();
                        if ok1 {
                            let kb = img_dst.metadata().map(|m| m.len() / 1024).unwrap_or(0);
                            json_resp(200, &json!({"ok": true, "name": slug, "area": area, "size_kb": kb, "has_points": ok2}))
                        } else {
                            json_resp(500, &json!({"error": "地圖下載失敗，請確認網路連線"}))
                        }
                    }
                    Err(e) => json_resp(400, &json!({"error": e})),
                };
                let _ = req.respond(res);
            }
            (Method::Get, "/api/map/points") => {
                let name = query_param(&url, "name").unwrap_or_else(|| "sprout_valley".to_string());
                let area = match name.as_str() {
                    "felis" => "101000",
                    "charle_village" => "200000",
                    _ => "100000",
                };
                let jp = crate::storage::app_base_dir().join("maps").join(format!("area_{}.json", area));
                match std::fs::read(&jp) {
                    Ok(bytes) => {
                        let r = Response::from_data(bytes)
                            .with_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap());
                        let _ = req.respond(r);
                    }
                    Err(_) => {
                        let _ = req.respond(json_resp(404, &json!({"error": "Points JSON not found"})));
                    }
                }
            }
            (Method::Get, "/api/map/image") => {
                let name = query_param(&url, "name").unwrap_or_else(|| "sprout_valley".to_string());
                let slug = match name.as_str() {
                    "felis" => "felis",
                    "charle_village" => "charle_village",
                    _ => "sprout_valley",
                };
                let mdir = crate::storage::app_base_dir().join("maps");
                let candidates = [
                    mdir.join(format!("{}.webp", slug)),
                    mdir.join(format!("{}.png", slug)),
                ];
                if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
                    match std::fs::read(&found) {
                        Ok(bytes) => {
                            let ct = if found.extension().and_then(|e| e.to_str()) == Some("webp") {
                                "image/webp"
                            } else {
                                "image/png"
                            };
                            let r = Response::from_data(bytes)
                                .with_header(Header::from_bytes(&b"Content-Type"[..], ct.as_bytes()).unwrap())
                                .with_header(Header::from_bytes(&b"Cache-Control"[..], &b"public, max-age=3600"[..]).unwrap());
                            let _ = req.respond(r);
                        }
                        Err(e) => {
                            let _ = req.respond(json_resp(500, &json!({"error": e.to_string()})));
                        }
                    }
                } else {
                    let _ = req.respond(json_resp(404, &json!({"error": "Map image not found locally"})));
                }
            }
            (Method::Get, "/api/settings") => {
                let cfg = load_app_settings();
                let data_mode = cfg["data_mode"].as_str().unwrap_or("local");
                let (ja_cnt, ja_bytes) = dir_stats(&wiki_dir().join("cache_details"), Some("json"));
                let zh_dict_p = wiki_dir().join("zh_dict.json");
                let tpl_zh_p = wiki_dir().join("tpl_zh_dict.json");
                let zh_bytes = std::fs::metadata(&zh_dict_p).map(|m| m.len()).unwrap_or(0)
                    + std::fs::metadata(&tpl_zh_p).map(|m| m.len()).unwrap_or(0);
                let zh_installed = zh_dict_p.is_file() && tpl_zh_p.is_file();
                let (map_cnt, map_bytes) = dir_stats(&crate::storage::app_base_dir().join("maps"), None);
                let _ = req.respond(json_resp(200, &json!({
                    "data_mode": data_mode,
                    "packs": {
                        "ja": {
                            "installed": ja_cnt >= 100,
                            "files": ja_cnt,
                            "size_mb": ((ja_bytes as f64) / 1_048_576.0 * 100.0).round() / 100.0
                        },
                        "zh": {
                            "installed": zh_installed,
                            "size_mb": ((zh_bytes as f64) / 1_048_576.0 * 100.0).round() / 100.0
                        },
                        "maps": {
                            "installed": map_cnt >= 3,
                            "files": map_cnt,
                            "size_mb": ((map_bytes as f64) / 1_048_576.0 * 100.0).round() / 100.0
                        }
                    }
                })));
            }
            (Method::Post, "/api/settings") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                let dm = match body["data_mode"].as_str().unwrap_or("local") {
                    "online" => "online",
                    _ => "local",
                };
                let cfg = json!({ "data_mode": dm });
                let p = app_settings_path();
                if let Some(parent) = p.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = std::fs::write(&p, serde_json::to_string_pretty(&cfg).unwrap_or_default());
                let _ = req.respond(json_resp(200, &json!({ "ok": true, "data_mode": dm })));
            }
            (Method::Get, "/api/packs/status") => {
                let p = wiki_dir().join("pack_status.json");
                if let Ok(raw) = std::fs::read_to_string(&p) {
                    if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                        let _ = req.respond(json_resp(200, &v));
                        return;
                    }
                }
                let _ = req.respond(json_resp(200, &json!({ "running": false, "progress": 0, "message": "" })));
            }
            (Method::Post, "/api/packs/download") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                let pack = body["pack"].as_str().unwrap_or("ja").to_string();
                let arg = match pack.as_str() {
                    "zh" => "pack-zh",
                    _ => "pack-ja",
                };
                let script = wiki_dir().join("detail_fetcher.py");
                let status_p = wiki_dir().join("pack_status.json");
                let _ = std::fs::write(
                    &status_p,
                    json!({"running": true, "pack": arg, "progress": 5, "message": "正在準備下載資料包…"}).to_string(),
                );
                let mut cmd = std::process::Command::new("python");
                cmd.env("PYTHONIOENCODING", "utf-8").arg(&script).arg(arg);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                let ok = cmd.spawn().is_ok();
                let _ = req.respond(json_resp(200, &json!({ "ok": ok, "pack": pack })));
            }
            (Method::Post, "/api/packs/delete") => {
                let body = read_json_body(&mut req).unwrap_or_else(|_| json!({}));
                let pack = body["pack"].as_str().unwrap_or("");
                if pack == "ja" {
                    let cdir = wiki_dir().join("cache_details");
                    if let Ok(rd) = std::fs::read_dir(&cdir) {
                        for ent in rd.flatten() {
                            if ent.path().extension().and_then(|e| e.to_str()) == Some("json") {
                                let _ = std::fs::remove_file(ent.path());
                            }
                        }
                    }
                } else if pack == "zh" {
                    let _ = std::fs::remove_file(wiki_dir().join("tpl_zh_dict.json"));
                }
                let _ = req.respond(json_resp(200, &json!({ "ok": true, "pack": pack })));
            }
            _ => {
                let _ = req.respond(json_resp(404, &json!({"error": "Not Found"})));
            }
        }
}
