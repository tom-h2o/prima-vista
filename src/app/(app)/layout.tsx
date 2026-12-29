import { AccessNotice } from "@/components/AccessNotice";
import { AppProvider } from "@/components/AppProvider";
import { Moved } from "@/components/Moved";
import { Splash } from "@/components/Splash";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Moved>
      <AppProvider>
        <Splash />
        {children}
        <AccessNotice />
      </AppProvider>
    </Moved>
  );
}
