import { diffWords } from "diff";
import { T } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";

/** One text against another, with what was taken out and what was put in. */
export function Changes({ before, after }: { before: string; after: string }) {
  return (
    <p className="max-w-prose rounded-lg bg-foreground/5 px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap">
      {diffWords(before, after).map((part, index) => {
        const key = `${index}:${part.value}`;
        return part.added ? (
          <ins key={key} className="bg-success/20 no-underline">
            {part.value}
          </ins>
        ) : part.removed ? (
          <del key={key} className="text-muted-foreground">
            {part.value}
          </del>
        ) : (
          // Far from any change only the edges are needed to know where it is.
          <span key={key}>
            {part.value.length > 160
              ? `${part.value.slice(0, 70)} … ${part.value.slice(-70)}`
              : part.value}
          </span>
        );
      })}
    </p>
  );
}

/** A text that came back to him: he reads what is new in it, not all of it again. */
export function SinceLast({ before, after }: { before: string | undefined; after: string | null }) {
  const [open, setOpen] = useState(false);
  if (!before || !after || before === after) return null;
  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen((shown) => !shown)}
      >
        <ChevronDownIcon className={open ? "rotate-180" : ""} />
        <T>What is new since you answered</T>
      </Button>
      {open && <Changes before={before} after={after} />}
    </div>
  );
}
