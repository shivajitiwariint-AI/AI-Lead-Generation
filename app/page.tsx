import Image from "next/image";
import Link from "next/link";
import {
  Aperture, ArrowRight, Bot, Building2, ChartNoAxesCombined,
  Check, ChevronRight, Clock3, Cloud, Database, FileText, GraduationCap,
  Handshake, Infinity as InfinityIcon, Layers3, Linkedin, LockKeyhole, Mail,
  MessageCircle, Network, Play, Search, Send, ShieldCheck, Sparkles,
  Store, Target, UserRoundCheck, Users, Zap,
} from "lucide-react";
import { PublicChat } from "@/components/public-chat";
import { RobotMark } from "@/components/robot-mark";
import { prisma } from "@/lib/prisma";
import { LandingDemo } from "./landing-demo";
import styles from "./landing.module.css";

export const dynamic = "force-dynamic";

const qualifiedStatuses = new Set(["qualified", "contacted", "meeting_scheduled", "proposal", "won"]);
const formatNumber = new Intl.NumberFormat("en-US");

async function getPlatformActivity() {
  try {
    const [leads, emails, meetings, pendingApprovals] = await Promise.all([
      prisma.lead.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.message.count({ where: { channel: "email" } }),
      prisma.meeting.count({ where: { status: { in: ["scheduled", "completed"] } } }),
      prisma.approvalItem.count({ where: { status: "pending" } }),
    ]);

    return {
      total: leads.reduce((total, lead) => total + lead._count._all, 0),
      qualified: leads.reduce((total, lead) => total + (qualifiedStatuses.has(lead.status) ? lead._count._all : 0), 0),
      emails,
      meetings,
      pendingApprovals,
    };
  } catch {
    return null;
  }
}

const sampleActivity = { total: 1284, qualified: 486, emails: 782, meetings: 86, pendingApprovals: 3 };

const navigation = [
  ["Product", "#product"],
  ["AI Agents", "#workflow"],
  ["Solutions", "#solutions"],
  ["Integrations", "#integrations"],
  ["Pricing", "#pricing"],
  ["Resources", "#resources"],
];

const callouts = [
  { icon: Search, title: "Lead Discovery", description: "Find the right prospects" },
  { icon: Mail, title: "Smart Outreach", description: "Personalized emails and messages" },
  { icon: ChartNoAxesCombined, title: "Lead Scoring", description: "Rank by conversion potential" },
  { icon: UserRoundCheck, title: "Human Approval", description: "Review and control each action" },
];

const integrations = [
  { name: "OpenAI", icon: Aperture, color: "#edf5f7" },
  { name: "Groq", icon: Zap, color: "#ff866e" },
  { name: "Meta", icon: InfinityIcon, color: "#4ea9ff" },
  { name: "Anthropic", icon: Sparkles, color: "#f6aa89" },
  { name: "Google Cloud", icon: Cloud, color: "#71a9ff" },
  { name: "Resend", icon: Send, color: "#f4f8fb" },
  { name: "Gmail", icon: Mail, color: "#ff7770" },
  { name: "LinkedIn", icon: Linkedin, color: "#54acfa" },
];

const features = [
  { icon: Search, title: "AI Lead Discovery", description: "Find high-intent prospects from connected sources." },
  { icon: MessageCircle, title: "Website AI Chatbot", description: "Engage visitors, capture contact details, and qualify leads in real time." },
  { icon: Network, title: "Automated Outreach", description: "Draft personalized emails and schedule follow-ups from one workspace." },
  { icon: Users, title: "Multi-tenant Workspaces", description: "Manage separate teams and businesses with workspace-level permissions." },
  { icon: ShieldCheck, title: "Human-in-the-loop", description: "Review and approve AI-generated outreach before it goes out." },
  { icon: ChartNoAxesCombined, title: "Analytics & Reporting", description: "Track leads, campaigns, and conversions as your pipeline moves." },
];

const industries = [
  { icon: Building2, title: "Real Estate", description: "Qualify property buyers and sellers." },
  { icon: Cloud, title: "IT Services", description: "Find and engage potential B2B clients." },
  { icon: GraduationCap, title: "Education", description: "Capture and follow up with students." },
  { icon: Layers3, title: "Agencies", description: "Generate leads for multiple clients." },
  { icon: Store, title: "Small Business", description: "Handle inbound leads and book calls." },
];

const security = [
  { icon: LockKeyhole, title: "Encrypted storage", description: "Integration credentials" },
  { icon: Users, title: "Role-based access", description: "Workspace permissions" },
  { icon: Database, title: "Tenant isolation", description: "Separate workspaces" },
  { icon: FileText, title: "Audit logs", description: "Activity tracking" },
  { icon: ShieldCheck, title: "Consent tracking", description: "Contact preferences" },
];

interface LandingPlan {
  name: string;
  description: string;
  price: string;
  perks: string[];
  featured?: boolean;
  cta: string;
}

const fallbackPlans: LandingPlan[] = [
  { name: "Free", description: "Get started and explore.", price: "₹0", perks: ["Lead capture and scoring", "Website AI chatbot", "Manual email review", "One workspace"], cta: "Start free" },
  { name: "Starter", description: "For small teams.", price: "₹1,499", perks: ["Up to 500 leads", "Automated outreach", "Human approval workflow", "Three workspaces"], cta: "Create a workspace" },
  { name: "Professional", description: "For growing businesses.", price: "₹4,999", featured: true, perks: ["Manage up to 1,000 leads per workspace", "Multi-channel outreach", "Advanced AI scoring", "Team and role management"], cta: "Create a workspace" },
  { name: "Enterprise", description: "For larger teams and agencies.", price: "Custom", perks: ["Unlimited leads", "Dedicated AI agents", "Custom integrations", "Priority support"], cta: "Create a workspace" },
];

/**
 * The super admin owns the plans shown here: anything published in
 * Admin → Plans & Pricing appears immediately. If the database is
 * unreachable (or has no published plans) we fall back to the static set so
 * the marketing page never renders an empty pricing section.
 */
async function getPricingPlans(): Promise<LandingPlan[]> {
  try {
    const rows = await prisma.plan.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { priceMonthly: "asc" }],
    });

    if (rows.length === 0) return fallbackPlans;

    return rows.map((row) => {
      const perks = Array.isArray(row.features)
        ? row.features.filter((item): item is string => typeof item === "string")
        : [];
      const price =
        row.priceMonthly === null
          ? "Custom"
          : new Intl.NumberFormat("en-IN", {
              style: "currency",
              currency: row.currency || "INR",
              maximumFractionDigits: 0,
            }).format(row.priceMonthly);

      return {
        name: row.name,
        description: row.description ?? "Flexible plan for your team.",
        price,
        perks,
        featured: row.featured,
        cta: row.ctaLabel ?? (row.priceMonthly === 0 ? "Start free" : "Create a workspace"),
      };
    });
  } catch {
    return fallbackPlans;
  }
}

const useCases = [
  { title: "Qualify property enquiries", industry: "Real estate", description: "Capture enquiries, record budgets, and prioritize buyers who are ready to talk." },
  { title: "Review outreach before sending", industry: "IT services", description: "Let AI draft the first email and give your team the final say before it goes out." },
  { title: "Manage multiple sales pipelines", industry: "Agencies", description: "Run campaigns across client workspaces with separate lead data and permissions." },
];

const dashboardLinks = [
  { name: "Overview", icon: ChartNoAxesCombined },
  { name: "Leads", icon: Users },
  { name: "AI Agents", icon: Bot },
  { name: "Campaigns", icon: Send },
  { name: "Pipeline", icon: Layers3 },
  { name: "Approvals", icon: ShieldCheck },
  { name: "Analytics", icon: Target },
];

function Brand() {
  return (
    <Link href="/" className={styles.brand}>
      <RobotMark />
      AI Lead Gen
    </Link>
  );
}

function DashboardPreview() {
  return (
    <div className={styles.dashboard} aria-label="Example dashboard">
      <div className={styles.dashTop}>
        <span className={styles.windowLights} aria-hidden="true"><i /><i /><i /></span>
        <strong>AI Lead Gen</strong>
        <span className={styles.status}>Sample data</span>
      </div>
      <div className={styles.dashBody}>
        <div className={styles.dashSidebar} aria-hidden="true">
          {dashboardLinks.map(({ name, icon: Icon }) => (
            <span key={name}><Icon size={13} /> {name}</span>
          ))}
        </div>
        <div className={styles.dashContent}>
          <h3>Sales Overview</h3>
          <dl className={styles.dashMetrics}>
            {[
              ["Total leads", "1,284", "+18%"],
              ["Qualified", "486", "+27%"],
              ["Meetings", "86", "+32%"],
              ["Converted", "54", "+41%"],
            ].map(([label, value, change]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value} <span>{change}</span></dd>
              </div>
            ))}
          </dl>
          <div className={styles.dashPanels}>
            <div className={styles.trend}>
              <h4>Lead Conversion Trend</h4>
              <div className={styles.chart} role="img" aria-label="Example chart showing conversions rising through the week">
                <span />
              </div>
              <div className={styles.chartDates} aria-hidden="true">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span key={day}>{day}</span>)}
              </div>
            </div>
            <div className={styles.dashActivity}>
              <h4>AI Agent Activity</h4>
              {[
                ["New lead discovered", "2 min ago"],
                ["Email drafted", "5 min ago"],
                ["Follow-up scheduled", "12 min ago"],
                ["Lead qualified", "18 min ago"],
              ].map(([event, time]) => <p key={event}><span>{event}</span><small>{time}</small></p>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default async function LandingPage() {
  const [activity, pricingPlans] = await Promise.all([getPlatformActivity(), getPricingPlans()]);
  const stats = activity ?? sampleActivity;
  const metrics = [
    { icon: Users, label: "Leads in pipeline", value: stats.total },
    { icon: Target, label: "Qualified leads", value: stats.qualified },
    { icon: Zap, label: "Emails tracked", value: stats.emails },
    { icon: Clock3, label: "Awaiting approval", value: stats.pendingApprovals },
    { icon: ChartNoAxesCombined, label: "Meetings booked", value: stats.meetings },
  ];

  return (
    <div className={styles.landing}>
      <a className={styles.skip} href="#main-content">Skip to content</a>
      <header className={styles.header}>
        <nav className={`${styles.shell} ${styles.nav}`} aria-label="Main navigation">
          <Brand />
          <div className={styles.navLinks}>
            {navigation.map(([name, href]) => <a href={href} key={name}>{name}</a>)}
          </div>
          <div className={styles.navActions}>
            <span className={styles.status}>{activity ? "Live activity" : "Product demo"}</span>
            <Link href="/auth/signin" className={styles.signIn}>Sign in</Link>
            <Link href="/auth/signup" className={styles.button}>Get started free <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className={styles.heroBand} aria-labelledby="hero-title">
          <div className={`${styles.shell} ${styles.hero}`}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}><Sparkles size={15} aria-hidden="true" /> Meet your autonomous sales agent</p>
              <h1 id="hero-title">Your next sales team <em>never sleeps.</em></h1>
              <p className={styles.heroDescription}>Discover, capture, qualify, and engage leads with AI agents. Automate your sales pipeline and stay in control of what goes out.</p>
              <div className={styles.heroActions}>
                <Link href="/auth/signup" className={styles.button}>Start free trial <ArrowRight size={16} aria-hidden="true" /></Link>
                <a href="#workflow" className={styles.outlineButton}><Play size={15} aria-hidden="true" /> View workflow demo</a>
              </div>
              <ul className={styles.heroChecks}>
                {["Free first workspace", "Quick setup", "Approval controls"].map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}
              </ul>
            </div>
            <div className={styles.heroVisual}>
              <div className={styles.orbit} aria-hidden="true" />
              <Image className={styles.robot} src="/ai-agent-hero.png" alt="Friendly AI robot on a glowing platform" width={1448} height={1086} sizes="(max-width: 560px) 230px, (max-width: 950px) 350px, 390px" priority />
              <ul className={styles.callouts}>
                {callouts.map(({ icon: Icon, title, description }) => (
                  <li key={title}>
                    <Icon size={23} aria-hidden="true" />
                    <div><strong>{title}</strong><span>{description}</span></div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <div className={styles.shell}>
          <section id="integrations" className={styles.integrations} aria-label="Integrations">
            <p>Works with your favorite tools</p>
            <ul>
              {integrations.map(({ name, icon: Icon, color }) => (
                <li key={name}><Icon color={color} size={21} aria-hidden="true" /> {name}</li>
              ))}
            </ul>
          </section>

          <section className={styles.metricStrip} aria-label={activity ? "Platform activity" : "Sample platform activity"}>
            {!activity && <p className={styles.sampleNote}>Sample platform activity</p>}
            <dl>
              {metrics.map(({ icon: Icon, label, value }) => (
                <div key={label}>
                  <Icon size={28} aria-hidden="true" />
                  <dt>{label}</dt>
                  <dd>{formatNumber.format(value)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="product" className={styles.section} aria-labelledby="product-title">
            <div className={styles.sectionTitle}>
              <h2 id="product-title">Everything your <em>sales team needs</em></h2>
              <p>From lead discovery to deal conversion, all in one workspace.</p>
            </div>
            <div className={styles.features}>
              {features.map(({ icon: Icon, title, description }) => (
                <article key={title} className={styles.tile}>
                  <span className={styles.tileIcon}><Icon size={25} aria-hidden="true" /></span>
                  <div><h3>{title}</h3><p>{description}</p></div>
                </article>
              ))}
            </div>
          </section>

          <section id="workflow" className={styles.section} aria-labelledby="workflow-title">
            <div className={styles.sectionTitle}>
              <h2 id="workflow-title">See how the <em>AI Sales Agent</em> works</h2>
              <p>Follow the workflow and see how each automation mode handles the same lead.</p>
            </div>
            <LandingDemo />
          </section>

          <section id="dashboard-preview" className={styles.dashboardSection} aria-labelledby="dashboard-title">
            <div className={styles.dashboardCopy}>
              <h2 id="dashboard-title">A powerful dashboard<br /> for your <em>sales pipeline</em></h2>
              <p>See leads, campaigns, AI agent activity, and conversions in one place.</p>
              <ul className={styles.checkList}>
                {["Kanban-style lead pipeline", "AI activity and automations", "Campaign performance", "Team and approval management"].map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}
              </ul>
              <a className={styles.button} href="#workflow">Explore workflow demo <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
            <DashboardPreview />
          </section>

          <section id="solutions" className={styles.section} aria-labelledby="solutions-title">
            <div className={styles.sectionTitle}>
              <h2 id="solutions-title">Works for <em>every kind of business</em></h2>
              <p>Set up a pipeline around the way your team works.</p>
            </div>
            <div className={styles.industries}>
              {industries.map(({ icon: Icon, title, description }) => (
                <article key={title} className={styles.tile}><span className={styles.tileIcon}><Icon size={23} aria-hidden="true" /></span><div><h3>{title}</h3><p>{description}</p></div></article>
              ))}
            </div>
          </section>

          <section className={styles.security} aria-labelledby="security-title">
            <div className={styles.tile}>
              <span className={styles.tileIcon}><ShieldCheck size={26} aria-hidden="true" /></span>
              <div><h2 id="security-title">Built for security and trust</h2><p>Manage access, monitor activity, and protect your data.</p></div>
            </div>
            <ul>
              {security.map(({ icon: Icon, title, description }) => (
                <li key={title}><Icon size={22} aria-hidden="true" /><div><strong>{title}</strong><span>{description}</span></div></li>
              ))}
            </ul>
          </section>

          <section id="pricing" className={styles.section} aria-labelledby="pricing-title">
            <div className={styles.sectionTitle}>
              <h2 id="pricing-title">Simple and <em>flexible pricing</em></h2>
              <p>Plan preview. Create a free workspace to get started.</p>
            </div>
            <div className={styles.plans}>
              {pricingPlans.map(({ name, description, price, perks, featured, cta }) => (
                <article key={name} className={`${styles.plan} ${featured ? styles.featured : ""}`}>
                  {featured && <span className={styles.featuredLabel}>Most popular</span>}
                  <h3>{name}</h3>
                  <p>{description}</p>
                  <div className={styles.price}>{price}{price !== "Custom" && <span> / month</span>}</div>
                  <ul className={styles.checkList}>{perks.map((perk) => <li key={perk}><Check size={15} aria-hidden="true" />{perk}</li>)}</ul>
                  <Link href="/auth/signup" className={featured ? styles.button : styles.planButton}>{cta}</Link>
                </article>
              ))}
            </div>
          </section>

          <section className={styles.section} aria-labelledby="use-cases-title">
            <div className={styles.sectionTitle}>
              <h2 id="use-cases-title">Built for <em>businesses like yours</em></h2>
            </div>
            <div className={styles.useCases}>
              {useCases.map(({ title, industry, description }) => (
                <article className={styles.useCase} key={title}>
                  <Handshake size={23} aria-hidden="true" />
                  <div><h3>{title}</h3><p>{description}</p><span>{industry}</span></div>
                </article>
              ))}
            </div>
          </section>

          <section className={styles.closing} aria-labelledby="closing-title">
            <Image src="/ai-agent-hero.png" alt="" width={1448} height={1086} sizes="165px" />
            <div><h2 id="closing-title">Ready to build your AI-powered sales engine?</h2><p>Start with a free workspace and bring your sales pipeline together.</p></div>
            <Link href="/auth/signup" className={styles.button}>Start free trial <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>
      </main>

      <footer id="resources" className={styles.footer}>
        <div className={styles.shell}>
          <div className={styles.footerGrid}>
            <div>
              <Brand />
              <p>AI-powered sales automation.</p>
              <span className={styles.medhavya} aria-label="Product of Medhavya">
                <span className={styles.medhavyaDot} aria-hidden="true" />
                Product of <strong>Medhavya</strong>
              </span>
            </div>
            <div><h2>Product</h2><a href="#product">Overview</a><a href="#workflow">AI Agents</a><a href="#integrations">Integrations</a><a href="#pricing">Pricing</a></div>
            <div><h2>Solutions</h2><a href="#solutions">Industries</a><a href="#dashboard-preview">Sales pipeline</a><a href="#workflow">Approval workflow</a></div>
            <div><h2>Resources</h2><a href="#workflow">Workflow demo</a><a href="#dashboard-preview">Dashboard preview</a><Link href="/auth/signin">Sign in</Link></div>
            <div><h2>Start your workspace</h2><p>Set up your first sales pipeline.</p><Link href="/auth/signup" className={styles.footerStart}>Get started free <ChevronRight size={15} aria-hidden="true" /></Link></div>
          </div>
          <div className={styles.footerBottom}>
            <span>© {new Date().getFullYear()} AI Lead Gen</span>
          </div>
        </div>
      </footer>
      <PublicChat appearance="teal" />
    </div>
  );
}
