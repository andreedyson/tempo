//! Launch at login through macOS's own Login Items list.

use objc2_service_management::{SMAppService, SMAppServiceStatus};

pub fn enabled() -> bool {
    let status = unsafe { SMAppService::mainAppService().status() };
    status == SMAppServiceStatus::Enabled
}

pub fn set(on: bool) -> Result<(), String> {
    let service = unsafe { SMAppService::mainAppService() };
    let result = unsafe {
        if on { service.registerAndReturnError() } else { service.unregisterAndReturnError() }
    };
    result.map_err(|e| format!("macOS refused: {}", e.localizedDescription()))?;
    if on && !enabled() {
        return Err("Allow Tempo in System Settings, General, Login Items.".into());
    }
    Ok(())
}
