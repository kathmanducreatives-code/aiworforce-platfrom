// CHAT DESIGN HARNESS ONLY.
const user = { id: '00000000-0000-4000-8000-0000000000aa', email: 'preview@agentory.example' };
export function useAuth() { return { user, session: { user }, loading: false, signOut: async () => {} } as never; }
export default useAuth;
