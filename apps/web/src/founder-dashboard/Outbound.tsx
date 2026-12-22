import { T, useGT } from "gt-react";
import { HandIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import type { Workspace } from "./Dashboard";
import { category, images, isAutonomous, type Outbound } from "./records";
import { card, muted, OpenThread, ThreadReply, Visual, type Thread } from "./shared";
import { OPERATIONS, OUTBOUND } from "./workspace";

type Entry = { row: Outbound; space: Workspace; thread: Thread | undefined };

function BreakIn({ row, space, thread }: Entry) {
  const gt = useGT();
  const stopChoices = row.lane
    ? [gt`Pause this lane until I confirm.`, gt`Keep this item, stop follow-ups on this lane.`]
    : [gt`Stop and wait for my review.`];

  return (
    <SheetPopup>
      <SheetHeader>
        <SheetTitle>
          <T>Break In</T>
        </SheetTitle>
      </SheetHeader>
      <div className="space-y-5 overflow-y-auto p-5 text-sm wrap-anywhere">
        <div>
          <p className={muted}>
            {space.label} · {row.ref}
          </p>
          <h3 className="font-semibold">{row.title ?? row.subject ?? row.type}</h3>
          {row.lane && <p className={muted}>{row.lane}</p>}
        </div>
        {thread ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={muted}>{thread.title}</span>
              <OpenThread thread={thread} />
            </div>
            <p className={muted}>
              <T>
                Send a steering or stop note directly to the owning thread. It does not recall
                anything already delivered externally.
              </T>
            </p>
            <ThreadReply
              thread={thread}
              context={`Break In · ${row.ref}${row.lane ? ` (lane: ${row.lane})` : ""}`}
              choices={stopChoices}
            />
          </>
        ) : (
          <p className={muted}>
            <T>
              No matching live thread in this workspace. Open the company lead thread to pause this
              lane.
            </T>
          </p>
        )}
      </div>
    </SheetPopup>
  );
}

function RecordCard({ row, space, thread }: Entry) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const before = row.assets?.before ?? row.before;
  const after = row.assets?.after ?? row.after;
  const operation = row.operation;
  const verified = row.state === "verified" && !!row.receipt;
  return (
    <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={muted}>
          {space.label} · {new Date(row.at).toLocaleString()}
        </div>
        <Badge variant={verified ? "success" : "secondary"}>{row.state}</Badge>
      </div>
      <div>
        <h3 className="font-semibold">{row.title ?? row.subject ?? row.ref}</h3>
        <p className={muted}>
          {row.lane || row.type}
          {isAutonomous(row) && (
            <>
              {" "}
              · <T>Autonomous</T>
            </>
          )}
          {!verified && (
            <>
              {" "}
              · <T>Not verified</T>
            </>
          )}
        </p>
      </div>
      {(row.from || row.to) && (
        <p className={muted}>
          {row.from} → {row.to}
        </p>
      )}
      {row.body && <p className="whitespace-pre-wrap">{row.body}</p>}
      {(before || after) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {before && <Visual project={space.project} path={before} label={gt`Before`} />}
          {after && <Visual project={space.project} path={after} label={gt`After`} />}
        </div>
      )}
      {images(row).map((path) => (
        <Visual key={path} path={path} label={row.title ?? row.ref} project={space.project} />
      ))}
      <div className="flex items-start justify-between gap-2">
        <details className={muted}>
          <summary className="cursor-pointer">
            <T>Source & receipt</T>
          </summary>
          <code>
            {operation ? OPERATIONS + "/" + row.ref + ".json" : OUTBOUND + " · " + row.ref}
          </code>
          {row.receipt && <p>{row.receipt}</p>}
          {operation && (
            <>
              <p>{operation.authorization_ref}</p>
              <p>{operation.fingerprint}</p>
              {operation.history?.map((event) => (
                <p key={event.at + event.event}>
                  {event.at} · {event.event} {event.note}
                </p>
              ))}
            </>
          )}
        </details>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <HandIcon />
          <T>Break In</T>
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        {open && <BreakIn row={row} space={space} thread={thread} />}
      </Sheet>
    </article>
  );
}

export function OutboundFeed({
  spaces,
  entries,
  more,
}: {
  spaces: Workspace[];
  entries: readonly Entry[];
  more: () => void;
}) {
  const gt = useGT();
  const filters = {
    all: gt`All`,
    email: gt`Emails & Replies`,
    website: gt`Website Changes`,
    social: gt`Social & Ads`,
    document: gt`Documents`,
  };
  const [filter, setFilter] = useState("all");
  const [autonomous, setAutonomous] = useState(false);
  const rows = entries
    .filter(
      ({ row }) =>
        (filter === "all" || category(row) === filter) && (!autonomous || isAutonomous(row)),
    )
    .toSorted((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at));
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight">
        <T>Everything leaving the company</T>
      </h2>
      <div className="flex flex-wrap items-center gap-1">
        {Object.entries(filters).map(([id, label]) => (
          <Button
            key={id}
            size="sm-pill"
            variant={id === filter ? "secondary" : "ghost-muted"}
            aria-pressed={id === filter}
            onClick={() => setFilter(id)}
          >
            {label}
          </Button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs">
          <Switch size="sm" checked={autonomous} onCheckedChange={setAutonomous} />
          <T>Autonomous only</T>
        </label>
      </div>
      <div className={muted}>
        {spaces.map(
          ({ key, files, label }) =>
            files &&
            (files.outboundMissing || files.total > 0) && (
              <p key={key}>
                {label} ·{" "}
                {files.outboundMissing && (
                  <>
                    <T>Not wired yet</T> · <code>{OUTBOUND}</code>{" "}
                  </>
                )}
                {files.total > 0 && (
                  <>
                    <code>{OPERATIONS}</code> · {files.shown}/{files.total}
                  </>
                )}
              </p>
            ),
        )}
      </div>
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        {rows.map((entry) => (
          <RecordCard
            key={JSON.stringify([entry.space.groupKey, !!entry.row.operation, entry.row.ref])}
            {...entry}
          />
        ))}
      </div>
      {!rows.length && (
        <p className={muted}>
          <T>No matching records loaded.</T>
        </p>
      )}
      {spaces.some(({ files }) => files && files.shown < files.total) && (
        <Button variant="outline" size="sm" onClick={more}>
          <T>Load more operations</T>
        </Button>
      )}
    </section>
  );
}
