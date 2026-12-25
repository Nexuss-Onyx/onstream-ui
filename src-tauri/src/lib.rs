use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use futures_util::StreamExt;
use reqwest::{
    Client, Method, Url,
    header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE},
    redirect::Policy,
};
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use tauri_plugin_onstream_profile::OnstreamProfileExt;

const MAX_RESPONSE_BYTES: usize = 1_048_576;
const MAX_PROFILE_BYTES: usize = 2_048;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendResponse {
    status: u16,
    endpoint: String,
    body: Value,
}

fn configured_backend_origin() -> Result<Url, String> {
    let raw = option_env!("ONSTREAM_BACKEND_ORIGIN")
        .unwrap_or("")
        .trim()
        .trim_end_matches('/');
    if raw.is_empty() {
        return Err("This Android build has no ONSTREAM_BACKEND_ORIGIN. Set the backend origin in the build environment and rebuild the APK.".to_string());
    }
    let url =
        Url::parse(raw).map_err(|_| "ONSTREAM_BACKEND_ORIGIN is not a valid URL.".to_string())?;
    let local = matches!(
        url.host_str(),
        Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
    );
    if (url.scheme() != "https" && !(cfg!(debug_assertions) && local))
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("ONSTREAM_BACKEND_ORIGIN must be an HTTPS origin without credentials, path, query, or fragment.".to_string());
    }
    Ok(url)
}

#[tauri::command]
async fn backend_request(
    app: tauri::AppHandle,
    path: String,
    method: Option<String>,
    body: Option<Value>,
    authorization: Option<String>,
    mut client_profile: Option<Value>,
) -> Result<BackendResponse, String> {
    if !path.starts_with("/api/") || path.starts_with("//") || path.contains("..") {
        return Err("Backend requests must target a path under /api/.".to_string());
    }
    let base = configured_backend_origin()?;
    let url = base
        .join(&path)
        .map_err(|_| "The backend request URL is invalid.".to_string())?;
    if url.origin() != base.origin() || !url.path().starts_with("/api/") {
        return Err("The backend request escaped the configured API origin.".to_string());
    }
    let method = match method
        .as_deref()
        .unwrap_or("GET")
        .to_ascii_uppercase()
        .as_str()
    {
        "GET" => Method::GET,
        "POST" => Method::POST,
        _ => return Err("Only GET and POST backend requests are supported.".to_string()),
    };

    let client = Client::builder()
        .timeout(Duration::from_secs(35))
        .redirect(Policy::none())
        .build()
        .map_err(|_| "The secure backend HTTP client could not be initialized.".to_string())?;
    let mut request = client
        .request(method.clone(), url.clone())
        .header(ACCEPT, "application/json");
    if let Some(value) = authorization {
        if value.len() > 4096 || value.contains('\r') || value.contains('\n') {
            return Err("The authorization header is invalid.".to_string());
        }
        request = request.header(AUTHORIZATION, value);
    }
    if let Some(profile) = client_profile.as_mut() {
        let runtime = app.onstream_profile().get_runtime_profile().map_err(|_| {
            "Android runtime profile could not be read by the native bridge.".to_string()
        })?;
        let values = profile
            .as_object_mut()
            .ok_or_else(|| "The Android runtime profile must be a JSON object.".to_string())?;
        values.insert("brand".into(), serde_json::json!(runtime.manufacturer));
        values.insert("model".into(), serde_json::json!(runtime.model));
        values.insert("os_version".into(), serde_json::json!(runtime.os_version));
        values.insert("android_sdk".into(), serde_json::json!(runtime.sdk_int));
        let bytes = serde_json::to_vec(&profile)
            .map_err(|_| "The Android runtime profile could not be serialized.".to_string())?;
        if bytes.is_empty() || bytes.len() > MAX_PROFILE_BYTES {
            return Err("The Android runtime profile exceeds the client limit.".to_string());
        }
        request = request.header("x-onstream-client-profile", URL_SAFE_NO_PAD.encode(bytes));
    }
    if method == Method::POST {
        request = request
            .header(CONTENT_TYPE, "application/json")
            .json(&body.unwrap_or(Value::Null));
    } else if body.is_some() {
        return Err("GET backend requests cannot include a body.".to_string());
    }

    let response = request
        .send()
        .await
        .map_err(|_| "The OnStream backend could not be reached. Check the configured deployment origin and device connectivity.".to_string())?;
    let status = response.status().as_u16();
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| {
            "The backend response ended before it could be read completely.".to_string()
        })?;
        if bytes.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
            return Err("The backend response exceeded the 1 MiB client limit.".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice::<Value>(&bytes)
            .map_err(|_| format!("The backend returned HTTP {status} with a non-JSON response."))?
    };

    Ok(BackendResponse {
        status,
        endpoint: url.to_string(),
        body,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_onstream_profile::init())
        .invoke_handler(tauri::generate_handler![backend_request])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}
