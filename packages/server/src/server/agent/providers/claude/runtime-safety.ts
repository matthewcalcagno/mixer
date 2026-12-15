import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { RunningCommand } from "@mixer/protocol/messages";
import { parseClaudeCodeVersion } from "./model-manifest.js";

/** Process-local background ownership. Completion delivery can follow an empty roster. */
export class ClaudeRuntimeSafety {
  private supported = false;
  private liveTasks = new Set<string>();
  private readonly awaitingNotifications = new Set<string>();
  private shellTasks = new Map<string, RunningCommand>();

  listRunningCommands(): RunningCommand[] {
    return [...this.shellTasks.values()];
  }

  hasRunningCommand(id: string): boolean {
    return this.shellTasks.has(id);
  }

  reset(): void {
    this.supported = false;
    this.liveTasks.clear();
    this.awaitingNotifications.clear();
    this.shellTasks.clear();
  }

  observe(message: SDKMessage): void {
    if (message.type !== "system") return;
    if (message.subtype === "init") {
      // 2.1.292 is a known roster-capable release. Older binaries can demonstrate
      // support by sending a roster; a fresh process starts with an empty roster.
      const version = parseClaudeCodeVersion(message.claude_code_version ?? "");
      if (
        version &&
        (version[0] > 2 ||
          (version[0] === 2 && (version[1] > 1 || (version[1] === 1 && version[2] >= 292))))
      )
        this.supported = true;
    }
    if (message.subtype === "background_tasks_changed") {
      this.supported = true;
      this.liveTasks = new Set(message.tasks.map((task) => task.task_id));
      for (const id of this.liveTasks) this.awaitingNotifications.add(id);
      const shellTasks = new Map<string, RunningCommand>();
      for (const task of message.tasks) {
        if (task.task_type !== "local_bash") continue;
        shellTasks.set(task.task_id, {
          id: task.task_id,
          command: task.description,
          startedAt: this.shellTasks.get(task.task_id)?.startedAt ?? Date.now(),
          canStop: true,
        });
      }
      this.shellTasks = shellTasks;
    }
    if (message.subtype === "task_notification") {
      this.awaitingNotifications.delete(message.task_id);
      this.shellTasks.delete(message.task_id);
    }
  }

  canStopRuntime(): boolean {
    return this.supported && this.liveTasks.size === 0 && this.awaitingNotifications.size === 0;
  }
}
