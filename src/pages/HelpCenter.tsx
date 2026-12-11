import { useState } from "react";
import { Search, ChevronDown, ChevronRight, HelpCircle, CreditCard, Zap, Shield, Monitor, BarChart3, Globe } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import AppShell from "@/components/AppShell";
import PageContainer from "@/components/PageContainer";

interface FaqItem {
  question: string;
  answer: string;
}

interface FaqCategory {
  label: string;
  icon: React.ElementType;
  items: FaqItem[];
}

const faqData: FaqCategory[] = [
  {
    label: "Getting started",
    icon: HelpCircle,
    items: [
      {
        question: "What is GenuineCRO?",
        answer: "GenuineCRO is an AI-powered conversion rate optimization tool that analyzes web pages to identify friction points, UX issues, and conversion barriers. Simply paste a URL and get actionable insights in seconds.",
      },
      {
        question: "How do I run my first analysis?",
        answer: "From the homepage, paste any URL into the input field. Select the page type (e.g. Homepage, Checkout, Product Page), choose a device view (Desktop, Mobile, or Compare), and click Analyze. Your results will appear within moments.",
      },
      {
        question: "What page types can I analyze?",
        answer: "GenuineCRO supports Homepage, Blog/Content, Checkout, Lead/Form, Product/SaaS, Marketing Landing Page, and Paid Media Landing Page analysis. Each type uses specialized scoring criteria relevant to that page's conversion goals.",
      },
      {
        question: "Do I need an account to use GenuineCRO?",
        answer: "You get 1 free scan before you need to sign up. A free account includes 3 total analyses. Upgrade to a paid plan for more.",
      },
    ],
  },
  {
    label: "Analysis and scoring",
    icon: BarChart3,
    items: [
      {
        question: "What scoring categories are used?",
        answer: "Pages are scored across six dimensions: UX Clarity, Trust & Credibility, Friction & Effort, Speed & Performance, Intent Match, and Funnel Health. Each category receives a score out of 100, and a weighted overall score is calculated.",
      },
      {
        question: "What is the severity rating?",
        answer: "Each friction point is rated as Critical (major conversion killer), High (significant impact), Medium (noticeable friction), or Low (minor improvement opportunity). Focus on Critical and High items first for maximum impact.",
      },
      {
        question: "Can I compare desktop and mobile views?",
        answer: "Yes! Select 'Compare' in the device toggle to run a side-by-side analysis of desktop and mobile friction points. This helps you identify device-specific issues at a glance.",
      },
      {
        question: "How accurate is the AI analysis?",
        answer: "GenuineCRO uses AI models together with established CRO and UX heuristics. While no automated tool replaces human judgment entirely, our analysis surfaces issues that align with established UX and CRO best practices.",
      },
    ],
  },
  {
    label: "Account and billing",
    icon: CreditCard,
    items: [
      {
        question: "How do I upgrade my plan?",
        answer: "Visit the Subscription page from the navigation menu to view available plans and upgrade. Pro and Team plans are coming soon with unlimited analyses, export features, and more.",
      },
      {
        question: "How do I update my profile?",
        answer: "Go to Account from the navigation menu to update your display name, email address, and profile photo.",
      },
      {
        question: "What happens when I reach my analysis limit?",
        answer: "Anonymous users get 3 free analyses. Signed-in free users get 10. Once you've reached your limit, you'll be prompted to upgrade to a paid plan for unlimited access.",
      },
    ],
  },
  {
    label: "Sites",
    icon: Globe,
    items: [
      {
        question: "How many sites can I audit?",
        answer: "A site is a domain you audit, like shop.example, and it takes one of your plan's site slots at its first audit. Free includes 1 site, Pro 3 and Agency 10. On Pro and Agency you can add extra sites for $29/mo each under Sites on the Subscription page. Extra sites are a separate PayPal subscription: you choose how many, approve it in PayPal, and can change or cancel it any time. Free can't add extra sites; upgrade to Pro for more.",
      },
      {
        question: "What uses an audit?",
        answer: "One audit is one page or screen we read and analyse. A desktop or a mobile page audit uses 1, so desktop + mobile uses 2. A competitor comparison uses 3: 1 for your page and 2 for the competitor's, and the competitor's site takes one of your site slots too. An App audit uses 1 per screen, so a 5-screen flow uses 5. A message match check uses 1. Monitoring uses 1 for each check, scheduled or by hand. Copy variants, test ideas and test briefs don't use audits.",
      },
      {
        question: "Can I remove a site to make room for another?",
        answer: "Yes, under Sites on the Subscription page. A removed site's slot stays taken for 30 days, so slots can't be passed from one client to the next. Removing a site stops its scheduled monitoring; its audits and reports stay in your account. If you audit the same site again within 30 days, it takes its old slot back.",
      },
      {
        question: "What if I have more sites than my plan includes?",
        answer: "Sites you've already audited stay, including after a downgrade or after you reduce or cancel extra sites. You just can't add a new site until you're under your limit. Extra sites only count on Pro and Agency, so if you move to Free, cancel them under Sites to stop paying for them.",
      },
    ],
  },
  {
    label: "Privacy and security",
    icon: Shield,
    items: [
      {
        question: "Is my data secure?",
        answer: "Yes. Everything is sent over HTTPS, and your audits and account details are stored in Google Firebase with access rules that let only your account read them. The one exception is a report you choose to share: anyone with its share link can view that report until you revoke the link on the Reports page.",
      },
      {
        question: "Do you store the pages I analyze?",
        answer: "We don't keep a copy of the page. We save what the audit found (the URL, page type, device, date, scores and findings) so you can see your history and track fixes. Screenshots you upload to App Audit are saved too, so your findings can show them. All of it is deleted if you delete your account.",
      },
      {
        question: "Can I delete my account?",
        answer: "Yes. Go to Account settings and use Delete account at the bottom of the page. It permanently deletes your profile, audits, action items, monitoring settings and alerts, shared report links, funnels, App Audit screenshots and Google Analytics connection, unsubscribes you from our emails, and cancels your PayPal subscription first so you aren't charged again. You may be asked to sign in again before the deletion goes through. It can't be undone.",
      },
    ],
  },
  {
    label: "Features and tips",
    icon: Zap,
    items: [
      {
        question: "What are A/B test recommendations?",
        answer: "For each friction point, GenuineCRO suggests specific A/B tests you can run to validate improvements. These include the hypothesis, what to test, expected impact, and implementation guidance.",
      },
      {
        question: "Can I export my analysis results?",
        answer: "Export functionality is available for Pro and Team plan users. You'll be able to download PDF reports of your analysis results.",
      },
      {
        question: "What does the comparison next to a category score show?",
        answer: "It shows how your score compares with the average score for that category across audits run in GenuineCRO. It appears only once a category has been scored in at least 100 audits, so the average means something. Until then you see your score on its own. We don't show industry averages we haven't measured.",
      },
    ],
  },
];

const HelpCenter = () => {
  const [search, setSearch] = useState("");
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());

  const toggleItem = (key: string) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const filteredCategories = faqData
    .map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (item) =>
          item.question.toLowerCase().includes(search.toLowerCase()) ||
          item.answer.toLowerCase().includes(search.toLowerCase())
      ),
    }))
    .filter((cat) => cat.items.length > 0);

  return (
    <AppShell>
      <PageContainer width="narrow" className="space-y-6">
        <div>
          <h1 className="text-[1.75rem] leading-tight font-medium text-foreground font-display">Help center</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Find answers to common questions about GenuineCRO
          </p>
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search help articles…"
            className="pl-10"
          />
        </div>

        {/* FAQ Categories */}
        <div className="space-y-4">
          {filteredCategories.map((cat) => (
            <Card key={cat.label}>
              <CardContent className="pt-5 pb-3 space-y-1">
                <div className="flex items-center gap-2 mb-3">
                  <cat.icon className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold text-foreground">{cat.label}</h2>
                </div>
                {cat.items.map((item, i) => {
                  const key = `${cat.label}-${i}`;
                  const isOpen = openItems.has(key);
                  return (
                    <div key={key} className="border-t border-border/40 first:border-t-0">
                      <button
                        onClick={() => toggleItem(key)}
                        className="w-full flex items-center justify-between py-3 text-left text-sm text-foreground hover:text-primary transition-colors"
                      >
                        <span className="pr-4">{item.question}</span>
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                      </button>
                      {isOpen && (
                        <p className="text-sm text-muted-foreground pb-3 pr-8 leading-relaxed">
                          {item.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}

          {filteredCategories.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-8">
              No results found for "{search}"
            </p>
          )}
        </div>
      </PageContainer>
    </AppShell>
  );
};

export default HelpCenter;
