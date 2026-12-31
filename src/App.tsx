import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { WorkspaceProvider } from "@/features/workspaces/workspace-context";
import { PersonalI18nProvider } from "@/features/personal/context";
import { BusinessProvider } from "@/features/business/context";
import { AppShell } from "@/components/layout/app-shell";

import LandingPage from "@/pages/LandingPage";
import PricingPage from "@/pages/PricingPage";
import PrivacyPage from "@/pages/PrivacyPage";
import TermsPage from "@/pages/TermsPage";
import LoginPage from "@/pages/LoginPage";
import SignupPage from "@/pages/SignupPage";
import VerifyEmailPage from "@/pages/VerifyEmailPage";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";
import OnboardingPage from "@/pages/OnboardingPage";

import DashboardPage from "@/pages/app/DashboardPage";
import AssistantPage from "@/pages/app/AssistantPage";
import WorkspacesListPage from "@/pages/app/WorkspacesListPage";
import WorkspaceCreatePage from "@/pages/app/WorkspaceCreatePage";
import WorkspaceSettingsPage from "@/pages/app/WorkspaceSettingsPage";
import PersonalOverviewPage from "@/pages/app/PersonalOverviewPage";
import PersonalTasksPage from "@/pages/app/PersonalTasksPage";
import PersonalExpensesPage from "@/pages/app/PersonalExpensesPage";
import PersonalRemindersPage from "@/pages/app/PersonalRemindersPage";
import PersonalCalendarPage from "@/pages/app/PersonalCalendarPage";
import PersonalBudgetPage from "@/pages/app/PersonalBudgetPage";
import PersonalInsightsPage from "@/pages/app/PersonalInsightsPage";
import BusinessOverviewPage from "@/pages/app/BusinessOverviewPage";
import BusinessSalesPage from "@/pages/app/BusinessSalesPage";
import BusinessTransactionsPage from "@/pages/app/BusinessTransactionsPage";
import BusinessIncomePage from "@/pages/app/BusinessIncomePage";
import BusinessExpensesPage from "@/pages/app/BusinessExpensesPage";
import BusinessInventoryDashboardPage from "@/pages/app/BusinessInventoryDashboardPage";
import BusinessSuppliersPage from "@/pages/app/BusinessSuppliersPage";
import BusinessPurchasesPage from "@/pages/app/BusinessPurchasesPage";
import BusinessCustomerSegmentsPage from "@/pages/app/BusinessCustomerSegmentsPage";
import BusinessCustomersPage from "@/pages/app/BusinessCustomersPage";
import BusinessProductsPage from "@/pages/app/BusinessProductsPage";
import BusinessServicesPage from "@/pages/app/BusinessServicesPage";
import BusinessReportsPage from "@/pages/app/BusinessReportsPage";
import BusinessAiInsightsPage from "@/pages/app/BusinessAiInsightsPage";
import BusinessSettingsPage from "@/pages/app/BusinessSettingsPage";
import DocumentsPage from "@/pages/app/DocumentsPage";
import DocumentReviewPage from "@/pages/app/DocumentReviewPage";
import SettingsHubPage from "@/pages/app/SettingsHubPage";
import SettingsProfilePage from "@/pages/app/SettingsProfilePage";
import SettingsPreferencesPage from "@/pages/app/SettingsPreferencesPage";
import SettingsSecurityPage from "@/pages/app/SettingsSecurityPage";
import SettingsPrivacyPage from "@/pages/app/SettingsPrivacyPage";
import SettingsUsagePage from "@/pages/app/SettingsUsagePage";
import AiInsightsHubPage from "@/pages/app/AiInsightsHubPage";
import AutomationsPage from "@/pages/app/AutomationsPage";
import ApprovalsPage from "@/pages/app/ApprovalsPage";
import ActivityCenterPage from "@/pages/app/ActivityCenterPage";
import BillingPage from "@/pages/app/BillingPage";
import BetaFeedbackPage from "@/pages/app/BetaFeedbackPage";
import GlobalGrowthPage from "@/pages/app/GlobalGrowthPage";
import BlogPage from "@/pages/BlogPage";

export default function App() {
  return (
    <WorkspaceProvider>
      <PersonalI18nProvider>
      <BusinessProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Website */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/blog" element={<BlogPage />} />

          {/* Authentication & Onboarding */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />

          {/* Protected Workspace Shell */}
          <Route path="/app" element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="workspaces" element={<WorkspacesListPage />} />
            <Route path="workspaces/create" element={<WorkspaceCreatePage />} />
            <Route path="workspaces/:id/settings" element={<WorkspaceSettingsPage />} />
            <Route path="personal" element={<PersonalOverviewPage />} />
            <Route path="personal/tasks" element={<PersonalTasksPage />} />
            <Route path="personal/calendar" element={<PersonalCalendarPage />} />
            <Route path="personal/reminders" element={<PersonalRemindersPage />} />
            <Route path="personal/expenses" element={<PersonalExpensesPage />} />
            <Route path="personal/budget" element={<PersonalBudgetPage />} />
            <Route path="personal/insights" element={<PersonalInsightsPage />} />
            <Route path="business" element={<BusinessOverviewPage />} />
            <Route path="business/sales" element={<BusinessSalesPage />} />
            <Route path="business/transactions" element={<BusinessTransactionsPage />} />
            <Route path="business/income" element={<BusinessIncomePage />} />
            <Route path="business/expenses" element={<BusinessExpensesPage />} />
            {/* Phase 6: Inventory, Suppliers, Purchase Orders & Advanced CRM */}
            <Route path="business/inventory" element={<BusinessInventoryDashboardPage initialTab="overview" />} />
            <Route path="business/inventory/products" element={<BusinessInventoryDashboardPage initialTab="products" />} />
            <Route path="business/inventory/locations" element={<BusinessInventoryDashboardPage initialTab="locations" />} />
            <Route path="business/inventory/movements" element={<BusinessInventoryDashboardPage initialTab="movements" />} />
            <Route path="business/inventory/low-stock" element={<BusinessInventoryDashboardPage initialTab="low_stock" />} />
            <Route path="business/inventory/adjustments" element={<BusinessInventoryDashboardPage initialTab="movements" />} />
            <Route path="business/inventory/transfers" element={<BusinessInventoryDashboardPage initialTab="locations" />} />
            <Route path="business/suppliers" element={<BusinessSuppliersPage />} />
            <Route path="business/suppliers/new" element={<BusinessSuppliersPage />} />
            <Route path="business/suppliers/:id" element={<BusinessSuppliersPage />} />
            <Route path="business/purchases" element={<BusinessPurchasesPage />} />
            <Route path="business/purchases/new" element={<BusinessPurchasesPage />} />
            <Route path="business/purchases/:id" element={<BusinessPurchasesPage />} />
            <Route path="business/customers" element={<BusinessCustomersPage />} />
            <Route path="business/customers/segments" element={<BusinessCustomerSegmentsPage initialTab="segments" />} />
            <Route path="business/customers/follow-ups" element={<BusinessCustomerSegmentsPage initialTab="follow-ups" />} />
            <Route path="business/products" element={<BusinessProductsPage />} />
            <Route path="business/services" element={<BusinessServicesPage />} />
            <Route path="business/reports" element={<BusinessReportsPage />} />
            <Route path="business/ai-insights" element={<BusinessAiInsightsPage />} />
            <Route path="business/settings" element={<BusinessSettingsPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="documents/:id" element={<DocumentReviewPage />} />
            <Route path="settings" element={<SettingsHubPage />} />
            <Route path="settings/profile" element={<SettingsProfilePage />} />
            <Route path="settings/preferences" element={<SettingsPreferencesPage />} />
            <Route path="settings/security" element={<SettingsSecurityPage />} />
            <Route path="settings/privacy" element={<SettingsPrivacyPage />} />
            <Route path="settings/usage" element={<SettingsUsagePage />} />
            {/* Phase 7: AI Insights, Automations, Approvals & Activity Center */}
            <Route path="ai-insights" element={<AiInsightsHubPage initialScope="all" />} />
            <Route path="ai-insights/personal" element={<AiInsightsHubPage initialScope="personal" />} />
            <Route path="ai-insights/business" element={<AiInsightsHubPage initialScope="business" />} />
            <Route path="ai-insights/reports" element={<AiInsightsHubPage initialScope="reports" />} />
            <Route path="automations" element={<AutomationsPage initialTab="list" />} />
            <Route path="automations/new" element={<AutomationsPage initialTab="builder" />} />
            <Route path="automations/templates" element={<AutomationsPage initialTab="templates" />} />
            <Route path="automations/:id" element={<AutomationsPage initialTab="list" />} />
            <Route path="automations/:id/history" element={<ActivityCenterPage mode="activity" />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="approvals/:id" element={<ApprovalsPage />} />
            <Route path="activity" element={<ActivityCenterPage mode="activity" />} />
            <Route path="ai-settings" element={<ActivityCenterPage mode="settings" />} />
            {/* Phase 8: Subscriptions, Billing, Usage & Admin */}
            <Route path="billing" element={<BillingPage initialTab="plans" />} />
            <Route path="billing/plans" element={<BillingPage initialTab="plans" />} />
            <Route path="billing/subscription" element={<BillingPage initialTab="subscription" />} />
            <Route path="billing/payment-methods" element={<BillingPage initialTab="subscription" />} />
            <Route path="billing/invoices" element={<BillingPage initialTab="invoices" />} />
            <Route path="billing/usage" element={<BillingPage initialTab="usage" />} />
            <Route path="billing/history" element={<BillingPage initialTab="history" />} />
            <Route path="admin/billing" element={<BillingPage initialTab="admin" />} />
            {/* Phase 10: Pilot Beta, Feedback, Feature Voting, Releases & Analytics */}
            <Route path="feedback" element={<BetaFeedbackPage initialTab="feedback" />} />
            <Route path="feedback/new" element={<BetaFeedbackPage initialTab="feedback" />} />
            <Route path="feedback/history" element={<BetaFeedbackPage initialTab="feedback" />} />
            <Route path="whats-new" element={<BetaFeedbackPage initialTab="releases" />} />
            <Route path="whats-new/:version" element={<BetaFeedbackPage initialTab="releases" />} />
            <Route path="admin/beta" element={<BetaFeedbackPage initialTab="admin" />} />
            <Route path="admin/beta/invitations" element={<BetaFeedbackPage initialTab="admin" />} />
            <Route path="admin/beta/users" element={<BetaFeedbackPage initialTab="admin" />} />
            <Route path="admin/beta/analytics" element={<BetaFeedbackPage initialTab="admin" />} />
            <Route path="admin/beta/feedback" element={<BetaFeedbackPage initialTab="admin" />} />
            <Route path="admin/analytics" element={<BetaFeedbackPage initialTab="admin" />} />
            {/* Phase 11: Referrals, Support Center & Global Admin */}
            <Route path="referrals" element={<GlobalGrowthPage initialTab="referrals" />} />
            <Route path="referrals/history" element={<GlobalGrowthPage initialTab="referrals" />} />
            <Route path="admin/referrals" element={<GlobalGrowthPage initialTab="global" />} />
            <Route path="help" element={<GlobalGrowthPage initialTab="support" />} />
            <Route path="help/articles" element={<GlobalGrowthPage initialTab="support" />} />
            <Route path="help/contact" element={<GlobalGrowthPage initialTab="support" />} />
            <Route path="support/tickets" element={<GlobalGrowthPage initialTab="support" />} />
            <Route path="support/tickets/:id" element={<GlobalGrowthPage initialTab="support" />} />
            <Route path="admin/global" element={<GlobalGrowthPage initialTab="global" />} />
          </Route>

          {/* Personal Desk routes that live outside the /app prefix */}
          <Route element={<AppShell />}>
            <Route path="/calendar" element={<PersonalCalendarPage />} />
            <Route path="/reminders" element={<PersonalRemindersPage />} />
            <Route path="/expenses" element={<PersonalExpensesPage />} />
            <Route path="/budget" element={<PersonalBudgetPage />} />
            <Route path="/insights" element={<PersonalInsightsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </BusinessProvider>
      </PersonalI18nProvider>
    </WorkspaceProvider>
  );
}
