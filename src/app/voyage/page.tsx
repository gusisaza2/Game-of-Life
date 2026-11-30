// The macro Voyage Map (design doc Section 18.1/18.2): the account-level
// counterpart to a Goal's Milestone path, using the exact same node/route
// visual language (WindingPath.tsx) at the whole-journey scale -- one node per
// level, 0 to 16, each named with its stage.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getTotalXp } from "@/lib/progress/ledger-db";
import { MAX_LEVEL } from "@/lib/xp/constants";
import { levelProgress, stageOf } from "@/lib/xp/levels";
import { WindingPath, type PathNode } from "@/components/WindingPath";

// Neutral teal (the app's own accent-primary), not tied to any one Area --
// the journey itself isn't scoped to a single Area the way a Goal is.
const VOYAGE_COLOR = { accent: "#0d9488", soft: "#0d94881a" };

export default async function VoyagePage() {
  const supabase = await createClient();
  const { data: player } = await supabase.from("players").select("id, xp_level").single();

  if (!player) {
    return (
      <main className="flex-1 flex items-center justify-center p-8">
        <p className="text-foreground/60">No player found.</p>
      </main>
    );
  }

  const level: number = player.xp_level;
  const progress = levelProgress(level, await getTotalXp(player.id));
  const nodes: PathNode[] = Array.from({ length: MAX_LEVEL + 1 }, (_, node) => ({
    id: String(node),
    label: `Level ${node} · ${stageOf(node)}`,
    status: node < level ? "completed" : node === level ? "current" : "locked",
  }));

  return (
    <main className="flex-1 flex flex-col items-center gap-6 p-6 sm:p-12">
      <div className="w-full max-w-md flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Voyage</h1>
        <Link href="/" className="link-hover text-sm text-foreground/50">
          ← Today
        </Link>
      </div>
      <p className="w-full max-w-md text-sm text-foreground/60">
        {progress.kind === "max"
          ? "Max level in this version"
          : progress.kind === "recovering"
            ? `${progress.remaining} XP to get back to Level ${level}'s mark`
            : `${progress.remaining} XP to Level ${level + 1}`}
      </p>
      <div className="w-full max-w-md">
        <WindingPath nodes={nodes} color={VOYAGE_COLOR} scale={1.3} nodeShape="hexagon" />
      </div>
    </main>
  );
}
