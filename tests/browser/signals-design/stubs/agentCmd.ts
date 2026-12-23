// SIGNALS DESIGN HARNESS ONLY — never sends. Shows a toast so the click is visible.
import { toast } from 'sonner';
export async function sendAgentCommand(text: string) { toast.message('Design preview — not sent', { description: text }); return null; }
