import type { DaemonClient } from "@mixer/client/internal/daemon-client";
import type { RunningCommand } from "@mixer/protocol/messages";
import { TerminalSquare } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { Button } from "@/components/ui/button";
import { useSessionStore } from "@/stores/session-store";

const TerminalIcon = withUnistyles(TerminalSquare, (theme) => ({
  color: theme.colors.foregroundMuted,
}));

export function RunningCommands({ serverId, agentId }: { serverId: string; agentId: string }) {
  const active = useRetainedPanelActive();
  const client = useSessionStore((state) => {
    const session = state.sessions[serverId];
    const agent = session?.agentDetails.get(agentId) ?? session?.agents.get(agentId);
    if (agent?.provider !== "claude" && agent?.provider !== "opencode") return null;
    return session?.serverInfo?.features?.runningCommands ? session.client : null;
  });
  return active && client ? (
    <CommandStrip key={`${serverId}:${agentId}`} client={client} agentId={agentId} />
  ) : null;
}

function CommandStrip({ client, agentId }: { client: DaemonClient; agentId: string }) {
  const { t } = useTranslation();
  const [commands, setCommands] = useState<RunningCommand[]>([]);
  const [now, setNow] = useState(Date.now);
  const [expanded, setExpanded] = useState(false);
  const toggleExpanded = useCallback(() => setExpanded((value) => !value), []);
  const accessibilityState = useMemo(() => ({ expanded }), [expanded]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const latest = await client.listRunningCommands(agentId);
        if (!active) return;
        setCommands(latest);
        setNow(Date.now());
      } catch {
        // A failed refresh does not establish that the commands have exited.
      }
      if (active) timer = setTimeout(refresh, 1_000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [agentId, client]);

  if (commands.length === 0) return null;
  return (
    <View style={styles.strip} testID="running-commands">
      {commands.length > 1 ? (
        <Button
          size="xs"
          variant="ghost"
          leftIcon={TerminalIcon}
          accessibilityState={accessibilityState}
          onPress={toggleExpanded}
          style={styles.expand}
        >
          {t("agentPanel.runningCommands.count", { count: commands.length })}
        </Button>
      ) : null}
      {expanded || commands.length === 1 ? (
        <ScrollView style={styles.list}>
          {commands.map((command) => (
            <CommandRow
              key={command.id}
              command={command}
              now={now}
              client={client}
              agentId={agentId}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

function CommandRow({
  command,
  now,
  client,
  agentId,
}: {
  command: RunningCommand;
  now: number;
  client: DaemonClient;
  agentId: string;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<"ready" | "stopping" | "failed">("ready");
  const seconds = Math.max(0, Math.floor((now - command.startedAt) / 1_000));
  const handleStop = useCallback(async () => {
    setStatus("stopping");
    try {
      await client.stopRunningCommand(agentId, command.id);
      setStatus("ready");
    } catch {
      setStatus("failed");
    }
  }, [agentId, client, command.id]);
  return (
    <View>
      <View style={styles.row}>
        <TerminalIcon size={15} />
        <Text style={styles.command} numberOfLines={1} selectable>
          {command.command}
        </Text>
        <Text style={styles.elapsed}>{t("agentPanel.runningCommands.elapsed", { seconds })}</Text>
        {command.canStop ? (
          <Button
            size="xs"
            variant="ghost"
            accessibilityLabel={t("agentPanel.runningCommands.stopLabel", {
              command: command.command,
            })}
            disabled={status === "stopping"}
            onPress={handleStop}
            textStyle={styles.stop}
          >
            {t(
              status === "stopping"
                ? "agentPanel.runningCommands.stopping"
                : "agentPanel.runningCommands.stop",
            )}
          </Button>
        ) : null}
      </View>
      {status === "failed" ? (
        <Text accessibilityRole="alert" style={styles.stop}>
          {t("agentPanel.runningCommands.stopFailed")}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  strip: {
    marginTop: { xs: 0, md: -theme.spacing[2] },
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  list: { maxHeight: 128, flexGrow: 0 },
  expand: { alignSelf: "flex-start" },
  command: { flex: 1, color: theme.colors.foreground, fontFamily: theme.fontFamily.mono },
  elapsed: { color: theme.colors.foregroundMuted },
  stop: { color: theme.colors.destructive },
}));
