import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { DraftC, DraftLine, Paper, PaperMark } from "@/entities";
import { Button } from "@/components/ui/button";
import { isConflict } from "@/services/api";
import {
  useFiveCsDraft,
  useSaveDraftNote,
} from "@/services/queries/fiveCsDraft";
import { usePaperMarks } from "@/services/queries/marks";
import { canMark } from "./pass1";
import { useDraftRun } from "./useDraftRun";

type Props = {
  paperId: string;
  paper: Paper | undefined;
  /** Jumps to a cited mark in the PDF. */
  onJump: (mark: PaperMark) => void;
};

type Choice = "keep" | "drop";
type Choices = Partial<Record<DraftC, Choice>>;

const C_LABELS: Record<DraftC, string> = {
  category: "Category",
  context: "Context",
  correctness: "Correctness",
  contributions: "Contributions",
};
const MIN_KEPT = 3;
const STALE_LINE = "Some marks this draft rests on have changed. Draft again.";
const EMPTY_LINE = "The model drafted no line the rules keep. Draft again.";

/** "Five Cs draft": an AI draft of the four Cs from the reader's kept marks; the reader keeps or drops each line, then saves the kept ones as a note. */
export function FiveCsDraftSection({ paperId, paper, onJump }: Props) {
  const marks = usePaperMarks(paperId);
  const draft = useFiveCsDraft(paperId);
  const save = useSaveDraftNote(paperId);
  const run = useDraftRun(paperId);
  // The choices belong to one draft: a new output_id reads as none made, so no effect is needed to reset them.
  const [picked, setPicked] = useState<{ outputId: string; choices: Choices }>({
    outputId: "",
    choices: {},
  });
  const current = draft.data ?? null;
  const choices: Choices =
    current && picked.outputId === current.output_id ? picked.choices : {};
  const keptMarks = (marks.data?.marks ?? []).filter(
    (mark) => mark.state === "kept",
  );
  const keptById = new Map(keptMarks.map((mark) => [mark.id, mark]));
  const keptLines = current
    ? current.lines.filter((line) => choices[line.c] === "keep")
    : [];
  const keep = keptLines.map((line) => line.c);
  const forThis = !!current && save.variables?.outputId === current.output_id;
  const saved = forThis && save.isSuccess;
  // Only a kept line's marks can block Save (spec §6), judged on the live marks so a drop shows at once.
  const changed =
    !!marks.data &&
    keptLines.some((line) =>
      line.marks.some((cited) => !keptById.has(cited.id)),
    );
  const stale = changed || (forThis && isConflict(save.error, "draft_stale"));

  function decide(outputId: string, c: DraftC, choice: Choice) {
    setPicked((prev) => ({
      outputId,
      choices: {
        ...(prev.outputId === outputId ? prev.choices : {}),
        [c]: choice,
      },
    }));
  }

  return (
    <div className="flex flex-col gap-2">
      {/* No button it couldn't run: under 3 kept marks the line below says what it needs. */}
      {(current || keptMarks.length >= MIN_KEPT) && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {current && `AI, from ${current.n_marks} marks you kept`}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={
              run.status === "running" ||
              !canMark(paper) ||
              keptMarks.length < MIN_KEPT
            }
            onClick={() => void run.start()}
          >
            <Sparkles aria-hidden />
            {current ? "Draft again" : "Draft from my marks"}
          </Button>
        </div>
      )}
      {marks.data && keptMarks.length < MIN_KEPT && (
        <p className="text-sm text-muted-foreground">
          Keep at least {MIN_KEPT} marks to draft the five Cs.
        </p>
      )}
      {run.status === "running" && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 text-sm"
        >
          <span>Drafting…</span>
          <Button size="sm" variant="outline" onClick={run.stop}>
            Stop
          </Button>
        </div>
      )}
      {run.status === "confirm" && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>Your kept marks go to {run.host}. Draft the five Cs?</span>
          <div className="flex gap-1">
            <Button size="sm" onClick={() => void run.confirm()}>
              Send and draft
            </Button>
            <Button size="sm" variant="ghost" onClick={run.stop}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {run.status === "error" && run.problem && (
        <p role="alert" className="text-sm text-destructive">
          {run.problem}
        </p>
      )}
      {current && (
        <>
          {current.lines.length === 0 && (
            <p className="text-sm text-muted-foreground">{EMPTY_LINE}</p>
          )}
          <ul className="flex flex-col gap-2">
            {current.lines.map((line) => (
              <DraftRow
                key={line.c}
                line={line}
                choice={choices[line.c]}
                keptById={keptById}
                onChoose={(choice) => decide(current.output_id, line.c, choice)}
                onJump={onJump}
              />
            ))}
            <li className="flex items-baseline gap-2 text-sm">
              <span className="font-medium">Clarity</span>
              <span className="text-muted-foreground">
                yours: how did it read?
              </span>
            </li>
          </ul>
          <div>
            <Button
              size="sm"
              disabled={keep.length === 0 || stale || save.isPending}
              onClick={() => save.mutate({ outputId: current.output_id, keep })}
            >
              Save kept lines as a five Cs note
            </Button>
          </div>
          {saved && (
            <p role="status" className="text-sm">
              Saved as a five Cs note.
            </p>
          )}
          {stale && (
            <p role="alert" className="text-sm text-destructive">
              {STALE_LINE}
            </p>
          )}
        </>
      )}
    </div>
  );
}

type RowProps = {
  line: DraftLine;
  choice: Choice | undefined;
  keptById: Map<string, PaperMark>;
  onChoose: (choice: Choice) => void;
  onJump: (mark: PaperMark) => void;
};

/** One C of the draft: its text, a button per cited mark, and Keep / Drop. A cited mark no longer kept has no button target. */
function DraftRow({ line, choice, keptById, onChoose, onJump }: RowProps) {
  const label = C_LABELS[line.c];
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{label}</span>
        <span>{line.text}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {line.marks.map((cited) => {
          const mark = keptById.get(cited.id);
          return (
            <Button
              key={cited.id}
              size="sm"
              variant="ghost"
              aria-label={`[M${cited.k}] Show mark`}
              title={mark ? undefined : "This mark is no longer kept"}
              disabled={!mark}
              onClick={() => mark && onJump(mark)}
            >
              [M{cited.k}]
            </Button>
          );
        })}
        <Button
          size="sm"
          variant={choice === "keep" ? "default" : "outline"}
          aria-label={`Keep: ${label}`}
          aria-pressed={choice === "keep"}
          onClick={() => onChoose("keep")}
        >
          Keep
        </Button>
        <Button
          size="sm"
          variant={choice === "drop" ? "default" : "outline"}
          aria-label={`Drop: ${label}`}
          aria-pressed={choice === "drop"}
          onClick={() => onChoose("drop")}
        >
          Drop
        </Button>
      </div>
    </li>
  );
}
