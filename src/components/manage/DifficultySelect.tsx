import { DIFFICULTY_MULTIPLIER, PLANNED_MULTIPLIER, XP_BASE } from "@/lib/xp/constants";

const LABELS = { easy: "Easy", normal: "Normal", hard: "Hard" } as const;
const LEVELS = ["easy", "normal", "hard"] as const;

// How much a Mission takes out of you. It sets its XP, and is fixed at the
// moment of completing it.
export function DifficultySelect({
  defaultValue = "normal",
  value,
  onChange,
  small = false,
}: {
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  small?: boolean;
}) {
  return (
    <label className={`flex flex-col gap-1 text-foreground/60 ${small ? "text-xs" : "text-sm"}`}>
      Difficulty
      <select
        name="difficulty"
        {...(value === undefined ? { defaultValue } : { value })}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        className={`rounded border border-foreground/20 bg-transparent px-2 py-1 text-foreground ${
          small ? "text-xs" : "text-sm"
        }`}
      >
        {LEVELS.map((level) => {
          const base = XP_BASE.mission * DIFFICULTY_MULTIPLIER[level];
          return (
            <option key={level} value={level}>
              {LABELS[level]} · {base} XP ({Math.round(base * PLANNED_MULTIPLIER)} planned)
            </option>
          );
        })}
      </select>
      <span className="text-xs text-foreground/45">
        Easy: under 30 min · Normal: one work session · Hard: several hours, or very demanding
      </span>
    </label>
  );
}
