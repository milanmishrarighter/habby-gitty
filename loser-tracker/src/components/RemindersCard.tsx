import React from "react";
import { format } from "date-fns";
import { Toggle } from "../screens/FoodScreen";
import {
  INTERVALS, ReminderConfig, ReminderSound, ReminderState, Reminders, SOUND_LABELS,
  fromTime, intervalLabel, remindersAvailable, toTime,
} from "../lib/reminders";

/**
 * "Eaten something recently?" notifications. Settings belong to this phone and
 * apply as soon as they change, unlike the rest of Settings.
 */
const RemindersCard: React.FC<{ notify: (text: string, tone?: "ok" | "error") => void }> = ({ notify }) => {
  const [state, setState] = React.useState<ReminderState | null>(null);

  React.useEffect(() => {
    if (remindersAvailable()) Reminders.getConfig().then(setState).catch(err => notify(`Reminders: ${err}`, "error"));
  }, [notify]);

  const apply = async (patch: Partial<ReminderConfig>) => {
    if (!state) return;
    const next = { ...state, ...patch };
    if (next.enabled && !state.permitted) {
      const { permitted } = await Reminders.requestNotificationPermission();
      if (!permitted) {
        notify("Allow notifications for Loser Tracker in your phone's settings to get reminders.", "error");
        return;
      }
    }
    try {
      const saved = await Reminders.setConfig({
        enabled: next.enabled, intervalMinutes: next.intervalMinutes,
        startMinute: next.startMinute, endMinute: next.endMinute, sound: next.sound,
      });
      setState(saved);
    } catch (err) {
      notify(`Couldn't save reminders: ${err}`, "error");
    }
  };

  const test = async () => {
    if (state && !state.permitted) {
      const { permitted } = await Reminders.requestNotificationPermission();
      if (!permitted) return notify("Notifications are turned off for Loser Tracker.", "error");
      setState({ ...state, permitted });
    }
    await Reminders.test();
  };

  if (!remindersAvailable()) {
    return (
      <section className="card p-5">
        <p className="label">Reminders</p>
        <p className="text-xs text-mute mt-2">Reminders work in the Android app.</p>
      </section>
    );
  }
  if (!state) return null;

  return (
    <section className="card p-5 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="label">Reminders</p>
          <p className="text-xs text-mute mt-1.5">“Eaten something recently? Record it now.” Tap it to start a voice note.</p>
        </div>
        <Toggle checked={state.enabled} onChange={on => apply({ enabled: on })} />
      </div>

      {state.enabled && (
        <div className="space-y-4 anim-fade-up">
          <div>
            <p className="text-sm mb-2">Every</p>
            <div className="flex flex-wrap gap-2">
              {INTERVALS.map(m => (
                <button
                  key={m}
                  onClick={() => apply({ intervalMinutes: m })}
                  className={`rounded-full px-3.5 py-1.5 text-xs border transition ${state.intervalMinutes === m ? "bg-ink text-bg border-ink" : "border-line text-mute"}`}
                >
                  {intervalLabel(m)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-sm mb-2">Only between</p>
            <div className="flex items-center gap-2">
              <input className="field py-2 text-sm" type="time" value={toTime(state.startMinute)} onChange={e => e.target.value && apply({ startMinute: fromTime(e.target.value) })} />
              <span className="text-mute text-xs">and</span>
              <input className="field py-2 text-sm" type="time" value={toTime(state.endMinute)} onChange={e => e.target.value && apply({ endMinute: fromTime(e.target.value) })} />
            </div>
          </div>

          <div>
            <p className="text-sm mb-2">Sound</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(SOUND_LABELS) as ReminderSound[]).map(sound => (
                <button
                  key={sound}
                  onClick={() => apply({ sound })}
                  className={`rounded-full px-3.5 py-1.5 text-xs border transition ${state.sound === sound ? "bg-ink text-bg border-ink" : "border-line text-mute"}`}
                >
                  {SOUND_LABELS[sound]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-mute">
              {state.nextAt ? `Next one around ${format(new Date(state.nextAt), "EEE h:mm a")}` : ""}
            </p>
            <button className="btn-ghost text-xs shrink-0" onClick={test}>Send a test</button>
          </div>
        </div>
      )}
    </section>
  );
};

export default RemindersCard;
