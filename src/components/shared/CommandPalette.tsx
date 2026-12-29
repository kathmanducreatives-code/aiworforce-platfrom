import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command';
import {
  BarChart3, Bot, Brain, Building2, Inbox, LayoutDashboard, Loader2, Mail, MessageSquare, PenLine, Plug, Radio, Users, Workflow,
} from 'lucide-react';
import { useOptionalChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { supabase } from '@/integrations/supabase/client';
import { motion } from 'framer-motion';
import { PUBLIC_AGENTS, PUBLIC_AGENT_LIST, type PublicAgentProfile } from '@/config/agentRegistry';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { submitInstruction } from '@/lib/orchestration';
import { toast } from 'sonner';


interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// The same places, names and order as the sidebar.
const pages = [
  { label: 'Overview', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Awaiting You', path: '/awaiting-you', icon: Inbox },
  { label: 'Workflows', path: '/workflows', icon: Workflow },
  { label: 'Analytics', path: '/analytics', icon: BarChart3 },
  { label: 'Signals', path: '/signals', icon: Radio },
  { label: 'Lead Library', path: '/leads', icon: Users },
  { label: 'Content', path: '/content', icon: PenLine },
  { label: 'Sequences', path: '/email-sequences', icon: Mail },
  { label: 'Agents', path: '/agents', icon: Bot },
  { label: 'Company Brain', path: '/company-brain', icon: Brain },
  { label: 'Integrations', path: '/settings/integrations', icon: Plug },
];

// Pressing one sends it to the workforce, so each names what it starts.
const SUGGESTED_COMMANDS = [
  'What should I do next?',
  'Summarize the signals found this week',
  'Show me what the workforce did today',
];

const routeAgentForQuery = (q: string) => {
  const lc = q.toLowerCase();
  // The planner answers as the coordinator unless the request names a department.
  return PUBLIC_AGENT_LIST.find((a) => lc.includes(a.name.toLowerCase())) ?? PUBLIC_AGENTS.orion;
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
  const [reply, setReply] = useState<{ agent: PublicAgentProfile; text: string; q: string } | null>(null);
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
      case 'lead': return <Building2 className="h-4 w-4 text-muted-foreground" />;
    }
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <div onKeyDown={(e) => { if (e.key === 'Enter' && query.trim() && results.length === 0) { e.preventDefault(); runCommand(query); } }}>
        <CommandInput
          placeholder="Go to a page, find a lead, or tell your workforce what to do"
          value={query}
          onValueChange={(v) => { setQuery(v); if (reply) setReply(null); }}
        />
      </div>

      {reply && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-3 border-b border-border bg-white/[0.04]"
        >
          <div className="flex items-start gap-3">
            <AgentPortrait agentId={reply.agent.id} name={reply.agent.name} size={32} decorative interactive={false} />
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
            <p className="text-[12px] text-muted-foreground mb-2 px-1">
              Ask your workforce
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  onClick={() => { setQuery(cmd); runCommand(cmd); }}
                  className="text-[11px] px-2.5 py-1.5 rounded-md bg-muted hover:bg-white/[0.07] hover:text-[var(--ag-fg)] border border-border hover:border-white/20 text-foreground transition-all text-left"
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
                  <span className="text-[10px] uppercase text-[var(--ag-fg-3)] font-medium">{r.type}</span>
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
