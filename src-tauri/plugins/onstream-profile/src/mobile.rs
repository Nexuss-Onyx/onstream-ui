use serde::de::DeserializeOwned;
use tauri::{
    AppHandle, Runtime,
    plugin::{PluginApi, PluginHandle},
};

use crate::RuntimeProfile;

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> crate::Result<OnstreamProfile<R>> {
    #[cfg(target_os = "android")]
    let handle =
        api.register_android_plugin("com.nexuss.onstream.profile", "OnstreamProfilePlugin")?;
    #[cfg(not(target_os = "android"))]
    return Err(crate::Error::Unsupported);
    #[cfg(target_os = "android")]
    Ok(OnstreamProfile(handle))
}

pub struct OnstreamProfile<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> OnstreamProfile<R> {
    pub fn get_runtime_profile(&self) -> crate::Result<RuntimeProfile> {
        self.0
            .run_mobile_plugin("getRuntimeProfile", ())
            .map_err(Into::into)
    }
}
