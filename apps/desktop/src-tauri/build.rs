fn main() {
    reserve_main_thread_stack();
    tauri_build::build()
}

/// Windows gives the main thread 1 MiB, an eighth of what Linux and macOS do,
/// and a command's future is built on that thread before it is handed to the
/// runtime. Connecting to a database overflows it and ends the process.
fn reserve_main_thread_stack() {
    const BYTES: usize = 8 * 1024 * 1024;
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-arg-bins=/STACK:{BYTES}");
    } else {
        println!("cargo:rustc-link-arg-bins=-Wl,--stack,{BYTES}");
    }
}
