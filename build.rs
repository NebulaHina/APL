fn main() {
    #[cfg(target_os = "windows")]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("assets/app.ico");
        res.set("ProductName", "AzurPromilia Lab");
        res.set("FileDescription", "AzurPromilia Lab — 藍色星原・旅謠 觀測與攻略工具箱");
        res.compile().expect("Failed to compile Windows icon resource");
    }
}
