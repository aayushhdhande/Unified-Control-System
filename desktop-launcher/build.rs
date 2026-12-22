fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        let icon_path = "../public/favicon.ico";
        if std::path::Path::new(icon_path).exists() {
            res.set_icon(icon_path);
        }
        res.set("ProductName", "Unified Control System");
        res.set("FileDescription", "Unified Control System Desktop Control Center");
        res.set("OriginalFilename", "UnifiedControlSystem.exe");
        res.set("LegalCopyright", "Unified Control System (MIT)");
        if let Err(err) = res.compile() {
            println!("cargo:warning=winres skipped: {}", err);
        }
    }
}
