/** How a ⌘/Ctrl shortcut is written on this machine. */
const isMac = typeof navigator === 'undefined' || /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const shortcut = (key: string): string => (isMac ? `⌘${key}` : `Ctrl ${key}`);
