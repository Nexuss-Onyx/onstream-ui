use serde::de::DeserializeOwned;
use tauri::{AppHandle, Runtime, plugin::PluginApi};

use crate::RuntimeProfile;

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> crate::Result<OnstreamProfile<R>> {
    Ok(OnstreamProfile(std::marker::PhantomData))
}

pub struct OnstreamProfile<R: Runtime>(std::marker::PhantomData<R>);

impl<R: Runtime> OnstreamProfile<R> {
    pub fn get_runtime_profile(&self) -> crate::Result<RuntimeProfile> {
        Err(crate::Error::Unsupported)
    }
}
