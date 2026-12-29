import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import NotificationCenter from "./shared/NotificationCenter";
import ChatLauncher from "./dock/ChatLauncher";
import { LogOut, Menu, X, Search } from "lucide-react";
import {
  IconDashboard, IconSignals, IconAwaiting, IconLeads, IconContent,
  IconAgents, IconCompanyBrain, IconIntegrations, IconSequences, IconWorkflows,
} from "./nav/NavIcons";
import AgentPortrait from "@/components/agents/AgentPortrait";
import { cn } from "@/lib/utils";
import { useOptionalChatWorkspace } from "@/contexts/ChatWorkspaceContext";

interface MobileHeaderProps {
  onOpenCommandPalette?: () => void;
}

const quickTabs = [
  { to: "/dashboard", icon: IconDashboard, label: "Overview" },
  { to: "/signals", icon: IconSignals, label: "Signals" },
  { to: "/leads", icon: IconLeads, label: "Leads" },
  { to: "/content", icon: IconContent, label: "Content" },
  { to: "/agents", icon: IconAgents, label: "Agents" },
];

// The same three groups, in the same order, as the desktop sidebar.
const drawerGroups = [
  { label: null, items: [
    { to: "/dashboard", icon: IconDashboard, label: "Overview" },
    { to: "/awaiting-you", icon: IconAwaiting, label: "Awaiting You" },
  ] },
  { label: "Work", items: [
    { to: "/signals", icon: IconSignals, label: "Signals", agent: "lisa" },
    { to: "/leads", icon: IconLeads, label: "Lead Library", agent: "atlas" },
    { to: "/content", icon: IconContent, label: "Content", agent: "lyra" },
    { to: "/email-sequences", icon: IconSequences, label: "Sequences", agent: "lyra" },
    { to: "/workflows", icon: IconWorkflows, label: "Workflows" },
  ] },
  { label: "Company", items: [
    { to: "/company-brain", icon: IconCompanyBrain, label: "Company Brain" },
    { to: "/agents", icon: IconAgents, label: "Agents" },
    { to: "/settings/integrations", icon: IconIntegrations, label: "Integrations" },
  ] },
];

const MobileHeader = ({ onOpenCommandPalette }: MobileHeaderProps) => {
  const { signOut, profile } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  // Workforce Chat is fullscreen with its own header; this bar (z-50) used to sit on top of it and cover
  // the chat's history and close buttons on phones. While the chat is open, the chat owns the screen.
  const chat = useOptionalChatWorkspace();
  if (chat && chat.mode !== "closed") return null;

  return (
    <>
      <header className="ag-shell-bar fixed top-0 left-0 right-0 z-50">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <button onClick={() => setMenuOpen(true)} aria-label="Open navigation menu" className="p-1.5 rounded-lg hover:bg-white/[0.04] transition-colors border border-transparent hover:border-white/[0.04]">
              <Menu className="h-5 w-5 text-neutral-300" />
            </button>
            <span className="text-sm font-bold text-foreground">Agentory</span>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={onOpenCommandPalette} aria-label="Search and commands" className="p-2 rounded-lg hover:bg-white/[0.04] transition-colors text-neutral-400 hover:text-foreground">
              <Search className="h-4 w-4" />
            </button>
            <ChatLauncher />
            <NotificationCenter collapsed />
          </div>
        </div>

        <div className="overflow-x-auto scrollbar-hide border-t border-white/[0.03]">
          <nav className="flex items-center gap-1 px-2 py-1.5">
            {quickTabs.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border transition-all duration-200",
                    isActive
                      ? 'bg-[var(--rt-select-flat)] border-[var(--rt-select-line)] text-foreground'
                      : 'text-neutral-400 border-transparent hover:text-foreground hover:bg-white/[0.02]'
                  )
                }
              >
                <item.icon size={14} />
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      {menuOpen && (
        <div className="ag-shell-panel--solid fixed inset-0 z-[60] animate-in slide-in-from-left duration-200">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.04]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-sm font-bold text-foreground">
                {profile?.full_name?.[0] || 'A'}
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground leading-none">{profile?.full_name || 'Agentory'}</p>
                <p className="text-[11px] text-[var(--ag-fg-3)] mt-1">Workspace</p>
              </div>
            </div>
            <button onClick={() => setMenuOpen(false)} aria-label="Close navigation menu" className="p-1.5 rounded-lg hover:bg-white/[0.04] border border-transparent hover:border-white/[0.04]">
              <X className="h-5 w-5 text-neutral-400" />
            </button>
          </div>
          <nav className="px-3 py-4 space-y-1 overflow-y-auto max-h-[calc(100vh-140px)]">
            {drawerGroups.map((group) => (
              <div key={group.label ?? "main"} role="group" aria-label={group.label ?? "Main"} className="space-y-1">
                {group.label && <p aria-hidden className="px-3 pt-4 pb-1 text-xs font-medium text-[var(--ag-fg-3)]">{group.label}</p>}
                {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium border transition-all duration-200",
                    isActive
                      ? 'bg-[var(--rt-select-flat)] text-foreground border-[var(--rt-select-line)]'
                      : 'text-neutral-400 border-transparent hover:text-foreground hover:bg-white/[0.02]'
                  )
                }
              >
                <item.icon size={16} className="shrink-0 text-neutral-400" />
                {item.label}
                {"agent" in item && <AgentPortrait agentId={item.agent} size={22} ring={false} decorative interactive={false} className="ml-auto" />}
              </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="absolute bottom-0 left-0 right-0 px-3 py-4 border-t border-white/[0.04]">
            <button onClick={async () => { await signOut(); navigate('/'); }} className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-neutral-400 hover:text-rose-400 hover:bg-rose-500/5 w-full transition-colors border border-transparent hover:border-rose-500/10">
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default MobileHeader;
