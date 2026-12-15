import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@/components/settings";
import { useAppSettings } from "@/hooks/use-settings";

export function LintersSection() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  const setESLint = useCallback(
    (eslintEnabled: boolean) => void updateSettings({ eslintEnabled }),
    [updateSettings],
  );
  return (
    <SettingsSection title="JavaScript / TypeScript">
      <SettingsCard>
        <SettingsSwitch
          label="ESLint"
          hint={t("settings.linters.eslintHint")}
          value={settings.eslintEnabled}
          onValueChange={setESLint}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
