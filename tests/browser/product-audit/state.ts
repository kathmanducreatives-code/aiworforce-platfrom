/** `?state=empty|loading|error|out` picks the data condition; kept for in-app navigation in this tab. */
const q = new URLSearchParams(location.search).get('state');
export const STATE = q ?? 'full';
