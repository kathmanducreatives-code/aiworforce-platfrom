import { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Breadcrumb {
    label: string;
    href?: string;
}

interface PageHeaderProps {
    title: string;
    subtitle?: string;
    breadcrumbs?: Breadcrumb[];
    primaryAction?: {
        label: string;
        onClick: () => void;
        icon?: ReactNode;
    };
    secondaryActions?: {
        label: string;
        onClick: () => void;
        icon?: ReactNode;
        variant?: 'outline' | 'ghost';
    }[];
    /** Tracked line above the title ("Growth · Signals"). Without it, breadcrumbs take that line. */
    eyebrow?: string;
    /** The page's agent or status, top right (e.g. <AgentStatusChip />). */
    aside?: ReactNode;
    children?: ReactNode;
}

// THE PAGE HEADER: the same proportions as the department header on Signals, the Lead Library and Content
// (layout/department/DepartmentHeader): a tracked eyebrow, a 24px semibold title, a 13.5px muted line, the
// page's agent or status and its actions on the right.
const PageHeader = ({ title, subtitle, breadcrumbs, primaryAction, secondaryActions, eyebrow, aside, children }: PageHeaderProps) => {
    const navigate = useNavigate();
    const crumbs = !eyebrow && breadcrumbs && breadcrumbs.length > 0 ? breadcrumbs : null;

    return (
        <div className="mb-6 sm:mb-8">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 basis-[280px]">
                    {eyebrow && (
                        <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[var(--ag-fg-3)]">{eyebrow}</p>
                    )}
                    {crumbs && (
                        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[var(--ag-fg-3)]">
                            {crumbs.map((crumb, i) => (
                                <span key={i} className="flex items-center gap-1">
                                    {i > 0 && <ChevronRight aria-hidden className="h-3 w-3 opacity-60" />}
                                    {crumb.href ? (
                                        <button type="button" onClick={() => navigate(crumb.href!)} className="uppercase tracking-[0.2em] transition-colors hover:text-[var(--ag-fg)]">
                                            {crumb.label}
                                        </button>
                                    ) : (
                                        <span aria-current="page">{crumb.label}</span>
                                    )}
                                </span>
                            ))}
                        </nav>
                    )}
                    <h1 className="mt-1 text-[24px] font-semibold leading-tight tracking-[-0.015em] text-foreground">{title}</h1>
                    {subtitle && <p className="mt-1 max-w-[62ch] text-[13.5px] leading-relaxed text-[var(--ag-fg-3)]">{subtitle}</p>}
                </div>

                {(aside || primaryAction || (secondaryActions && secondaryActions.length > 0)) && (
                    <div className="flex shrink-0 flex-col items-end gap-2">
                        {aside}
                        <div className="flex items-center gap-1.5">
                            {secondaryActions?.map((action, i) => (
                                <Button key={i} variant={action.variant || 'outline'} size="sm" onClick={action.onClick} className="h-8 gap-1.5 text-[12.5px]">
                                    {action.icon}
                                    {action.label}
                                </Button>
                            ))}
                            {primaryAction && (
                                <Button size="sm" onClick={primaryAction.onClick} className="h-8 gap-1.5 text-[12.5px]">
                                    {primaryAction.icon}
                                    {primaryAction.label}
                                </Button>
                            )}
                        </div>
                    </div>
                )}
            </header>

            {/* Optional children slot */}
            {children && <div className="mt-4">{children}</div>}
        </div>
    );
};

export default PageHeader;
