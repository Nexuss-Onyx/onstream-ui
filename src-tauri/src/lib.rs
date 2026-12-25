use futures_util::StreamExt;
use reqwest::{Client, Url, header::ACCEPT, redirect::Policy};
use serde::Serialize;
use serde_json::Value;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const CONFIG_URL: &str = "https://api.filmdoos.com/v2/client-config";
const CONFIG_HOST: &str = "api.filmdoos.com";
const CONFIG_PATH: &str = "/v2/client-config";
const MAX_CONFIG_BYTES: usize = 65_536;
const REQUIRED_KEYS: [&str; 5] = [
    "configVersion",
    "fallbackApi",
    "media_resolution",
    "update_config_source",
    "update_config_v2",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeConfigResult {
    ok: bool,
    phase: &'static str,
    endpoint: &'static str,
    http_status: Option<u16>,
    detail: String,
    fetched_at_epoch_ms: Option<u128>,
    document_keys: Vec<&'static str>,
}

impl RuntimeConfigResult {
    fn failure(phase: &'static str, code: &'static str, status: Option<u16>) -> Self {
        let detail = match code {
            "invalid-endpoint" => "The configured endpoint did not pass the HTTPS host and path allowlist.".to_string(),
            "client-build-failed" => "The secure HTTP client could not be initialized.".to_string(),
            "timeout" => "The request timed out after 10 seconds. Check connectivity and retry.".to_string(),
            "transport" => "The request could not connect. Check internet access, DNS, TLS, and device date/time.".to_string(),
            "redirect-rejected" => format!("The endpoint returned HTTP {} and attempted to redirect. Redirects are not followed.", status.unwrap_or_default()),
            "http-error" => format!("The endpoint returned HTTP {} instead of a successful response.", status.unwrap_or_default()),
            "config-too-large" => "The response exceeded the 65,536-byte configuration limit.".to_string(),
            "body-read-failed" => "The response body ended before it could be read completely.".to_string(),
            "empty-body" => "The endpoint returned a successful status but no response body.".to_string(),
            "invalid-json" => "The response body was not valid JSON.".to_string(),
            "schema-mismatch" => "The JSON response did not contain the required routing-document fields.".to_string(),
            _ => "The configuration request failed before validation completed.".to_string(),
        };
        Self {
            ok: false,
            phase,
            endpoint: CONFIG_URL,
            http_status: status,
            detail,
            fetched_at_epoch_ms: None,
            document_keys: Vec::new(),
        }
    }

    fn success(status: u16) -> Self {
        Self {
            ok: true,
            phase: "validated",
            endpoint: CONFIG_URL,
            http_status: Some(status),
            detail: "The routing document was fetched and all required fields were validated. Configuration values are kept out of the webview.".to_string(),
            fetched_at_epoch_ms: SystemTime::now().duration_since(UNIX_EPOCH).ok().map(|duration| duration.as_millis()),
            document_keys: REQUIRED_KEYS.to_vec(),
        }
    }

    fn schema_failure(status: u16, missing: &[&'static str]) -> Self {
        Self {
            ok: false,
            phase: "schema-validation",
            endpoint: CONFIG_URL,
            http_status: Some(status),
            detail: format!(
                "Required routing-document fields were missing: {}.",
                missing.join(", ")
            ),
            fetched_at_epoch_ms: None,
            document_keys: Vec::new(),
        }
    }
}

fn endpoint_is_allowed() -> bool {
    Url::parse(CONFIG_URL)
        .map(|url| {
            url.scheme() == "https"
                && url.host_str() == Some(CONFIG_HOST)
                && url.path() == CONFIG_PATH
                && url.username().is_empty()
                && url.password().is_none()
                && url.query().is_none()
                && url.fragment().is_none()
        })
        .unwrap_or(false)
}

fn has_required_schema(payload: &Value) -> bool {
    let required = |value: &Value| {
        value
            .as_object()
            .map(|object| REQUIRED_KEYS.iter().all(|key| object.contains_key(*key)))
            .unwrap_or(false)
    };
    required(payload) || payload.get("data").map(required).unwrap_or(false)
}

fn missing_required_keys(payload: &Value) -> Vec<&'static str> {
    let root = payload.as_object();
    let data = payload.get("data").and_then(Value::as_object);
    let object = [root, data].into_iter().flatten().min_by_key(|object| {
        REQUIRED_KEYS
            .iter()
            .filter(|key| !object.contains_key(**key))
            .count()
    });
    REQUIRED_KEYS
        .iter()
        .copied()
        .filter(|key| {
            object
                .map(|object| !object.contains_key(*key))
                .unwrap_or(true)
        })
        .collect()
}

#[tauri::command]
async fn fetch_runtime_config() -> RuntimeConfigResult {
    if !endpoint_is_allowed() {
        return RuntimeConfigResult::failure("endpoint-validation", "invalid-endpoint", None);
    }

    let client = match Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(Policy::none())
        .build()
    {
        Ok(client) => client,
        Err(_) => return RuntimeConfigResult::failure("http-client", "client-build-failed", None),
    };

    let response = match client
        .get(CONFIG_URL)
        .header(ACCEPT, "application/json")
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) if error.is_timeout() => {
            return RuntimeConfigResult::failure("fetch", "timeout", None);
        }
        Err(_) => return RuntimeConfigResult::failure("fetch", "transport", None),
    };

    let status = response.status().as_u16();
    if response.status().is_redirection() {
        return RuntimeConfigResult::failure("http-status", "redirect-rejected", Some(status));
    }
    if !response.status().is_success() {
        return RuntimeConfigResult::failure("http-status", "http-error", Some(status));
    }
    if response
        .content_length()
        .map(|length| length > MAX_CONFIG_BYTES as u64)
        .unwrap_or(false)
    {
        return RuntimeConfigResult::failure("response-size", "config-too-large", Some(status));
    }

    let mut stream = response.bytes_stream();
    let mut body = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(_) => {
                return RuntimeConfigResult::failure(
                    "response-body",
                    "body-read-failed",
                    Some(status),
                );
            }
        };
        if body.len().saturating_add(chunk.len()) > MAX_CONFIG_BYTES {
            return RuntimeConfigResult::failure("response-size", "config-too-large", Some(status));
        }
        body.extend_from_slice(&chunk);
    }

    if body.is_empty() {
        return RuntimeConfigResult::failure("response-body", "empty-body", Some(status));
    }
    let payload: Value = match serde_json::from_slice(&body) {
        Ok(payload) => payload,
        Err(_) => return RuntimeConfigResult::failure("json-parse", "invalid-json", Some(status)),
    };
    if !has_required_schema(&payload) {
        return RuntimeConfigResult::schema_failure(status, &missing_required_keys(&payload));
    }

    RuntimeConfigResult::success(status)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![fetch_runtime_config])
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
        .expect("error while building tauri application");
}
