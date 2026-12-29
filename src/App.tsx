import { LeadDiscoveryPreview } from '@/components/dev/LeadDiscoveryPreview';
import { strategyDiscoveryMockMode } from '@/lib/strategyDiscoveryMock';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./hooks/useAuth";
import { ClientProvider } from "./contexts/ClientContext";
import { ClientThemeProvider } from "./components/ClientThemeProvider";
import { ThemeProvider } from "./contexts/ThemeContext";
import { WorkspaceProvider } from "./contexts/WorkspaceContext";
import VerificationPanel from "./components/dev/VerificationPanel";
import PreviewDiagnostics from "./components/dev/PreviewDiagnostics";
import EnvironmentBadge from "./components/dev/EnvironmentBadge";
import AppErrorBoundary from "./components/AppErrorBoundary";
import RouteErrorBoundary from "./components/RouteErrorBoundary";

import ProtectedRoute from "./components/ProtectedRoute";
import { BrainCapabilityNotice } from '@/components/company-brain/BrainCapabilityNotice';
import MainLayout from "./components/MainLayout";
import AuthenticatedBackground from "./components/AuthenticatedBackground";

// ── ROUTE-LEVEL CODE SPLITTING ───────────────────────────────────────────────
//
// These 45 pages were eagerly imported, so every visitor downloaded all
// of them to render one — a single 3.1 MB chunk, which Vite had been warning
// about. Someone landing on the marketing page was paying for the Workbench,
// the screening pilot and the dialer before anything appeared.
//
// Providers, layouts and guards above stay EAGER on purpose: they mount on
// every route, so deferring them buys no bytes and costs a suspense flash on
// each navigation.
const Landing = lazy(() => import("./pages/Landing"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Signals = lazy(() => import("./pages/Signals"));
const AwaitingYou = lazy(() => import("./pages/AwaitingYou"));
// DEV ONLY: the fictional multi-agent collaboration journey (npm run dev:collab). Never routed in production.
const CollaborationPreview = import.meta.env.DEV ? lazy(() => import("./pages/dev/CollaborationPreview")) : null;
// Workforce V2 live dashboard — routed only when VITE_WORKFORCE_DASHBOARD_ENABLED=true.
const WORKFORCE_DASHBOARD_ENABLED = import.meta.env.VITE_WORKFORCE_DASHBOARD_ENABLED === "true";
const WorkforceDashboard = WORKFORCE_DASHBOARD_ENABLED ? lazy(() => import("./pages/WorkforceDashboard")) : null;
const Features = lazy(() => import("./pages/Features"));
const Pricing = lazy(() => import("./pages/Pricing"));
const NotFound = lazy(() => import("./pages/NotFound"));
const FolderView = lazy(() => import("./pages/FolderView"));
const EmailSequenceSetup = lazy(() => import("./pages/EmailSequenceSetup"));
const EmailSequences = lazy(() => import("./pages/EmailSequences"));
const GetDemo = lazy(() => import("./pages/GetDemo"));
const Auth = lazy(() => import("./pages/Auth"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const ClientMetrics = lazy(() => import("./pages/ClientMetrics"));
const ClientDetail = lazy(() => import("./pages/ClientDetail"));
const GoogleOAuthCallback = lazy(() => import("./pages/GoogleOAuthCallback"));
const OnboardingCompanyBrain = lazy(() => import("./pages/OnboardingCompanyBrain"));
const CompanyBrainDashboard = lazy(() => import("./pages/CompanyBrainDashboard"));
const Leads = lazy(() => import("./pages/Leads"));
const Content = lazy(() => import("./pages/Content"));
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const Agents = lazy(() => import("./pages/Agents"));
const SettingsIntegrations = lazy(() => import("./pages/SettingsIntegrations"));
const SettingsBilling = lazy(() => import("./pages/SettingsBilling"));
const OutreachEngine = lazy(() => import("./pages/OutreachEngine"));
const TaskPlanPage = lazy(() => import("./pages/TaskPlanPage"));
const Workflows = lazy(() => import("./pages/Workflows"));
const Analytics = lazy(() => import("./pages/Analytics"));

// import VerifyQueue from "./pages/verify/VerifyQueue";
// import VerifyResults from "./pages/verify/VerifyResults";
// import InterviewDashboard from "./pages/interviews/InterviewDashboard";
// import InterviewMarketplace from "./pages/interviews/InterviewMarketplace";
// import ScheduledInterviews from "./pages/interviews/ScheduledInterviews";
// import CompletedInterviews from "./pages/interviews/CompletedInterviews";
// import InterviewReports from "./pages/interviews/InterviewReports";
// import PortalAssignments from "./pages/portal/PortalAssignments";
// import PortalSubmit from "./pages/portal/PortalSubmit";
// import PortalEarnings from "./pages/portal/PortalEarnings";
// import PortalProfile from "./pages/portal/PortalProfile";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <TooltipProvider>
        <AppErrorBoundary>
          <AuthProvider>
            <WorkspaceProvider>
              <ClientProvider>
                <ClientThemeProvider>
                  <Toaster />
                  <Sonner />
                  {/* Names the Supabase project this build talks to. Renders
                      nothing in production. */}
                  <EnvironmentBadge />
                  {import.meta.env.DEV && import.meta.env.VITE_ENABLE_VERIFICATION_PANEL === 'true' && (
                    <AppErrorBoundary>
                      <VerificationPanel />
                    </AppErrorBoundary>
                  )}
                <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                  <div className="relative min-h-screen w-full">
                    <AuthenticatedBackground />
                    {import.meta.env.DEV && <PreviewDiagnostics />}
                    {import.meta.env.DEV && strategyDiscoveryMockMode() !== 'off' && <LeadDiscoveryPreview />}
                  <RouteErrorBoundary>
                  <Suspense fallback={<div className="min-h-screen bg-background" />}>
                  <Routes>

                    {import.meta.env.DEV && CollaborationPreview && (
                      <Route path="/dev/collaboration" element={<CollaborationPreview />} />
                    )}

                    {/* Public Routes */}
                    <Route path="/" element={<Landing />} />
                    <Route path="/auth" element={<Auth />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/features" element={<Features />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/get-demo" element={<GetDemo />} />
                    <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />

                    {/* Protected Routes with MainLayout */}
                    {WorkforceDashboard && (
                      <Route path="/workforce" element={
                        <ProtectedRoute>
                          <MainLayout>
                            <WorkforceDashboard />
                          </MainLayout>
                        </ProtectedRoute>
                      } />
                    )}
                    {/* With the flag off, an old /workforce link lands on the dashboard, not a dark 404. */}
                    {!WorkforceDashboard && <Route path="/workforce" element={<Navigate to="/dashboard" replace />} />}
                    <Route path="/dashboard" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <Dashboard />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/onboarding/company-brain" element={
                      <ProtectedRoute requireOnboarding={false}>
                        <OnboardingCompanyBrain />
                      </ProtectedRoute>
                    } />

                    <Route path="/company-brain" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <CompanyBrainDashboard />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/awaiting-you" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <AwaitingYou />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/signals" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <BrainCapabilityNotice capability="signals" />
                          <Signals />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    {/* Agentory restructure — new top-level pages */}
                    <Route path="/leads" element={
                      <ProtectedRoute><MainLayout><BrainCapabilityNotice capability="lead_search" /><Leads /></MainLayout></ProtectedRoute>
                    } />
                    <Route path="/leads/find" element={<Navigate to="/leads" replace />} />
                    <Route path="/leads/icp" element={<Navigate to="/leads" replace />} />
                    <Route path="/leads/research" element={<Navigate to="/leads" replace />} />
                    <Route path="/competitors" element={<Navigate to="/signals" replace />} />
                    <Route path="/content" element={
                      <ProtectedRoute><MainLayout><BrainCapabilityNotice capability="content" /><Content /></MainLayout></ProtectedRoute>
                    } />
                    <Route path="/agents" element={
                      <ProtectedRoute><MainLayout><Agents /></MainLayout></ProtectedRoute>
                    } />
                    <Route path="/settings/integrations" element={
                      <ProtectedRoute><MainLayout><SettingsIntegrations /></MainLayout></ProtectedRoute>
                    } />
                    <Route path="/settings/billing" element={
                      <ProtectedRoute><MainLayout><SettingsBilling /></MainLayout></ProtectedRoute>
                    } />
                    <Route path="/workflows" element={
                      <ProtectedRoute><MainLayout><Workflows /></MainLayout></ProtectedRoute>
                    } />

                    <Route path="/analytics" element={
                      <ProtectedRoute><MainLayout><Analytics /></MainLayout></ProtectedRoute>
                    } />

                    {/* Legacy route redirects — preserve deep links */}
                    <Route path="/lead-scraper" element={<Navigate to="/leads" replace />} />
                    <Route path="/icp-intelligence" element={<Navigate to="/leads?tab=icp" replace />} />
                    <Route path="/deep-search" element={<Navigate to="/leads?tab=research" replace />} />
                    <Route path="/talent-intel" element={<Navigate to="/leads?tab=research" replace />} />
                    <Route path="/growth-signals" element={<Navigate to="/signals" replace />} />
                    <Route path="/competitor-intelligence" element={<Navigate to="/signals" replace />} />
                    <Route path="/competitor-intel" element={<Navigate to="/signals" replace />} />
                    <Route path="/departments" element={<Navigate to="/agents" replace />} />
                    <Route path="/rooms/:dept" element={<Navigate to="/agents" replace />} />

                    <Route path="/folder/:folderName" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <FolderView />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/email-sequence/:folderName" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <EmailSequenceSetup />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/client-metrics" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <ClientMetrics />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/client/:clientId" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <ClientDetail />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/icp/results/:sessionId" element={<Navigate to="/leads" replace />} />

                    <Route path="/icp/results/:sessionId/candidate/:candidateId" element={<Navigate to="/leads" replace />} />

                    <Route path="/email-sequences" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <EmailSequences />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    <Route path="/distribution" element={<Navigate to="/dashboard" replace />} />

                    {/* RETIRED legacy pages (launch hardening): they called a personal n8n
                        server whose webhook URLs shipped in the bundle, and URL secrecy is not
                        authentication. Deep links now redirect; the pages are no longer bundled. */}
                    <Route path="/post-interceptor" element={<Navigate to="/leads" replace />} />

                    <Route path="/lead-crm" element={<Navigate to="/leads" replace />} />

                    <Route path="/outreach-engine" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <OutreachEngine />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    {/* Mission Control Candidate UI Routes */}

                    {/* Departments overview (2x2 team rooms grid) */}

                    {/* Task plan detail */}
                    <Route path="/plans/:planId" element={
                      <ProtectedRoute>
                        <MainLayout>
                          <TaskPlanPage />
                        </MainLayout>
                      </ProtectedRoute>
                    } />

                    {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </Suspense>
                  </RouteErrorBoundary>
                </div>

              </BrowserRouter>
            </ClientThemeProvider>
          </ClientProvider>
          </WorkspaceProvider>
        </AuthProvider>
        </AppErrorBoundary>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
