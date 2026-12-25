use tauri::{
    Manager, Runtime,
    plugin::{Builder, TauriPlugin},
};

mod commands;
mod error;
mod models;

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

pub use error::{Error, Result};
pub use models::RuntimeProfile;

#[cfg(desktop)]
use desktop::OnstreamProfile;
#[cfg(mobile)]
use mobile::OnstreamProfile;

pub trait OnstreamProfileExt<R: Runtime> {
    fn onstream_profile(&self) -> &OnstreamProfile<R>;
}

impl<R: Runtime, T: Manager<R>> OnstreamProfileExt<R> for T {
    fn onstream_profile(&self) -> &OnstreamProfile<R> {
        self.state::<OnstreamProfile<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("onstream-profile")
        .invoke_handler(tauri::generate_handler![commands::get_runtime_profile])
        .setup(|app, api| {
            #[cfg(mobile)]
            let plugin = mobile::init(app, api)?;
            #[cfg(desktop)]
            let plugin = desktop::init(app, api)?;
            app.manage(plugin);
            Ok(())
        })
        .build()
}
