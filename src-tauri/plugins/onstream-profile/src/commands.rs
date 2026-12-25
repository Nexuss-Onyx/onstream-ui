use tauri::{AppHandle, Runtime, command};

use crate::{OnstreamProfileExt, Result, RuntimeProfile};

#[command]
pub(crate) async fn get_runtime_profile<R: Runtime>(app: AppHandle<R>) -> Result<RuntimeProfile> {
    app.onstream_profile().get_runtime_profile()
}
