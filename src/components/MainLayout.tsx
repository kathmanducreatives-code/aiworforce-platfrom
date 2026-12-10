import { ReactNode, useState } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import MobileHeader from "./MobileHeader";
import CommandPalette from "./shared/CommandPalette";
import CommandBar from "./dock/CommandBar";
import ChatLauncher from "./dock/ChatLauncher";
import ChatWorkspace from "./chat/workspace/ChatWorkspace";
import AgentBuilderModal from "./agents/AgentBuilderModal";
import RouteErrorBoundary from "./RouteErrorBoundary";
import PageTransition from "./layout/PageTransition";
import { AmbientBackdrop, backdropFor } from "./layout/AmbientBackdrop";
import WorkspaceGate from "./WorkspaceGate";
import OnboardingGate from "./OnboardingGate";
import ChatErrorBoundary from "./chat/workspace/ChatErrorBoundary";
import ProductTour from "./tour/ProductTour";
import { ChatWorkspaceProvider } from "@/contexts/ChatWorkspaceContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { collapsedFor, readPrefs, withToggle, writePrefs } from "@/lib/sidebarPolicy";

// The person's sidebar choice, remembered on this device; guarded, because storage can be blocked.
const prefsStore = (() => {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
})();
const viewportWidth = () => (typeof window !== "undefined" ? window.innerWidth : 1440);

interface MainLayoutProps {
  children: ReactNode;
}

const MainLayout = ({ children }: MainLayoutProps) => {
  const isMobile = useIsMobile();
  const location = useLocation();
  // ONE RULE (see `sidebarPolicy`): the same width on every page — never
  // re-derived from the route. Seeded before the first paint, so it never jumps.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => collapsedFor(readPrefs(prefsStore), viewportWidth()),
  );
  const [commandOpen, setCommandOpen] = useState(false);

  const toggleSidebar = () => {
    const next = !isSidebarCollapsed;
    writePrefs(prefsStore, withToggle(readPrefs(prefsStore), next));
    setIsSidebarCollapsed(next);
  };

  return (
    <ChatWorkspaceProvider>
      <div className="min-h-screen w-full bg-transparent relative">
        {/* The one room light of the app; the route picks where the light falls. */}
        <AmbientBackdrop variant={backdropFor(location.pathname)} />
        {/* Command Palette (global) */}
        <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />

        {/* Desktop Sidebar */}
        {!isMobile && (
          <Sidebar
            collapsed={isSidebarCollapsed}
            onToggle={toggleSidebar}
            onOpenCommandPalette={() => setCommandOpen(true)}
          />
        )}

        {/* Mobile Header */}
        {isMobile && (
          <MobileHeader onOpenCommandPalette={() => setCommandOpen(true)} />
        )}

        <main
          className={`min-h-screen overflow-auto transition-[margin] [transition-duration:240ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] relative z-10 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${
            isMobile ? 'ml-0 pt-[72px]' : isSidebarCollapsed ? 'ml-[68px]' : 'ml-[240px]'
          }`}
        >
          {/* Top Command Bar */}
          {!isMobile && location.pathname !== '/dashboard' && (
            <div className="ag-shell-bar sticky top-0 z-30 px-6 py-2.5 flex items-center justify-end gap-2">
              <CommandBar onOpen={() => setCommandOpen(true)} />
              <ChatLauncher />
            </div>
          )}

          <div className={isMobile ? 'px-4 py-6 pb-12' : 'pb-12'}>
            <PageTransition routeKey={location.pathname}>
              <RouteErrorBoundary>
                <WorkspaceGate>
                  <OnboardingGate>
                    {children}
                  </OnboardingGate>
                </WorkspaceGate>
              </RouteErrorBoundary>
            </PageTransition>
          </div>
        </main>

        {/* Full Chat Workspace drawer / fullscreen */}
        <ChatErrorBoundary>
          <ChatWorkspace />
        </ChatErrorBoundary>

        {/* Agent Builder full-screen takeover (mounted globally) */}
        <AgentBuilderModal />

        {/* Premium Pilot-led product walkthrough — mounted once, opens on cue */}
        <ProductTour />
      </div>
    </ChatWorkspaceProvider>
  );
};

export default MainLayout;
