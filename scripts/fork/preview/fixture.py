"""Snapshot this machine's T3 thread lists and schedules for the board preview.

Read-only. Writes ~/.cache/t3code-founder-preview/fixture.json, outside the repository, because
thread titles and last messages are company data.
"""

import json
import sqlite3
import sys
from pathlib import Path

DB = Path.home() / ".t3/userdata/statev2.sqlite"
OUT = Path.home() / ".cache/t3code-founder-preview/fixture.json"
SINCE_DAYS = 14


def rows(db, sql, *args):
    return db.execute(sql, args).fetchall()


def main(roots):
    db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    projects, threads, results, tasks = [], [], {}, []
    for root in roots:
        project = db.execute(
            "select project_id, title, workspace_root from projection_projects "
            "where workspace_root = ? and deleted_at is null",
            (root,),
        ).fetchone()
        if project is None:
            sys.exit(f"No live T3 project at {root}")
        projects.append(dict(project))
        for row in rows(
            db,
            "select thread_id, payload_json, updated_at from orchestration_v2_projection_threads "
            "where project_id = ? and deleted_at is null and archived_at is null "
            f"and updated_at > datetime('now', '-{SINCE_DAYS} days') order by updated_at desc",
            project["project_id"],
        ):
            thread = json.loads(row["payload_json"])
            run = db.execute(
                "select payload_json from orchestration_v2_projection_runs "
                "where thread_id = ? order by ordinal desc limit 1",
                (row["thread_id"],),
            ).fetchone()
            request = db.execute(
                "select kind, created_at from orchestration_v2_projection_runtime_requests "
                "where thread_id = ? and status = 'pending' limit 1",
                (row["thread_id"],),
            ).fetchone()
            thread["run"] = json.loads(run["payload_json"]) if run else None
            thread["request"] = dict(request) if request else None
            threads.append(thread)
            if (thread.get("lineage") or {}).get("relationshipToParent") != "subagent":
                last = db.execute(
                    "select payload_json from orchestration_v2_projection_messages "
                    "where thread_id = ? and role = 'assistant' order by created_at desc limit 1",
                    (row["thread_id"],),
                ).fetchone()
                if last:
                    results[row["thread_id"]] = json.loads(last["payload_json"]).get("text", "")
        for row in rows(
            db,
            "select task_id, title, enabled, schedule_json, project_id, thread_id, next_run_at, "
            "last_run_at, last_run_status, last_run_error, run_count, created_at, updated_at "
            "from scheduled_tasks where project_id = ?",
            project["project_id"],
        ):
            tasks.append(
                {
                    "id": row["task_id"],
                    "title": row["title"],
                    "enabled": bool(row["enabled"]),
                    "schedule": json.loads(row["schedule_json"]),
                    "projectId": row["project_id"],
                    "threadId": row["thread_id"],
                    "nextRunAt": row["next_run_at"],
                    "lastRunAt": row["last_run_at"],
                    "lastRunStatus": row["last_run_status"],
                    "lastRunError": row["last_run_error"],
                    "runCount": row["run_count"],
                    "createdAt": row["created_at"],
                    "updatedAt": row["updated_at"],
                }
            )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps(
            {"projects": projects, "threads": threads, "results": results, "tasks": tasks},
            ensure_ascii=False,
        )
    )
    print(OUT, len(threads), "threads", len(tasks), "schedules")


if __name__ == "__main__":
    main(sys.argv[1:])
