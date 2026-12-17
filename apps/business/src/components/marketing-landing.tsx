"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, Menu, X } from "lucide-react";

import { DEMO_PLANS, type DemoPlan } from "@/lib/demo-plans";
import { DemoForm } from "./landing/demo-form";
import { ProductPreview } from "./landing/product-preview";
import workshop from "./landing/journey-01-birth.webp";
import packed from "./landing/journey-02-transit.webp";
import tap from "./landing/journey-03-purchase.webp";
import tags from "./landing/value-tags.webp";
import wordmark from "./landing/wordmark.svg";
import s from "./marketing-landing.module.css";

const steps = [
  {
    image: workshop,
    alt: "A leather worker fitting a tag inside a bag",
    title: "Tag each item",
    body: "Sew in a label or attach a small NFC tag. It uses the same contactless technology as tap to pay.",
  },
  {
    image: packed,
    alt: "The finished bag ready to ship",
    title: "Link your store",
    body: "Link the tag to the item’s digital ID in TAG IT Business. Choose the services to show on its page.",
  },
  {
    image: tap,
    alt: "A customer tapping a phone against the bag",
    title: "Tap for service",
    body: (
      <>
        <strong>No app needed.</strong> A tap opens service options in the browser.
      </>
    ),
    note: (
      <>
        <strong>Already have an app?</strong> We can integrate our SDK for theft reporting, recall
        alerts and resale listings.
      </>
    ),
  },
];

const features = [
  [
    "Returns",
    "Send customers straight to your return process with the item already identified. Your store sets the return window and eligibility rules.",
  ],
  [
    "Warranty and repair",
    "Show coverage terms for the item and direct customers to the right repair team. Your brand decides what’s covered.",
  ],
  [
    "Care and repeat orders",
    "Give customers the right care guide for their item and a link back to your store for refills, accessories or another purchase.",
  ],
];

const plans = {
  Pilot: {
    price: "$500",
    intro: "Test TAG IT with one collection.",
    items: ["Brand dashboard", "A page for each tagged item", "Links to your service options"],
    cta: "Discuss a pilot",
  },
  Growth: {
    price: "$2,000",
    intro: "Roll out across product lines.",
    items: ["All Pilot features", "Service options by product line", "Store integration planning"],
    cta: "Discuss Growth",
  },
  Enterprise: {
    price: "Custom",
    intro: "Connect multiple stores or regions.",
    items: ["Volume-based quote", "Custom store connections", "Tailored support options"],
    cta: "Talk to sales",
  },
} satisfies Record<DemoPlan, { price: string; intro: string; items: string[]; cta: string }>;

function Brand() {
  return (
    <a className={s.brand} href="#top" aria-label="TAG IT Business home">
      <Image src="/tagit_logo.png" alt="" width={44} height={44} sizes="88px" priority />
      <Image src={wordmark} alt="" width={94} height={28} unoptimized />
      <span>Business</span>
    </a>
  );
}

function Header() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    }
    // Tapping a button in Safari does not necessarily put focus on it.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        menu.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <header
      ref={header}
      className={s.header}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) setOpen(false);
      }}
    >
      <div className={s.wrap}>
        <Brand />
        <button
          type="button"
          className={s.menu}
          ref={menu}
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-controls="business-nav"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="business-nav" aria-label="Main" className={open ? s.open : undefined}>
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <a href="#get-started" className={s.mobileDemo}>
            Request a demo
          </a>
        </nav>
        <div className={s.account}>
          <a href="/signin">Sign in</a>
          <a href="#get-started" className={s.primary}>
            Request a demo
          </a>
        </div>
      </div>
    </header>
  );
}

export function MarketingLanding() {
  const [plan, setPlan] = useState("");
  return (
    <div className={s.landing} id="top">
      <Header />
      <main>
        <div className={`${s.wrap} ${s.hero}`}>
          <div className={s.pitch}>
            <h1>
              One tap back <span>to your brand.</span>
            </h1>
            <p>
              Customers tap a product tag with their phone to check a warranty, request a repair or
              start a return on your site.
            </p>
            <div className={s.actions}>
              <a className={s.primary} href="#get-started">
                Request a demo <ArrowRight aria-hidden="true" />
              </a>
              <a className={s.secondary} href="#pricing">
                View pricing <ArrowDown aria-hidden="true" />
              </a>
            </div>
          </div>
          <ProductPreview />
        </div>

        <section id="how" className={s.band}>
          <div className={s.wrap}>
            <h2>How it works</h2>
            <ol className={s.steps}>
              {steps.map(({ title, body, note, image, alt }) => (
                <li key={title}>
                  <Image alt={alt} src={image} sizes="(max-width: 760px) 95vw, 410px" />
                  <h3>{title}</h3>
                  <p>{body}</p>
                  {note && <p>{note}</p>}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="features" className={`${s.wrap} ${s.features}`}>
          <div>
            <h2>After the sale</h2>
            <p className={s.lead}>
              Choose what customers can do when they tap. They can check the tag for free on every
              plan.
            </p>
            {features.map(([title, text]) => (
              <details key={title}>
                <summary>
                  {title}
                  <ChevronDown size={20} aria-hidden="true" />
                </summary>
                <p>{text}</p>
              </details>
            ))}
          </div>
          <Image
            src={tags}
            sizes="(max-width: 760px) 90vw, 500px"
            alt="NFC labels, hang tags and stickers on a bag, sweater, bottles and packaging"
          />
        </section>

        <section className={s.band} id="pricing">
          <div className={s.wrap}>
            <h2>Business plans</h2>
            <p className={s.lead}>
              Estimated monthly fees for TAG IT Business. Tag and per-item costs depend on volume.
            </p>
            <div className={s.plans}>
              {DEMO_PLANS.map((name) => {
                const tier = plans[name];
                return (
                  <article key={name} className={name === "Growth" ? s.growth : undefined}>
                    <h3>{name}</h3>
                    <p className={s.price}>
                      {tier.price}
                      {tier.price !== "Custom" && <span> / month</span>}
                    </p>
                    <p>{tier.intro}</p>
                    <ul>
                      {tier.items.map((item) => (
                        <li key={item}>
                          <Check aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                    <a className={s.secondary} href="#get-started" onClick={() => setPlan(name)}>
                      {tier.cta} <ArrowRight aria-hidden="true" />
                    </a>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="get-started" className={`${s.wrap} ${s.demo}`}>
          <div>
            <h2>Request a demo</h2>
            <p className={s.lead}>
              We’ll show you how to tag a product, set up its page and connect it to your store.
            </p>
            <p>
              Already a customer? <a href="/signin">Sign in</a>
            </p>
          </div>
          <DemoForm plan={plan} onPlanChange={setPlan} />
        </section>
      </main>
      <footer className={s.footer}>
        <div className={s.wrap}>
          <Brand />
          <a href="https://www.tagit.network/">
            TAG IT Network <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
}
