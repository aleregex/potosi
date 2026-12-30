import { LoginScreen } from "@/app/first/login-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("login");

export default function Page() {
  return <LoginScreen />;
}
