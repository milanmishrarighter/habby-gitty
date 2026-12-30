import { Capacitor, registerPlugin } from "@capacitor/core";

/** Food reminders, scheduled natively on the phone (RemindersPlugin.java). */
export type ReminderSound = "silent" | "default" | "chime" | "ping";

export interface ReminderConfig {
  enabled: boolean;
  intervalMinutes: number;
  startMinute: number; // active hours, minutes after midnight
  endMinute: number;
  sound: ReminderSound;
}

export interface ReminderState extends ReminderConfig {
  nextAt: number;     // epoch ms of the next reminder, 0 when off
  permitted: boolean; // notifications allowed for the app
}

interface RemindersPlugin {
  getConfig(): Promise<ReminderState>;
  setConfig(config: ReminderConfig): Promise<ReminderState>;
  test(): Promise<void>;
  requestNotificationPermission(): Promise<{ permitted: boolean }>;
}

export const Reminders = registerPlugin<RemindersPlugin>("Reminders");
export const remindersAvailable = () => Capacitor.isNativePlatform();

export const SOUND_LABELS: Record<ReminderSound, string> = {
  silent: "Silent",
  default: "Phone default",
  chime: "Chime",
  ping: "Ping",
};

export const INTERVALS = [30, 60, 90, 120, 180, 240];

export const intervalLabel = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${minutes / 60} h`.replace(".5 h", "½ h");

export const toTime = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export const fromTime = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
