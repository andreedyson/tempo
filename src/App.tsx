import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type System, type View } from "./api";
import { monthHue } from "./calendar";
import { Form, type Draft } from "./Form";
import { Home } from "./Home";
import { Picker } from "./Picker";
import { Settings } from "./Settings";

export type Page =
  | { name: "home" }
  | { name: "pick"; date?: string }
  | { name: "form"; draft: Draft }
  | { name: "settings" };

export function App() {
  const [view, setView] = useState<View>();
  const [system, setSystem] = useState<System>();
  const [page, setPage] = useState<Page>({ name: "home" });
  const [selected, setSelected] = useState<string | null>(null);
  const [period, setPeriod] = useState<string | null>(null); // null follows today's month
  const [landed, setLanded] = useState<string | null>(null);
  // Each opening of the popover is a new Home, so its entrance plays again.
  const [opening, setOpening] = useState(0);
  const arrival = useRef<"open" | "back">("open");
  if (page.name !== "home") arrival.current = "back";
  const pageName = useRef(page.name);
  pageName.current = page.name;

  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    const next = await api.view(period);
    if (ticket === latest.current) setView(next);
    setSystem(await api.system());
  }, [period]);

  useEffect(() => {
    void load();
    const stop = listen("changed", () => void load());
    return () => void stop.then((f) => f());
  }, [load]);

  const showMonth = useCallback((next: string | null) => {
    setSelected(null);
    setLanded(null);
    setPeriod(next);
  }, []);
  const showDay = useCallback((date: string) => {
    setPeriod(date.slice(0, 7));
    setSelected(date);
    setPage({ name: "home" });
  }, []);

  useEffect(() => {
    const stops = [
      // Reopening starts at today, but never throws away a half-filled form.
      listen("shown", () => {
        if (pageName.current !== "home") return void load();
        // Fetched first, so the popover opens on today instead of turning pages to get there.
        const ticket = ++latest.current;
        void api.view(null).then((today) => {
          if (ticket !== latest.current) return;
          arrival.current = "open";
          setView(today);
          showMonth(null);
          setOpening((n) => n + 1);
        });
        void api.system().then(setSystem);
      }),
      listen<string>("open-day", (e) => showDay(e.payload)),
      listen<string>("open-page", (e) => setPage(e.payload === "add" ? { name: "pick" } : { name: "settings" })),
    ];
    return () => stops.forEach((s) => void s.then((f) => f()));
  }, [load, showDay, showMonth]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (page.name !== "home") setPage({ name: "home" });
        else if (selected) setSelected(null);
        else void api.hide();
      } else if (e.metaKey && e.key === "n") {
        e.preventDefault();
        setPage({ name: "pick" });
      } else if (e.metaKey && e.key === ",") {
        e.preventDefault();
        setPage({ name: "settings" });
      } else if (page.name === "home" && view && !e.metaKey && !e.altKey) {
        if (e.key === "ArrowLeft") showMonth(view.prev);
        if (e.key === "ArrowRight") showMonth(view.next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, selected, view, showMonth]);

  const hue = view && monthHue(view.period);
  useLayoutEffect(() => {
    if (hue !== undefined) document.documentElement.style.setProperty("--h", String(hue));
  }, [hue]);

  if (!view) return null;
  const home = () => setPage({ name: "home" });

  const screen = () => {
    switch (page.name) {
      case "home":
        return (
          <Home
            key={`home-${opening}`}
            view={view}
            system={system}
            selected={selected}
            landed={landed}
            arrival={arrival.current}
            onSelect={setSelected}
            onShowDay={showDay}
            onMonth={showMonth}
            onPage={setPage}
          />
        );
      case "pick":
        return (
          <Picker
            key="pick"
            title="Add a payment"
            onBack={home}
            onPick={(icon, name) => setPage({ name: "form", draft: { id: null, icon, name, date: page.date } })}
          />
        );
      case "form":
        return (
          <Form
            key="form"
            view={view}
            draft={page.draft}
            onDone={home}
            onSaved={(date) => {
              showDay(date);
              setLanded(date);
            }}
          />
        );
      case "settings":
        return <Settings key="settings" view={view} system={system} onBack={home} reload={load} />;
    }
  };
  // The desk stays put while the pages on it come and go.
  return <div className="desk">{screen()}</div>;
}
