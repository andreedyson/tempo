//! Real macOS notifications (UserNotifications framework).
//! They only work from a bundled .app, so a bare dev binary reports `Unavailable`.

use std::ptr::NonNull;
use std::sync::OnceLock;
use std::sync::mpsc::channel;
use std::time::Duration;

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{Bool, ProtocolObject};
use objc2::{AnyThread, define_class, msg_send};
use objc2_foundation::{NSArray, NSBundle, NSError, NSObject, NSObjectProtocol, NSSet, NSString};
use objc2_user_notifications::*;
use serde::Serialize;

const CATEGORY: &str = "payment";
const MARK_PAID: &str = "mark-paid";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Allowed,
    Denied,
    Undecided,
    Unavailable,
}

/// What the user did with a notification. Carries the reminder key.
pub enum Response {
    Open(String),
    MarkPaid(String),
}

type Handler = Box<dyn Fn(Response) + Send + Sync>;
static HANDLER: OnceLock<Handler> = OnceLock::new();

fn center() -> Option<Retained<UNUserNotificationCenter>> {
    // Asking for the center outside a bundle raises an exception.
    NSBundle::mainBundle().bundleIdentifier()?;
    Some(UNUserNotificationCenter::currentNotificationCenter())
}

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "TempoNotificationDelegate"]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        // Show the banner even while the popover is open.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(
            &self,
            _center: &UNUserNotificationCenter,
            _notification: &UNNotification,
            done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            done.call((UNNotificationPresentationOptions::Banner
                | UNNotificationPresentationOptions::List
                | UNNotificationPresentationOptions::Sound,));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn did_receive(
            &self,
            _center: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            done: &DynBlock<dyn Fn()>,
        ) {
            let key = response.notification().request().identifier().to_string();
            let action = response.actionIdentifier().to_string();
            if let Some(handle) = HANDLER.get() {
                if action == MARK_PAID {
                    handle(Response::MarkPaid(key));
                } else {
                    handle(Response::Open(key));
                }
            }
            done.call(());
        }
    }
);

/// Call once at launch, before the app finishes starting, so clicks that launched it arrive.
pub fn init(handler: Handler) {
    let _ = HANDLER.set(handler);
    let Some(center) = center() else { return };
    let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(), init] };
    center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
    std::mem::forget(delegate); // The center keeps only a weak reference.

    let action = UNNotificationAction::actionWithIdentifier_title_options(
        &NSString::from_str(MARK_PAID),
        &NSString::from_str("Mark as paid"),
        UNNotificationActionOptions::empty(),
    );
    let category = UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
        &NSString::from_str(CATEGORY),
        &NSArray::from_retained_slice(&[action]),
        &NSArray::new(),
        UNNotificationCategoryOptions::empty(),
    );
    center.setNotificationCategories(&NSSet::from_retained_slice(&[category]));
}

pub fn status() -> Status {
    let Some(center) = center() else { return Status::Unavailable };
    let (tx, rx) = channel();
    let block = RcBlock::new(move |s: NonNull<UNNotificationSettings>| {
        let _ = tx.send(unsafe { s.as_ref() }.authorizationStatus());
    });
    center.getNotificationSettingsWithCompletionHandler(&block);
    match rx.recv_timeout(Duration::from_secs(3)) {
        Ok(UNAuthorizationStatus::NotDetermined) => Status::Undecided,
        Ok(UNAuthorizationStatus::Denied) => Status::Denied,
        Ok(_) => Status::Allowed,
        Err(_) => Status::Unavailable,
    }
}

/// Show the system permission prompt. `then` runs once the user has answered.
pub fn ask(then: impl Fn() + Send + 'static) {
    let Some(center) = center() else { return };
    let block = RcBlock::new(move |_granted: Bool, error: *mut NSError| {
        if let Some(e) = unsafe { error.as_ref() } {
            eprintln!("Notification permission: {}", e.localizedDescription());
        }
        then();
    });
    center.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
        &block,
    );
}

/// Hand a notification to macOS and wait until it is accepted or refused.
pub fn send(id: &str, title: &str, body: &str, is_payment: bool) -> Result<(), String> {
    let center = center().ok_or("Notifications need the built app.")?;
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(title));
    content.setBody(&NSString::from_str(body));
    content.setSound(Some(&UNNotificationSound::defaultSound()));
    if is_payment {
        content.setCategoryIdentifier(&NSString::from_str(CATEGORY));
    }
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(id),
        &content,
        None,
    );
    let (tx, rx) = channel();
    let block = RcBlock::new(move |error: *mut NSError| {
        let _ = tx.send(match unsafe { error.as_ref() } {
            Some(e) => Err(e.localizedDescription().to_string()),
            None => Ok(()),
        });
    });
    center.addNotificationRequest_withCompletionHandler(&request, Some(&block));
    rx.recv_timeout(Duration::from_secs(5)).map_err(|_| "macOS didn't answer.".to_string())?
}

/// Clear reminders from Notification Center, e.g. once the bill is paid.
pub fn withdraw(ids: &[String]) {
    let Some(center) = center() else { return };
    let ids: Vec<_> = ids.iter().map(|i| NSString::from_str(i)).collect();
    center.removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&ids));
}

