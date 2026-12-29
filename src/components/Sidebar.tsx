import type { ComponentType, ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, useReducedMotion, type Transition } from 'framer-motion';
import CommandBar from './dock/CommandBar';
import CreditPill from './credits/CreditPill';
import ProfileMenu from './account/ProfileMenu';
import { TOUR_TAG_BY_NAV_KEY } from './tour/tourSteps';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useApprovals } from '@/hooks/useApprovals';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { shortcut } from '@/lib/nav/shortcut';
import { approvalBadge } from '@/lib/nav/approvalBadge';
import {
  IconDashboard, IconAwaiting, IconWorkflows, IconAnalytics,
  IconSignals, IconLeads, IconContent, IconSequences,
  IconAgents, IconCompanyBrain, IconIntegrations,
  IconHelp, IconCollapse, IconExpand, IconChat, type NavIconProps,
} from './nav/NavIcons';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import './nav/sidebar.css';

interface NavItem {
  key: string;
  path: string;
  icon: ComponentType<NavIconProps>;
  label: string;
  badge?: string;
  badgeColor?: 'amber' | 'emerald';
  matchExact?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

// THE canonical navigation. productTourGuide.test.ts parses these literals
// (`{ key, path, …, label }`) straight from this file, so keep each item on
// that shape and keep the icon an identifier, never an inline component.
// Workforce Chat is not a route (it opens the chat workspace), so it is rendered
// beside these items by `ChatNavItem` rather than declared here.
const navGroups: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { key: 'dashboard', path: '/dashboard', icon: IconDashboard, label: 'Overview', matchExact: true },
      { key: 'awaiting', path: '/awaiting-you', icon: IconAwaiting, label: 'Awaiting You', badgeColor: 'amber' },
      { key: 'workflows', path: '/workflows', icon: IconWorkflows, label: 'Workflows' },
      { key: 'analytics', path: '/analytics', icon: IconAnalytics, label: 'Analytics' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { key: 'signals', path: '/signals', icon: IconSignals, label: 'Signals' },
      { key: 'leads', path: '/leads', icon: IconLeads, label: 'Lead Library' },
      { key: 'content', path: '/content', icon: IconContent, label: 'Content' },
      { key: 'email-sequences', path: '/email-sequences', icon: IconSequences, label: 'Sequences' },
    ],
  },
  {
    label: 'AI workforce',
    items: [
      { key: 'agents', path: '/agents', icon: IconAgents, label: 'Agents' },
      { key: 'company-brain', path: '/company-brain', icon: IconCompanyBrain, label: 'Company Brain' },
    ],
  },
  {
    label: 'System',
    items: [
      { key: 'integrations', path: '/settings/integrations', icon: IconIntegrations, label: 'Integrations' },
    ],
  },
];

// Anchor tags come from the canonical tour config so the sidebar cannot emit a
// `data-tour` the guide does not look for (or vice versa). Previously this was a
// second hand-maintained map that could silently drift.
const TOUR_TAG_BY_KEY: Record<string, string | undefined> = TOUR_TAG_BY_NAV_KEY;

/**
 * How the shared active indicator travels between rows: a flat tween, never a
 * spring, so it cannot overshoot. The row's icon colour (CSS, 120ms) resolves
 * just ahead of the surface arriving under it.
 */
const INDICATOR_TRAVEL: Transition = { type: 'tween', duration: 0.18, ease: [0.32, 0.72, 0, 1] };
const INDICATOR_INSTANT: Transition = { duration: 0 };

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  onOpenCommandPalette?: () => void;
}

function resolveActiveKey(pathname: string): string | null {
  for (const group of navGroups) {
    for (const item of group.items) {
      const match = item.matchExact ? pathname === item.path : pathname === item.path || pathname.startsWith(item.path + '/');
      if (match) return item.key;
    }
  }
  return null;
}

const Sidebar = ({ collapsed, onToggle, onOpenCommandPalette }: SidebarProps) => {
  const { pathname } = useLocation();
  const activeKey = resolveActiveKey(pathname);
  const travel = useReducedMotion() ? INDICATOR_INSTANT : INDICATOR_TRAVEL;
  // Awaiting You shows the live pending-approvals count (the same rows the
  // page lists); nothing at zero.
  const { workspaceId } = useWorkspace();
  const { count: pendingApprovals, loading: approvalsLoading } = useApprovals(workspaceId);
  const awaitingBadge = approvalBadge(pendingApprovals, approvalsLoading);

  return (
    <aside className="sb ag-smoked" data-collapsed={collapsed ? 'true' : 'false'}>
      <header className="sb__header">
        <div className="sb__brand">
          <Link to="/dashboard" className="sb__brand-home" aria-label="Agentory overview">
            <img src="/agentory-icon.png" width={22} height={22} alt="" />
            <span className="sb__wordmark">Agentory</span>
          </Link>
          <RailTip collapsed={collapsed} label="Expand sidebar">
            <button type="button" className="sb__toggle" onClick={onToggle}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}>
              {collapsed ? <IconExpand size={18} /> : <IconCollapse size={18} />}
            </button>
          </RailTip>
        </div>
        <div className="sb__account">
          <ProfileMenu collapsed={collapsed} />
        </div>
        {onOpenCommandPalette && (
          <div className="sb__command">
            <RailTip collapsed={collapsed} label={`Search and commands · ${shortcut('K')}`}>
              <CommandBar onOpen={onOpenCommandPalette} />
            </RailTip>
          </div>
        )}
      </header>

      {/* layoutScroll: the indicator measures correctly even if the nav scrolls. */}
      <motion.nav aria-label="Primary" className="sb__nav" layoutScroll>
        {navGroups.map((group) => (
          <div key={group.label} role="group" aria-label={group.label} className="sb__group">
            <p className="sb__section" aria-hidden="true">{group.label}</p>
            {group.items.map((item) => (
              <SidebarFragment key={item.key}>
                <SidebarNavItem
                  item={item.key === 'awaiting' ? { ...item, badge: awaitingBadge } : item}
                  active={item.key === activeKey}
                  collapsed={collapsed}
                  travel={travel}
                />
                {item.key === 'dashboard' && <ChatNavItem collapsed={collapsed} />}
              </SidebarFragment>
            ))}
          </div>
        ))}
      </motion.nav>

      <div className="sb__footer">
        <CreditPill collapsed={collapsed} />
        <RailTip collapsed={collapsed} label="Help & Support">
          <button
            type="button"
            className="sb__row sb__button"
            aria-label="Help and support"
          >
            <IconHelp className="sb__icon" size={18} />
            <span className="sb__label">Help &amp; Support</span>
          </button>
        </RailTip>
      </div>
    </aside>
  );
};

function SidebarFragment({ children }: { children: ReactNode }) { return <>{children}</>; }

/**
 * Collapsed, a row's label lives in a real tooltip (keyboard focus shows it too, unlike `title`).
 * Expanded, the row is returned untouched.
 */
export function RailTip({ collapsed, label, children }: { collapsed: boolean; label: string; children: ReactNode }) {
  if (!collapsed) return <>{children}</>;
  return (
    <Tooltip delayDuration={120}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} className="sb-tip">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Opens the existing chat workspace (the same drawer every composer opens). */
function ChatNavItem({ collapsed }: { collapsed: boolean }) {
  const { open, mode } = useChatWorkspace();
  return (
    <RailTip collapsed={collapsed} label={`Workforce Chat · ${shortcut('J')}`}>
      <button
        type="button"
        className="sb__row sb__button"
        onClick={() => open()}
        data-active={mode !== 'closed' ? 'true' : undefined}
        aria-expanded={mode !== 'closed'}
        aria-label={collapsed ? 'Workforce Chat' : undefined}
        aria-keyshortcuts="Meta+J Control+J"
        data-tour="command-dock"
      >
        <IconChat className="sb__icon" size={18} />
        <span className="sb__label">Workforce Chat</span>
        <kbd className="sb__kbd" aria-hidden="true">{shortcut('J')}</kbd>
      </button>
    </RailTip>
  );
}

function SidebarNavItem({ item, active, collapsed, travel }: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  travel: Transition;
}) {
  const Icon = item.icon;
  // Collapsed, the visible label is gone, so the accessible name carries it —
  // and the pending count, which is otherwise only a dot.
  const collapsedName = item.badge ? `${item.label}, ${item.badge} pending` : item.label;

  return (
    <RailTip collapsed={collapsed} label={item.badge ? `${item.label} · ${item.badge}` : item.label}>
    <Link
      to={item.path}
      className="sb__row"
      data-active={active ? 'true' : undefined}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? collapsedName : undefined}
      data-tour={TOUR_TAG_BY_KEY[item.key]}
    >
      {/* ONE indicator for the whole rail: the same layoutId mounts under
          whichever row is active, so framer-motion carries it there. */}
      {active && (
        <>
          <motion.span
            layoutId="sidebar-active-surface"
            className="sb__surface"
            style={{ borderRadius: 9 }}
            transition={travel}
            aria-hidden
          />
          <motion.span
            layoutId="sidebar-active-rail"
            className="sb__rail"
            transition={travel}
            aria-hidden
          />
        </>
      )}
      <Icon className="sb__icon" size={18} />
      <span className="sb__label">{item.label}</span>
      {item.badge && (
        <>
          <span
            className={item.badgeColor === 'emerald' ? 'sb__badge sb__badge--emerald' : 'sb__badge'}
            aria-hidden={collapsed || undefined}
          >
            {item.badge}
            <span className="sr-only"> pending</span>
          </span>
          <span className="sb__dot" aria-hidden />
        </>
      )}
    </Link>
    </RailTip>
  );
}

export default Sidebar;
