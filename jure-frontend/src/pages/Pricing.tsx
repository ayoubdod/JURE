import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import MarketingShell from "@/components/landing/MarketingShell";
import Reveal from "@/components/landing/Reveal";
import { useMarketingLang } from "@/marketing/MarketingLocale";
import { RouteSeo } from "@/marketing/Seo";
import { organizationJsonLd, webSiteJsonLd } from "@/marketing/structuredData";
import { track, MarketingEvents } from "@/lib/analytics";
import type { MarketingLocale } from "@/marketing/site";
import { fetchPublicPlans, type PublicPlan, type TrialPolicy } from "@/services/billing/api";
import { cn } from "@/lib/utils";
import "@/components/landing/features-deck.css";

const STRINGS: Record<
  MarketingLocale,
  {
    titleA: string;
    titleB: string;
    note: string;
    monthly: string;
    annual: string;
    annualHint: string;
    perMonth: string;
    perYear: string;
    exclVat: string;
    users: string;
    storage: string;
    credits: string;
    recommended: string;
    enterprisePrice: string;
    enterpriseCta: string;
    trialNote: string;
    loadError: string;
    ctaStart: string;
    ctaTalk: string;
    features: Record<string, string>;
  }
> = {
  en: {
    titleA: "Pricing that grows with",
    titleB: "your practice.",
    note: "Choose Starter, Pro or Business. JURIA is included. Prices match the subscription plans at signup — MAD excl. VAT.",
    monthly: "Monthly",
    annual: "Annual",
    annualHint: "Billed once a year",
    perMonth: "/ month",
    perYear: "/ year",
    exclVat: "MAD excl. VAT",
    users: "users",
    storage: "storage",
    credits: "JURIA credits / month",
    recommended: "Recommended",
    enterprisePrice: "On quotation",
    enterpriseCta: "Contact sales",
    trialNote: "{days}-day trial · {credits} JURIA credits · up to {users} users · no card required",
    loadError: "Plans could not be loaded. Refresh the page and try again.",
    ctaStart: "Start with JURE",
    ctaTalk: "Talk to the team",
    features: {
      "workspace.cases": "Matters and cases",
      "workspace.clients": "Clients",
      "workspace.tasks": "Tasks and deadlines",
      "workspace.calendar": "Calendar",
      "workspace.documents": "Document library",
      "workspace.notifications": "Notifications",
      "workspace.basic_finance": "Practice finance",
      "workspace.team": "Team workspace",
      "workspace.rbac": "Roles and permissions",
      "workspace.advanced_finance": "Invoices and payments",
      "workspace.advanced_reporting": "Advanced reporting",
      "juria.chat": "JURIA legal questions",
      "juria.research": "Legal research",
      "juria.drafting": "Legal drafting",
      "enterprise.custom": "Custom scope",
    },
  },
  fr: {
    titleA: "Une tarification qui grandit avec",
    titleB: "votre cabinet.",
    note: "Choisissez Starter, Pro ou Business. JURIA est incluse. Les prix sont ceux des offres d'abonnement à l'inscription — MAD hors TVA.",
    monthly: "Mensuel",
    annual: "Annuel",
    annualHint: "Facturé une fois par an",
    perMonth: "/ mois",
    perYear: "/ an",
    exclVat: "MAD hors TVA",
    users: "utilisateurs",
    storage: "stockage",
    credits: "crédits JURIA / mois",
    recommended: "Recommandé",
    enterprisePrice: "Sur devis",
    enterpriseCta: "Contacter les ventes",
    trialNote: "Essai de {days} jours · {credits} crédits JURIA · {users} utilisateurs maximum · sans carte",
    loadError: "Les offres n'ont pas pu être chargées. Actualisez la page.",
    ctaStart: "Commencer avec JURE",
    ctaTalk: "Parler à l'équipe",
    features: {
      "workspace.cases": "Dossiers",
      "workspace.clients": "Clients",
      "workspace.tasks": "Tâches et échéances",
      "workspace.calendar": "Agenda",
      "workspace.documents": "Bibliothèque documentaire",
      "workspace.notifications": "Notifications",
      "workspace.basic_finance": "Finance du cabinet",
      "workspace.team": "Espace d'équipe",
      "workspace.rbac": "Rôles et permissions",
      "workspace.advanced_finance": "Factures et paiements",
      "workspace.advanced_reporting": "Rapports avancés",
      "juria.chat": "Questions juridiques JURIA",
      "juria.research": "Recherche juridique",
      "juria.drafting": "Rédaction juridique",
      "enterprise.custom": "Périmètre sur mesure",
    },
  },
  ar: {
    titleA: "تسعير ينمو مع",
    titleB: "ممارستك.",
    note: "اختر ستارتر أو برو أو بيزنس. جوريا مشمولة. الأسعار مطابقة لخطط الاشتراك عند التسجيل — درهم مغربي دون الضريبة.",
    monthly: "شهري",
    annual: "سنوي",
    annualHint: "يُدفع مرة في السنة",
    perMonth: "/ شهر",
    perYear: "/ سنة",
    exclVat: "درهم مغربي دون الضريبة",
    users: "مستخدمون",
    storage: "تخزين",
    credits: "أرصدة جوريا / شهر",
    recommended: "موصى به",
    enterprisePrice: "حسب عرض السعر",
    enterpriseCta: "التواصل مع المبيعات",
    trialNote: "تجربة {days} يومًا · {credits} رصيد جوريا · حتى {users} مستخدمين · دون بطاقة",
    loadError: "تعذر تحميل الخطط. حدّث الصفحة ثم أعد المحاولة.",
    ctaStart: "ابدأ مع JURE",
    ctaTalk: "تحدث إلى الفريق",
    features: {
      "workspace.cases": "الملفات والقضايا",
      "workspace.clients": "العملاء",
      "workspace.tasks": "المهام والآجال",
      "workspace.calendar": "المفكرة",
      "workspace.documents": "مكتبة المستندات",
      "workspace.notifications": "الإشعارات",
      "workspace.basic_finance": "مالية المكتب",
      "workspace.team": "مساحة الفريق",
      "workspace.rbac": "الأدوار والصلاحيات",
      "workspace.advanced_finance": "الفواتير والمدفوعات",
      "workspace.advanced_reporting": "تقارير متقدمة",
      "juria.chat": "أسئلة جوريا القانونية",
      "juria.research": "البحث القانوني",
      "juria.drafting": "الصياغة القانونية",
      "enterprise.custom": "نطاق مخصص",
    },
  },
};

const formatAmount = (value: string | null, currency: string) => {
  if (!value) return "";
  const amount = Number(value);
  if (Number.isNaN(amount)) return value;
  return (
    new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(amount) +
    (currency === "MAD" ? "" : ` ${currency}`)
  );
};

const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
    template,
  );

const Pricing: React.FC = () => {
  const { lang, dir, path } = useMarketingLang();
  const t = STRINGS[lang];
  const jsonLd = [organizationJsonLd(lang), webSiteJsonLd(lang)];
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [trial, setTrial] = useState<TrialPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPublicPlans()
      .then((data) => {
        if (cancelled) return;
        setPlans(data.plans);
        setTrial(data.trial);
        setLoadError(false);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selfServe = useMemo(
    () => plans.filter((plan) => plan.is_self_serve).sort((a, b) => a.display_order - b.display_order),
    [plans],
  );
  const enterprise = useMemo(() => plans.find((plan) => !plan.is_self_serve) ?? null, [plans]);

  const priceOf = (plan: PublicPlan) => (cycle === "annual" ? plan.annual_price : plan.monthly_price);

  const featureLabel = (code: string) => t.features[code] || code;

  return (
    <MarketingShell lang={lang} onLangChange={() => {}} dir={dir} activeNav="pricing">
      <RouteSeo routeKey="pricing" lang={lang} jsonLd={jsonLd} />
      <div className="features-deck pricing-deck">
        <div className="features-orbs" aria-hidden>
          <span className="features-orb features-orb--a" />
          <span className="features-orb features-orb--b" />
          <span className="features-orb features-orb--c" />
          <span className="features-orb features-orb--d" />
        </div>

        <section className="features-hero">
          <div className="features-deck__inner">
            <h1 className="features-hero__title pricing-hero__title">
              {t.titleA} <em>{t.titleB}</em>
            </h1>
            <p className="features-hero__lead">{t.note}</p>
          </div>
        </section>

        <section className="features-block">
          <div className="features-deck__inner pricing-plans-inner">
            <Reveal>
              <div className="pricing-cycle" role="radiogroup" aria-label={t.monthly}>
                {(["monthly", "annual"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={cycle === value}
                    className={cn("pricing-cycle__btn", cycle === value && "is-active")}
                    onClick={() => setCycle(value)}
                  >
                    {value === "monthly" ? t.monthly : t.annual}
                  </button>
                ))}
              </div>
              {cycle === "annual" ? <p className="pricing-cycle__hint">{t.annualHint}</p> : null}
            </Reveal>

            {loading ? (
              <div className="pricing-plans__status" aria-live="polite">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : null}

            {loadError ? (
              <p className="pricing-plans__error" role="alert">
                {t.loadError}
              </p>
            ) : null}

            {!loading && !loadError ? (
              <Reveal delay={0.05}>
                <div className="pricing-plans">
                  {selfServe.map((plan) => {
                    const amount = priceOf(plan);
                    return (
                      <article
                        key={plan.code}
                        className={cn(
                          "about-panel about-panel--mist pricing-plan",
                          plan.is_recommended && "pricing-plan--recommended",
                        )}
                      >
                        {plan.is_recommended ? (
                          <span className="pricing-plan__badge">{t.recommended}</span>
                        ) : null}
                        <h2 className="pricing-plan__name">{plan.name}</h2>
                        <p className="pricing-plan__desc">{plan.description}</p>
                        <p className="pricing-plan__price">
                          {formatAmount(amount, plan.currency)}
                          <span>{cycle === "annual" ? t.perYear : t.perMonth}</span>
                        </p>
                        <p className="pricing-plan__vat">{t.exclVat}</p>
                        <ul className="pricing-plan__limits">
                          <li>
                            <Check className="h-4 w-4 shrink-0" />
                            <span>
                              {plan.maximum_users} {t.users}
                            </span>
                          </li>
                          <li>
                            <Check className="h-4 w-4 shrink-0" />
                            <span>
                              {plan.storage_gb} GB {t.storage}
                            </span>
                          </li>
                          <li>
                            <Check className="h-4 w-4 shrink-0" />
                            <span>
                              {plan.monthly_juria_credits} {t.credits}
                            </span>
                          </li>
                        </ul>
                        <ul className="pricing-plan__features">
                          {plan.features.map((feature) => (
                            <li key={feature}>
                              <Check className="h-3.5 w-3.5 shrink-0" />
                              <span>{featureLabel(feature)}</span>
                            </li>
                          ))}
                        </ul>
                        <Link
                          to="/signup"
                          className="features-btn features-btn--dark pricing-plan__cta"
                          onClick={() =>
                            track(MarketingEvents.SignupCta, {
                              source: "pricing",
                              lang,
                              plan: plan.code,
                              cycle,
                            })
                          }
                        >
                          {t.ctaStart}
                          <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
                        </Link>
                      </article>
                    );
                  })}
                </div>
              </Reveal>
            ) : null}

            {!loading && !loadError && enterprise ? (
              <Reveal delay={0.08}>
                <article className="about-panel about-panel--mist pricing-enterprise">
                  <div>
                    <h2 className="pricing-plan__name">{enterprise.name}</h2>
                    <p className="pricing-plan__desc">{enterprise.description}</p>
                    <p className="pricing-enterprise__price">{t.enterprisePrice}</p>
                  </div>
                  <Link
                    to={path("contact")}
                    className="features-btn features-btn--ghost"
                    onClick={() => track(MarketingEvents.ContactCta, { source: "pricing", lang })}
                  >
                    {t.enterpriseCta}
                  </Link>
                </article>
              </Reveal>
            ) : null}

            {!loading && !loadError && trial ? (
              <p className="pricing-trial">
                {fill(t.trialNote, {
                  days: trial.days,
                  credits: trial.credits,
                  users: trial.max_users,
                })}
              </p>
            ) : null}

            {!loading && !loadError ? (
              <div className="pricing-included__actions pricing-plans__actions">
                <Link
                  to="/signup"
                  className="features-btn features-btn--dark"
                  onClick={() => track(MarketingEvents.SignupCta, { source: "pricing-footer", lang })}
                >
                  {t.ctaStart}
                  <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
                </Link>
                <Link
                  to={path("contact")}
                  className="features-btn features-btn--ghost"
                  onClick={() => track(MarketingEvents.ContactCta, { source: "pricing-footer", lang })}
                >
                  {t.ctaTalk}
                </Link>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </MarketingShell>
  );
};

export default Pricing;
