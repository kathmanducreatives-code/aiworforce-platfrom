// REFINED TITANIUM — component gallery (development only; never part of the app build).
// Every block renders the app's real shared primitives and material classes on the real ambient
// background, so this page shows exactly what the app draws. `?theme=light` checks the light theme.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { ArrowUp, Check, Inbox, Search, ShieldAlert, TriangleAlert } from 'lucide-react';
import '@/index.css';
import { AmbientBackdrop } from '@/components/layout/AmbientBackdrop';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

const theme = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark';
document.documentElement.setAttribute('data-theme', theme);

const ROWS = [
  { company: 'Kestrel Fabrication Manufacturing Group', status: 'Qualified', tone: 'ready', employees: 1240, credits: 6 },
  { company: 'Brightline Logistics', status: 'Needs verification', tone: 'attention', employees: 310, credits: 4 },
  { company: 'Cascade Metalworks', status: 'Rejected · outside ICP', tone: 'failed', employees: 85, credits: 2 },
];

function Section({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 56 }}>
      <h2 className="text-[18px] font-semibold tracking-tight text-foreground">{title}</h2>
      <p className="mt-1 max-w-3xl text-[13px] text-muted-foreground">{note}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Gallery() {
  const [text, setText] = useState('');
  return (
    <TooltipProvider>
      <AmbientBackdrop variant="dashboard" />
      <main className="mx-auto max-w-[1180px] px-8 pb-24 pt-12" data-testid="titanium-gallery">
        <p className="text-[12px] uppercase tracking-[0.14em] text-muted-foreground">Agentory design system</p>
        <h1 className="mt-2 text-[30px] font-semibold tracking-tight text-foreground">Refined Titanium — quiet intelligence</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-muted-foreground">The real shared components on the real background. Emerald is an accent; surfaces are neutral titanium.</p>

        <Section title="Palette" note="Foundation tokens (agentory-foundation.css). Semantic colours stay for success, warning, error and blocked states.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[['Jet black', '#050506'], ['Obsidian', '#0C0D0F'], ['Smoked titanium', '#161719'], ['Elevated titanium', '#202226'], ['Metallic silver', '#666B73'], ['Platinum', '#E4E7EB'], ['Primary text', '#F1F2F4'], ['Secondary text', '#A5AAB3'], ['Muted text', '#858B96'], ['Signature emerald', '#39C4A9']].map(([n, h]) => (
              <div key={h} className="rt-matte rounded-xl p-3">
                <div className="h-12 rounded-lg" style={{ background: h, boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / 0.08)' }} />
                <p className="mt-2 text-[13px] text-foreground">{n}</p>
                <p className="rt-num font-mono text-[12px] text-muted-foreground">{h}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Surface levels" note="Level 0 is the page. Matte for dense information, smoked glass for high-value cards and the composer, elevated for overlays.">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rt-matte rounded-2xl p-5" data-testid="level-1"><p className="text-[12px] text-muted-foreground">Level 1</p><p className="mt-1 text-[16px] font-semibold text-foreground">Matte titanium</p><p className="mt-2 text-[13px] text-muted-foreground">Sidebars, tables, settings, history, dense panels.</p></div>
            <div className="rt-glass rounded-2xl p-5" data-testid="level-2"><p className="text-[12px] text-muted-foreground">Level 2</p><p className="mt-1 text-[16px] font-semibold text-foreground">Smoked titanium glass</p><p className="mt-2 text-[13px] text-muted-foreground">Agent cards, composers, intelligence and Brain cards.</p></div>
            <div className="rt-elevated rounded-2xl p-5" data-testid="level-3"><p className="text-[12px] text-muted-foreground">Level 3</p><p className="mt-1 text-[16px] font-semibold text-foreground">Elevated titanium</p><p className="mt-2 text-[13px] text-muted-foreground">Dialogs, approvals, command centre, menus, drawers.</p></div>
          </div>
        </Section>

        <Section title="Composer" note="One material on every AI input. Rest: thin neutral edge. Focus: a brighter titanium edge and soft light — no white outline, no green glow. Send is platinum only when there is something to send.">
          <div className="max-w-3xl">
            <div className="ag-composer p-2" data-testid="gallery-composer">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="What would you like to accomplish today?" className="min-h-[56px] resize-none border-0 bg-transparent shadow-none focus-visible:ring-0" aria-label="Message" />
              <div className="flex items-center justify-between px-1 pt-1">
                <span className="ag-status ag-status--sm" data-tone="ready"><i />Company Brain connected</span>
                <button type="button" data-testid="composer-send" disabled={!text.trim()} aria-label="Send" className="inline-flex h-8 w-8 items-center justify-center rounded-full"><ArrowUp className="h-4 w-4" /></button>
              </div>
            </div>
          </div>
        </Section>

        <Section title="Buttons" note="Platinum primary, titanium secondary, ghost, destructive. Hover, pressed and disabled are distinct.">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Approve plan</Button><Button variant="secondary">Edit radar</Button><Button variant="ghost">Cancel</Button><Button variant="destructive">Disconnect</Button>
            <Button disabled>Approve plan</Button><Button variant="secondary" disabled>Edit radar</Button><Button size="sm">Small</Button>
          </div>
        </Section>

        <Section title="Inputs, selects, toggles" note="Controls sit in the surface; focus is an explicit emerald ring for keyboard users.">
          <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
            <label className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input placeholder="Search companies, events, sources…" className="pl-9" aria-label="Search" /></label>
            <Select defaultValue="all"><SelectTrigger aria-label="Category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem><SelectItem value="hiring">Hiring</SelectItem><SelectItem value="expansion">Expansion</SelectItem></SelectContent></Select>
            <Input placeholder="Disabled field" disabled aria-label="Disabled" />
            <label className="flex items-center gap-3 text-[14px] text-foreground"><Switch defaultChecked aria-label="Include unverified" /> Include unverified</label>
          </div>
        </Section>

        <Section title="Status and badges" note="A status is a dot and a word. Badges are quiet; colour carries meaning only.">
          <div className="flex flex-wrap items-center gap-5">
            {[['ready', 'Ready'], ['working', 'Working'], ['attention', 'Needs you'], ['blocked', 'Blocked'], ['failed', 'Failed'], ['offline', 'Offline']].map(([t, l]) => <span key={t} className="ag-status" data-tone={t}><i />{l}</span>)}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2"><Badge>Verified</Badge><Badge variant="secondary">Draft</Badge><Badge variant="outline">Fixture</Badge><Badge variant="destructive">Failed</Badge></div>
        </Section>

        <Section title="Tabs and table" note="Tables are matte: hairline rows, tabular numbers, names wrap between words only.">
          <Tabs defaultValue="feed">
            <TabsList><TabsTrigger value="feed">Signal feed</TabsTrigger><TabsTrigger value="monitoring">Monitoring</TabsTrigger><TabsTrigger value="history">Scan history</TabsTrigger></TabsList>
            <TabsContent value="feed">
              <div className="rt-matte mt-3 overflow-hidden rounded-xl">
                <Table>
                  <TableHeader><TableRow><TableHead>Company</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Employees</TableHead><TableHead className="text-right">Credits</TableHead></TableRow></TableHeader>
                  <TableBody>{ROWS.map((r) => (
                    <TableRow key={r.company}><TableCell className="font-medium text-foreground">{r.company}</TableCell><TableCell><span className="ag-status" data-tone={r.tone}><i />{r.status}</span></TableCell><TableCell className="rt-num text-right">{r.employees.toLocaleString()}</TableCell><TableCell className="rt-num text-right">{r.credits}</TableCell></TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            </TabsContent>
            <TabsContent value="monitoring"><p className="mt-3 text-[13px] text-muted-foreground">Monitoring content.</p></TabsContent>
            <TabsContent value="history"><p className="mt-3 text-[13px] text-muted-foreground">Scan history content.</p></TabsContent>
          </Tabs>
        </Section>

        <Section title="Cards" note="A shared Card is matte (level 1). Smoked glass is for selected high-value cards only.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card><CardHeader><CardTitle>Company Brain</CardTitle><CardDescription>Goals, ICP and exclusions every agent reads.</CardDescription></CardHeader><CardContent className="text-[14px] text-muted-foreground">3 goals · 2 exclusions · updated Dec 22</CardContent></Card>
            <div className="rt-glass rounded-2xl p-6"><p className="text-[12px] text-muted-foreground">Executive intelligence</p><p className="mt-1 text-[16px] font-semibold text-foreground">Two accounts moved into buying windows</p><p className="mt-2 text-[14px] text-muted-foreground">Kestrel opened a second plant; Brightline is hiring four account executives.</p></div>
          </div>
        </Section>

        <Section title="Overlays" note="Dialogs, popovers, menus and tooltips are elevated titanium (level 3) with controlled fade and focus management.">
          <div className="flex flex-wrap items-center gap-3">
            <Dialog><DialogTrigger asChild><Button variant="secondary">Open approval dialog</Button></DialogTrigger>
              <DialogContent><DialogHeader><DialogTitle>Approve monitoring plan?</DialogTitle><DialogDescription>Up to 8 credits per scan, 8 per week. Excludes Consumer retail. Nothing runs until you approve.</DialogDescription></DialogHeader><DialogFooter><Button variant="ghost">Cancel</Button><Button>Approve plan</Button></DialogFooter></DialogContent>
            </Dialog>
            <Popover><PopoverTrigger asChild><Button variant="secondary">Popover</Button></PopoverTrigger><PopoverContent className="text-[13px] text-muted-foreground">Provider cost is estimated before any paid run.</PopoverContent></Popover>
            <DropdownMenu><DropdownMenuTrigger asChild><Button variant="secondary">Menu</Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuLabel>Plan</DropdownMenuLabel><DropdownMenuItem>Run once</DropdownMenuItem><DropdownMenuItem>Pause</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem>Cancel plan</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
            <Tooltip><TooltipTrigger asChild><Button variant="ghost">Tooltip</Button></TooltipTrigger><TooltipContent>Needs owner or admin</TooltipContent></Tooltip>
          </div>
        </Section>

        <Section title="States" note="Loading, empty, warning, blocked and error — each says what happened and what to do.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rt-matte rounded-xl p-5"><p className="text-[12px] text-muted-foreground">Loading</p><div className="mt-3 grid gap-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-3/4" /></div></div>
            <div className="rt-matte flex flex-col items-center rounded-xl p-6 text-center"><Inbox className="h-5 w-5 text-muted-foreground" /><p className="mt-2 text-[15px] font-medium text-foreground">No signals recorded yet</p><p className="mt-1 text-[13px] text-muted-foreground">Run a radar scan, or approve a monitoring plan and run it once.</p></div>
            <div className="rt-matte flex gap-3 rounded-xl p-4" style={{ borderColor: 'rgb(217 169 91 / 0.3)' }}><TriangleAlert className="h-4 w-4 flex-none text-[var(--ag-attention)]" /><p className="text-[13px] text-foreground">Estimated cost exceeds this workspace's monthly allowance. <span className="text-muted-foreground">Approve a smaller limit or raise it in Billing.</span></p></div>
            <div className="rt-matte flex gap-3 rounded-xl p-4" style={{ borderColor: 'rgb(217 120 110 / 0.32)' }}><ShieldAlert className="h-4 w-4 flex-none text-[var(--ag-negative)]" /><p className="text-[13px] text-foreground">Blocked: only a workspace owner or admin can connect providers. <span className="text-muted-foreground">Nothing was changed.</span></p></div>
          </div>
          <p className="mt-4 inline-flex items-center gap-2 text-[13px] text-muted-foreground"><Check className="h-4 w-4 text-[var(--ag-positive)]" /> Success marks use emerald sparingly.</p>
        </Section>
      </main>
    </TooltipProvider>
  );
}

createRoot(document.getElementById('root')!).render(<Gallery />);
