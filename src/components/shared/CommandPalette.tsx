import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command';
import {
  LayoutDashboard, Activity, Calendar, Search, Brain, Target, TrendingUp,
  Mail, BarChart3, Plus, Zap, Users, Loader2, Sparkles, MessageSquare,
} from 'lucide-react';
import { useOptionalChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { supabase } from '@/integrations/supabase/client';
import { motion } from 'framer-motion';
import { DOCK_AGENTS, deptColor } from '@/data/dockAgents';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { submitInstruction } from '@/lib/orchestration';
import { toast } from 'sonner';


interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const pages = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, group: 'Navigate' },
  { label: 'Lead Scraper', path: '/lead-scraper', icon: Search, group: 'Navigate' },
  { label: 'Deep Search', path: '/deep-search', icon: Brain, group: 'Navigate' },
  { label: 'ICP Intelligence', path: '/icp-intelligence', icon: Target, group: 'Navigate' },
  { label: 'Growth Signals', path: '/growth-signals', icon: TrendingUp, group: 'Navigate' },
  { label: 'Talent Intel', path: '/talent-intel', icon: Users, group: 'Navigate' },
  { label: 'Email Sequences', path: '/email-sequences', icon: Mail, group: 'Navigate' },
  { label: 'Analytics', path: '/analytics', icon: BarChart3, group: 'Navigate' },
];

const quickActions = [
  { label: 'Start Lead Scrape', path: '/lead-scraper', icon: Zap, group: 'Quick Actions' },
];

const SUGGESTED_COMMANDS = [
  'Ask Scout to source 20 SaaS founders in London',
  "Tell Penn to write outreach for today's leads",
  'Show me what Aria did today',
  'Deploy a new agent in Growth',
  "Summarize today's intel signals",
];

const routeAgentForQuery = (q: string) => {
  const lc = q.toLowerCase();
  return DOCK_AGENTS.find((a) => lc.includes(a.name.toLowerCase())) ?? DOCK_AGENTS[0];
};

const generateMockReply = (q: string, agent: typeof DOCK_AGENTS[number]) => {
  const lc = q.toLowerCase();
  if (lc.includes('what') && lc.includes('today')) {
    return `Today I ${agent.recentActivity.slice(0, 2).map(a => a.text.toLowerCase()).join(' and ')}. Currently ${agent.currentTask.toLowerCase()}.`;
  }
  if (lc.includes('source') || lc.includes('find')) {
    return `On it. Spinning up a sourcing run now — I'll surface qualified leads in your CRM within ~3 minutes.`;
  }
  if (lc.includes('write') || lc.includes('draft')) {
    return `Drafting now. I'll prep variants and drop them in Awaiting You for your approval.`;
  }
  if (lc.includes('summarize') || lc.includes('summary')) {
    return `Quick read: 2 competitor signals, 1 hiring trend, 0 urgent alerts. Full brief is in Intelligence.`;
  }
  if (lc.includes('deploy')) {
    return `Got it — opening the deploy panel. Pick a department and I'll provision the operative.`;
  }
  return `On it. I'll handle "${q}" and ping you when it's ready for review.`;
};

interface SearchResult {
  id: string;
  label: string;
  subtitle: string;
  path: string;
  type: 'lead';
}

const CommandPalette = ({ open, onOpenChange }: CommandPaletteProps) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [reply, setReply] = useState<{ agent: typeof DOCK_AGENTS[number]; text: string; q: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { workspaceId } = useWorkspace();
  const chat = useOptionalChatWorkspace();

  // Global keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  // Listen for prefill events from the dock
  useEffect(() => {
    const handlePrefill = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.text) setQuery(detail.text);
    };
    window.addEventListener('command-bar:prefill', handlePrefill);
    return () => window.removeEventListener('command-bar:prefill', handlePrefill);
  }, []);

  useEffect(() => {
    if (!open) setReply(null);
  }, [open]);

  const runCommand = async (text: string) => {
    if (!text.trim() || submitting) return;
    const agent = routeAgentForQuery(text);

    if (!workspaceId) {
      toast.error('Workspace not ready', { description: 'Try again in a moment.' });
      return;
    }

    setSubmitting(true);
    setReply({ agent, text: 'Planning…', q: text });
    try {
      const result = await submitInstruction(workspaceId, text);
      setReply({ agent, text: result.plan_summary, q: text });
      toast.success('Plan created', {
        description: `${result.plan_summary} · ${result.steps_count} step${result.steps_count === 1 ? '' : 's'}`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to dispatch';
      setReply({ agent, text: `Failed: ${msg}`, q: text });
      toast.error('Could not dispatch', { description: msg });
    } finally {
      setSubmitting(false);
    }
  };

  // Search Supabase when query changes
  useEffect(() => {
    if (!open) { setQuery(''); setResults([]); return; }
    if (query.length < 2) { setResults([]); return; }

    const timer = setTimeout(async () => {
      setSearching(true);
      const searchResults: SearchResult[] = [];

      try {
        // Search leads
        const { data: leads } = await supabase
          .from('outreach_leads')
          .select('id, contact_name, company')
          .or(`contact_name.ilike.%${query}%,company.ilike.%${query}%`)
          .limit(5);

        if (leads) {
          leads.forEach(l => {
            searchResults.push({
              id: l.id,
              label: l.contact_name,
              subtitle: l.company,
              path: '/leads',
              type: 'lead',
            });
          });
        }
      } catch (err) {
        console.error('Search error:', err);
      }

      setResults(searchResults);
      setSearching(false);
    }, 300);

    return () => clearTimeout(timer);
  }, [query, open]);

  const handleSelect = useCallback((path: string) => {
    onOpenChange(false);
    navigate(path);
  }, [navigate, onOpenChange]);

  const typeIcon = (type: SearchResult['type']) => {
    switch (type) {
      case 'lead': return <Zap className="h-4 w-4 text-amber-500" />;
    }
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <div onKeyDown={(e) => { if (e.key === 'Enter' && query.trim() && results.length === 0) { e.preventDefault(); runCommand(query); } }}>
        <CommandInput
          placeholder="Command your workforce... try 'Ask Scout to source 20 SaaS founders'"
          value={query}
          onValueChange={(v) => { setQuery(v); if (reply) setReply(null); }}
        />
      </div>

      {reply && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-3 border-b border-border bg-emerald-500/5"
        >
          <div className="flex items-start gap-3">
            <div className={cn(
              'w-8 h-8 rounded-full ring-2 flex items-center justify-center text-[11px] font-bold text-white shrink-0 bg-gradient-to-br',
              deptColor[reply.agent.department].ring, deptColor[reply.agent.department].bg,
            )}>
              {reply.agent.name[0]}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold text-muted-foreground">
                <span className="text-foreground">{reply.agent.name}</span> · replying
              </p>
              <p className="text-sm text-foreground mt-1 leading-relaxed">{reply.text}</p>
            </div>
          </div>
        </motion.div>
      )}

      <CommandList>
        {!reply && results.length === 0 && (
          <div className="px-3 py-2.5 border-b border-border">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-1 flex items-center gap-1.5">
              <Sparkles className="h-3 w-3" /> Try a command
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  onClick={() => { setQuery(cmd); runCommand(cmd); }}
                  className="text-[11px] px-2.5 py-1.5 rounded-md bg-muted hover:bg-emerald-500/15 hover:text-emerald-400 border border-border hover:border-emerald-500/30 text-foreground transition-all text-left"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        )}

        <CommandEmpty>
          {searching ? (
            <div className="flex items-center justify-center gap-2 py-4 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching...
            </div>
          ) : (
            <span className="text-xs">Press Enter to send as a command</span>
          )}
        </CommandEmpty>

        {/* Live search results */}
        {results.length > 0 && (
          <>
            <CommandGroup heading="Search Results">
              {results.map((r) => (
                <CommandItem key={`${r.type}-${r.id}`} onSelect={() => handleSelect(r.path)} className="gap-3 cursor-pointer">
                  {typeIcon(r.type)}
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium">{r.label}</span>
                    <span className="text-xs text-muted-foreground ml-2">{r.subtitle}</span>
                  </div>
                  <span className="text-[10px] uppercase text-muted-foreground/60 font-medium">{r.type}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* Quick Actions */}
        <CommandGroup heading="Quick Actions">
          {chat && (
            <CommandItem key="open-chat" onSelect={() => { onOpenChange(false); chat.open(); }} className="gap-3 cursor-pointer">
              <MessageSquare className="h-4 w-4 text-primary" />
              <span>Open Workforce Chat</span>
              <kbd className="ml-auto text-[11px] text-muted-foreground">⌘J</kbd>
            </CommandItem>
          )}
          {quickActions.map((action) => (
            <CommandItem key={action.path + action.label} onSelect={() => handleSelect(action.path)} className="gap-3 cursor-pointer">
              <action.icon className="h-4 w-4 text-primary" />
              <span>{action.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />

        {/* Navigate */}
        <CommandGroup heading="Navigate">
          {pages.map((page) => (
            <CommandItem key={page.path} onSelect={() => handleSelect(page.path)} className="gap-3 cursor-pointer">
              <page.icon className="h-4 w-4 text-muted-foreground" />
              <span>{page.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
};

export default CommandPalette;
