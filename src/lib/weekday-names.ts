import type { Weekday } from "@/lib/xp/dates";

export const WEEKDAY_NAMES: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

export const listWeekdays = (days: readonly Weekday[]) => days.map((day) => WEEKDAY_NAMES[day]).join(" and ");
