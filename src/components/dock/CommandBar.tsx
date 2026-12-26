import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Search } from 'lucide-react';
import { shortcut } from '@/lib/nav/shortcut';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  onOpen: () => void;
}

/** The sidebar's search control: opens the command palette, as ⌘K does from anywhere. */
const CommandBar = forwardRef<HTMLButtonElement, Props>(({ onOpen, ...rest }, ref) => (
  <button {...rest} ref={ref} type="button" onClick={onOpen} className="sb__search" aria-label="Search and commands" aria-keyshortcuts="Meta+K Control+K">
    <Search className="sb__icon" size={17} strokeWidth={1.7} aria-hidden />
    <span className="sb__label">Search</span>
    <kbd className="sb__kbd" aria-hidden="true">{shortcut('K')}</kbd>
  </button>
));
CommandBar.displayName = 'CommandBar';
export default CommandBar;
