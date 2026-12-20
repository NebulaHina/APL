#![windows_subsystem = "windows"]

mod gamedata;
mod ocr;
mod server;
mod storage;
mod wiki;

use std::sync::Arc;
use std::thread;

use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::{Icon, WindowBuilder};
use tiny_http::Server;
use wry::WebViewBuilder;

use crate::ocr::CaptureController;
use crate::server::{run_http_server, ICON_PNG};

fn load_window_icon() -> Option<Icon> {
    let img = image::load_from_memory(ICON_PNG).ok()?.to_rgba8();
    let (w, h) = img.dimensions();
    Icon::from_rgba(img.into_raw(), w, h).ok()
}

fn generate_api_token() -> String {
    let mut bytes = [0u8; 32];
    if getrandom::getrandom(&mut bytes).is_err() {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        h.update(std::process::id().to_le_bytes());
        h.update(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos().to_le_bytes())
                .unwrap_or([0u8; 16]),
        );
        bytes.copy_from_slice(&h.finalize());
    }
    let mut out = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{:02x}", b);
    }
    out
}

fn main() {
    let http_server = Arc::new(Server::http("127.0.0.1:0").expect("Failed to bind local port"));
    let port = http_server
        .server_addr()
        .to_ip()
        .map(|a| a.port())
        .expect("Failed to resolve local port");
    let api_token = generate_api_token();

    let capture = CaptureController::new();
    let srv_clone = Arc::clone(&http_server);
    let cap_clone = capture.clone();
    let tok_clone = api_token.clone();
    thread::spawn(move || {
        run_http_server(srv_clone, cap_clone, port, tok_clone);
    });

    let event_loop = EventLoop::new();
    let mut wb = WindowBuilder::new()
        .with_title("AzurPromilia Lab ✦ 藍色星原・旅謠 工具箱")
        .with_inner_size(LogicalSize::new(1340.0, 860.0))
        .with_min_inner_size(LogicalSize::new(980.0, 660.0));

    if let Some(icon) = load_window_icon() {
        wb = wb.with_window_icon(Some(icon));
    }

    let window = wb.build(&event_loop).expect("Failed to create window");

    let url = format!("http://127.0.0.1:{}/", port);
    let init_script = format!("window.__APL_TOKEN__ = \"{}\";", api_token);
    let _webview = WebViewBuilder::new()
        .with_initialization_script(&init_script)
        .with_url(&url)
        .build(&window)
        .expect("Failed to initialize WebView2");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control_flow = ControlFlow::Exit;
        }
    });
}
