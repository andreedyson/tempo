import { useState } from "react";
import { api, type Settings as Values, type System, type View } from "./api";
import { PageHeader, Select, Switch } from "./parts";

type Props = { view: View; system: System | undefined; onBack: () => void; reload: () => Promise<void> };

const NOTIFICATIONS = {
  allowed: "On",
  denied: "Off in System Settings",
  undecided: "Not set up yet",
  unavailable: "Only available in the built app",
};

export function Settings({ view, system, onBack, reload }: Props) {
  const [message, setMessage] = useState<{ text: string; bad: boolean }>();
  const status = system?.notifications ?? "undecided";

  const run = async (work: Promise<unknown>, done = "") => {
    setMessage(undefined);
    try {
      await work;
      if (done) setMessage({ text: done, bad: false });
    } catch (e) {
      setMessage({ text: String(e), bad: true });
    }
    await reload();
  };
  const save = (change: Partial<Values>) => run(api.saveSettings({ ...view.settings, ...change }));

  return (
    <main className="page">
      <PageHeader title="Settings" onBack={onBack} />
      <div className="scroll settings">
        <h2>Reminders</h2>
        <div className="group">
          <label className="setting">
            <span>
              Remind me at
              <small>The day before, and on the day</small>
            </span>
            <input type="time" defaultValue={view.settings.remind_at.slice(0, 5)} onChange={(e) => e.target.value && void save({ remind_at: e.target.value })} />
          </label>
          <div className="setting">
            <span>
              Notifications
              <small>{NOTIFICATIONS[status]}</small>
            </span>
            {status === "undecided" && (
              <button type="button" className="secondary" onClick={() => void run(api.askPermission())}>
                Turn on
              </button>
            )}
            {status === "denied" && (
              <button type="button" className="secondary" onClick={() => void run(api.openNotificationSettings())}>
                Open settings
              </button>
            )}
            {status === "allowed" && (
              <button type="button" className="secondary" onClick={() => void run(api.testNotification(), "Test sent. It should be at the top right of your screen.")}>
                Send a test
              </button>
            )}
          </div>
        </div>

        <h2>General</h2>
        <div className="group">
          <label className="setting">
            <span>Appearance</span>
            <Select value={view.settings.theme} onChange={(e) => void save({ theme: e.target.value as Values["theme"] })}>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">Match Mac</option>
            </Select>
          </label>
          <div className="setting">
            <span>
              Open at login
              <small>Tempo can only remind you while it's running</small>
            </span>
            <Switch label="Open at login" on={system?.launch_at_login ?? false} onChange={(on) => void run(api.launchAtLogin(on))} />
          </div>
          <div className="setting">
            <span>
              Countdown in the menu bar
              <small>Days until the next payment, like 2d</small>
            </span>
            <Switch label="Countdown in the menu bar" on={view.settings.show_countdown} onChange={(on) => void save({ show_countdown: on })} />
          </div>
          <label className="setting">
            <span>Currency for new payments</span>
            <Select value={view.settings.currency} onChange={(e) => void save({ currency: e.target.value })}>
              {view.currencies.map((c) => (
                <option key={c.code}>{c.code}</option>
              ))}
            </Select>
          </label>
        </div>
        {message && (
          <p className={message.bad ? "error" : "hint"} role="status">
            {message.text}
          </p>
        )}
        <p className="hint">Your payments are stored only on this Mac.</p>
      </div>
      <footer className="quit">
        <button type="button" className="secondary" onClick={() => void api.quit()}>
          Quit Tempo
        </button>
      </footer>
    </main>
  );
}
