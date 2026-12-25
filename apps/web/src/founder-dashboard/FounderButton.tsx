import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { PanelsTopLeftIcon } from "lucide-react";
import { lazy, type ComponentType, type ReactNode } from "react";
import { useSidebarMobile } from "~/components/ui/sidebar";
import { writeLocalStorageValue } from "~/hooks/useLocalStorage";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { environmentProjects } from "~/state/projects";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { environmentThreadShells } from "~/state/threads";
import { COMPANY, selectThreads, waiting } from "./scope";
import { QuestionWatch, useQuestionCount } from "./workspace";

export const FounderPage = lazy(() => import("./Dashboard"));

export function useFounderMenu() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return {
    items: (group: SidebarProjectSnapshot) =>
      group.isScratch || group.archived ? [] : [{ id: "founder", label: gt`Founder Dashboard` }],
    open(key: string) {
      writeLocalStorageValue(COMPANY, key, "", Schema.String);
      if (isMobile) setOpenMobile(false);
      void navigate({ to: "/", search: { founder: true } });
    },
  };
}

export function FounderButton({
  item: Item,
  close,
}: {
  item: ComponentType<{ icon: ReactNode; label: string; onClick: () => void }>;
  close: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom).filter(
    (p) => !p.archivedAt && !p.isScratch,
  );
  const requests = useAtomValue(
    environmentThreadShells.quietThreadShellsAtom,
    (threads) => selectThreads(threads.filter(waiting), projects, live).length,
  );
  const questions = useQuestionCount((state) => state.count);
  const stopped = useQuestionCount((state) => state.stopped);
  const count = requests + questions;
  return (
    <Item
      label={
        stopped === 0
          ? gt`Founder Dashboard`
          : gt`Founder Dashboard: you are the blocker (${{ n: stopped }})`
      }
      icon={
        <>
          <QuestionWatch />
          <PanelsTopLeftIcon />
          {count > 0 && (
            <span
              className={`absolute -top-0.5 -right-0.5 min-w-3.5 rounded-full px-0.5 text-center text-3xs leading-3.5 font-semibold ${
                stopped > 0
                  ? "bg-destructive text-background"
                  : "bg-primary text-primary-foreground"
              }`}
            >
              {stopped || count}
            </span>
          )}
        </>
      }
      onClick={() => {
        close();
        void navigate({ to: "/", search: { founder: true } });
      }}
    />
  );
}
