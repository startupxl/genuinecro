import { Link } from "react-router-dom";
import AppShell from "@/components/AppShell";

const PrivacyPolicy = () => {
  return (
    <AppShell>
      <div className="max-w-3xl mx-auto w-full px-4 py-8 space-y-6">
        <h1 className="text-[1.75rem] leading-tight font-medium text-foreground font-display">Privacy policy</h1>
        <p className="text-xs text-muted-foreground">Last updated: December 8, 2026</p>

        <div className="prose prose-sm text-foreground space-y-4">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">1. Information We Collect</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              We collect information you provide directly, such as your name, email address, and profile details when you create an account. We also collect usage data including URLs analyzed, device type selections, and analysis preferences.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">2. How We Use Your Information</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              We use your information to provide and improve our CRO analysis services, personalize your experience, process transactions, send service-related communications, and maintain the security of our platform.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">3. Data Storage & Security</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              All data is sent over HTTPS. Your account data is stored in Google Firebase (Cloud Firestore), with access rules that let each account read only its own records. We do not keep a copy of the pages you analyze. We do keep what an audit produces, for your history and action items: the URL, page type, device, date, scores, and findings (issue descriptions, suggested fixes and A/B test ideas). We also store screenshots you upload to App Audit, on our own server, so your findings can show them; business figures you enter, such as monthly traffic and average order value; your funnels and monitoring settings; and, if you connect Google Analytics, the access tokens needed to read your reports. If you create a share link for a report, anyone with the link can view that report until you revoke it. All of this is deleted when you delete your account.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">4. Cookies & Tracking</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              We use essential cookies for authentication and session management. We may use analytics cookies to understand usage patterns and improve our services. You can control cookie preferences through your browser settings.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">5. Third-Party Services</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              We use third-party services for authentication, data storage, and AI-powered analysis. Our AI analysis is provided by OpenAI: when you run an audit or use one of our AI tools, we send OpenAI the content of the page being analyzed, any screenshot you upload to App Audit, and any text you enter into the tool (such as ad copy or test ideas), and OpenAI returns the findings. These services have their own privacy policies, including{" "}
              <a href="https://openai.com/policies/privacy-policy/" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">OpenAI's privacy policy</a>, and we encourage you to review them.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">6. Your Rights</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              You have the right to access, correct, or delete your personal data. You can delete your account and all the data stored with it at any time from Account settings: this permanently removes your profile, audits, screenshots, monitoring data, shared report links and Google Analytics connection, and cancels any active subscription. You may also request a copy of your data or ask us to restrict processing. <Link to="/contact" className="text-primary hover:underline">Contact us</Link> for any data-related requests.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">7. Changes to This Policy</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              We may update this Privacy Policy from time to time. We will notify you of any material changes by posting the new policy on this page and updating the "Last updated" date.
            </p>
          </section>
        </div>
      </div>
    </AppShell>
  );
};

export default PrivacyPolicy;
