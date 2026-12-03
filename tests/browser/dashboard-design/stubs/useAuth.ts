// DASHBOARD DESIGN HARNESS ONLY.
const user = { id: '00000000-0000-4000-8000-0000000000aa', email: 'preview@agentory.example' };
const profile = { id: user.id, full_name: 'Prasidha Preview', avatar_url: null };
export function useAuth() { return { user, session: { user }, profile, loading: false, signOut: async () => {} } as never; }
export const AuthProvider = ({ children }: { children: unknown }) => children as never;
export default useAuth;
