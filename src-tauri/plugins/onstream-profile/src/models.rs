use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeProfile {
    pub manufacturer: String,
    pub model: String,
    pub os_version: String,
    pub sdk_int: u32,
}
