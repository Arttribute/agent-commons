import { useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SetupActions({
  onAnswer,
  answer,
  disabled,
  finish,
  loading,
}: {
  onAnswer: (value: string) => void;
  answer?: string;
  disabled?: boolean;
  finish?: boolean;
  loading?: boolean;
}) {
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading) return;
    // Measure after the async controls arrive, including when the step is
    // taller than the phone viewport. Keep the question visible at the top.
    const turn = actions.current?.closest("[data-setup-turn]");
    if (!turn) return;
    const viewport = turn.closest("[data-radix-scroll-area-viewport]");
    const tall = viewport && turn.clientHeight >= viewport.clientHeight - 32;
    turn.scrollIntoView({ block: tall ? "start" : "nearest" });
  }, [loading]);
  return (
    <div ref={actions} className="mt-3 flex flex-wrap items-center gap-2">
      {answer && (
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          className="gap-1.5 rounded-full px-4"
          onClick={() => onAnswer(answer)}
        >
          {finish ? "Review setup" : "Continue"}
          <ArrowRight className="size-3.5" />
        </Button>
      )}
      {!answer && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onAnswer("Not now")}
          className="rounded-full px-4"
        >
          Not now
        </Button>
      )}
    </div>
  );
}
