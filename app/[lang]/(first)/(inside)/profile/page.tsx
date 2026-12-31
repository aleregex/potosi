import { ProfileScreen } from "@/app/first/profile-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("profile");

export default function Page() {
  return <ProfileScreen />;
}
