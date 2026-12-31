import { SettingsScreen } from "@/app/first/settings-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("settings");

export default function Page() {
  return <SettingsScreen />;
}
