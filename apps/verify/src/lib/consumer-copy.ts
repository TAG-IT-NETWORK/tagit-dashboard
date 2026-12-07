/**
 * Every word a shopper reads on this host (TAP-T08). One file, so the words can
 * be reviewed, tested and later translated in one place.
 *
 * The 12 tap states and the phrases marked "copy deck" are the approved text
 * from PRD-TAP-001 §2.2 and §8 — change them there first. One word per thing:
 * tag (not chip or NFC), check (not verify or scan), record (not token or
 * twin), owner (not wallet or holder), brand (not issuer), authentic (the
 * verdict word).
 *
 * Client-safe: plain data, no imports.
 */

export type Tone = "ok" | "warn" | "bad" | "neutral";

/** The 12 situations a tap can end in (PRD-TAP-001 §2.2, "States and words"). */
export type TapStateKey =
  | "newForSale"
  | "newNotForSale"
  | "owned"
  | "notReleased"
  | "reported"
  | "retired"
  | "checkFailed"
  | "linkUsed"
  | "noProduct"
  | "ourSide"
  | "linkIncomplete"
  | "privateItem";

export interface StateCopy {
  tone: Tone;
  headline: string;
  line: string;
}

export const TAP_STATES: Record<TapStateKey, StateCopy> = {
  newForSale: {
    tone: "ok",
    headline: "Authentic",
    line: "Checked just now with the brand's record",
  },
  newNotForSale: {
    tone: "ok",
    headline: "Authentic",
    line: "Checked just now with the brand's record",
  },
  owned: {
    tone: "ok",
    headline: "Authentic",
    line: "This item has a registered owner",
  },
  notReleased: {
    tone: "warn",
    headline: "Not released for sale yet",
    line: "The tag is real, but the brand has not released this item",
  },
  reported: {
    tone: "bad",
    headline: "Reported lost or stolen",
    line: "Please don't buy this item",
  },
  retired: {
    tone: "neutral",
    headline: "Retired",
    line: "This item was recycled and its record is closed",
  },
  checkFailed: {
    tone: "bad",
    headline: "We couldn't verify this tag",
    line: "It didn't pass our check, so we can't confirm this product is authentic",
  },
  linkUsed: {
    tone: "warn",
    headline: "This check has expired",
    line: "Each tap makes a one-time link, and this one was already used",
  },
  noProduct: {
    tone: "warn",
    headline: "Tag not linked to a product",
    line: "This is a real TAG IT tag, but no product is registered to it yet",
  },
  ourSide: {
    tone: "warn",
    headline: "We couldn't finish the check",
    line: "Something went wrong on our side. Your product may be fine",
  },
  linkIncomplete: {
    tone: "warn",
    headline: "This link is incomplete",
    line: "Tap the tag again to get a fresh link",
  },
  privateItem: {
    tone: "ok",
    headline: "Authentic",
    line: "The owner keeps this item's details private",
  },
};

/**
 * What a tap result comes to, in one of six words (SEC-RESET-001 §3, "return
 * distinct states"; PRD-RESET-001 §5 names the first four). The twelve states
 * above keep their own words. This groups them, so that code which must treat
 * "no answer" differently from "a bad answer" asks one question in one place.
 *
 *   verified       the tag passed and the record is in good standing
 *   failed         the tag did not pass the check
 *   unknown        no check could be made: our side failed, or the link has parts missing
 *   stale          the answer is an old one: the link was already used
 *   conflicting    the tag passed, but the record says the item should not be in use
 *   notApplicable  the tag is real, but there is no released product to speak of
 *
 * Missing information is never "failed": a check that could not be made is
 * "unknown", and a tag with no product is "notApplicable".
 */
export type ResultKind =
  | "verified"
  | "failed"
  | "unknown"
  | "stale"
  | "conflicting"
  | "notApplicable";

export const TAP_RESULT_KIND: Record<TapStateKey, ResultKind> = {
  newForSale: "verified",
  newNotForSale: "verified",
  owned: "verified",
  privateItem: "verified",
  checkFailed: "failed",
  ourSide: "unknown",
  linkIncomplete: "unknown",
  linkUsed: "stale",
  reported: "conflicting",
  retired: "conflicting",
  notReleased: "notApplicable",
  noProduct: "notApplicable",
};

/**
 * True when the tap left the shopper without an answer about the item: the
 * tag did not pass, no check could be made, or the check is an old one. Those
 * are the screens that offer another way to get service.
 */
export function tapGaveNoAnswer(state: TapStateKey): boolean {
  const kind = TAP_RESULT_KIND[state];
  return kind === "failed" || kind === "unknown" || kind === "stale";
}

/**
 * The record page (/asset/…) is opened from a link, not from a tap, so it can
 * say what the brand's record says — never that the product in someone's hand
 * was checked. These lines replace the tap lines there.
 */
export type RecordStateKey =
  | "registered"
  | "notReleased"
  | "reported"
  | "retired"
  | "privateItem"
  | "noRecord"
  | "notLoaded"
  | "notANumber";

export const RECORD_STATES: Record<RecordStateKey, StateCopy> = {
  registered: {
    tone: "neutral",
    headline: "Registered product",
    line: "This is the brand's record for this item. To check the product in your hand, tap its tag",
  },
  notReleased: {
    tone: "warn",
    headline: "Not released for sale yet",
    line: "The brand has registered this item but has not released it",
  },
  reported: {
    tone: "bad",
    headline: TAP_STATES.reported.headline,
    line: TAP_STATES.reported.line,
  },
  retired: {
    tone: "neutral",
    headline: TAP_STATES.retired.headline,
    line: TAP_STATES.retired.line,
  },
  privateItem: {
    tone: "neutral",
    headline: "Private item",
    line: "The owner keeps this item's details private. To check the product in your hand, tap its tag",
  },
  noRecord: {
    tone: "neutral",
    headline: "No record with this number",
    line: "No product is registered under this number",
  },
  notLoaded: {
    tone: "warn",
    headline: "We couldn't load this record",
    line: "Something went wrong on our side. Please try again",
  },
  notANumber: {
    tone: "warn",
    headline: TAP_STATES.linkIncomplete.headline,
    line: "A record number is a whole number, like 58",
  },
};

/** "Subject" or "Subject (record 58)". */
function withRecord(subject: string, record?: string): string {
  return record ? `${subject} (record ${record})` : subject;
}

export const COPY = {
  /** Shown in the header of every page. */
  pageLabel: "Product check",

  /** Copy deck: the frame shown while a tap is checked. */
  checking: {
    title: "Checking your product…",
    usual: "This usually takes a second or two.",
    slow: "Still checking. This can take a few seconds.",
    steps: ["Reading the tag", "Confirming it's authentic", "Finding the product record"],
    retry: "Try again",
    reassurance: "No app and no sign-in needed to check a product.",
    opening: "Opening the product page",
  },

  /** Copy deck: status chips. */
  chips: {
    isNew: "New",
    forSale: "For sale",
    owned: "Owned",
    notReleased: "Not released yet",
    reported: "Reported",
    retired: "Retired",
  },

  product: {
    fallbackName: "This product",
    madeIn: (place: string) => `Made in ${place}`,
    photoAlt: (name: string) => `Photo of ${name}`,
    /** Names for assistive technology: the product block and its status chips. */
    sectionLabel: "Product",
    statusLabel: "Status",
  },

  /** What each state adds under the product. */
  status: {
    newTitle: "New. No one has registered it yet.",
    secondHandTitle: "Buying it second-hand?",
    /** Copy deck. */
    secondHandBody:
      "Ask the seller to transfer it to you in the TAG IT app. Only the real owner can do that.",
    notReleasedTip: "If someone is selling it, ask the brand before you buy.",
    noProductTip: "If you bought this product, ask the seller or the brand about it.",
    tagIsRealNote: "The tag is real. The warning is about this item.",
    detailsNotConfirmed:
      "We couldn't confirm these product details against the brand's record, so treat them with care.",
    /** The check finished, but the product's details did not load. */
    detailsUnavailable:
      "We couldn't load this product's details just now. The result above still stands.",
    /** Under a warning about an item whose owner keeps its details private: the same words. */
    detailsPrivate: `${TAP_STATES.privateItem.line}.`,
    noRecordNote:
      "A missing record is not a warning about a product. It only means this number was never registered.",
  },

  actions: {
    tryAgain: "Try again",
    reportProblem: "Report a problem",
    reportSighting: "Report where you saw it",
    backHome: "Check another product",
  },

  reported: {
    meaningTitle: "What this means",
    meaning: [
      "This item was reported lost or stolen.",
      "The report is under review. This warning stays until it is closed.",
    ],
    doTitle: "What to do",
    steps: [
      "Don't buy it or accept it as payment.",
      "If someone offered it to you, tell us where you saw it. It helps the owner get it back.",
    ],
  },

  checkFailed: {
    doTitle: "What to do",
    steps: [
      {
        title: "Tap the tag again",
        body: "Hold the top of your phone on the tag for a second.",
      },
      {
        title: "Same result twice?",
        body: "Treat the product as unverified. A copied or damaged tag fails this check.",
      },
      {
        title: "Tell the seller or the brand",
        body: "An honest seller will want to know, and so will we.",
      },
    ],
    why: "Every authentic tag makes a new secret code on each tap. This one didn't pass.",
  },

  linkUsed: {
    againTitle: "Tap the tag again",
    againBody: "Hold the top of your phone on the tag to get a fresh check.",
    whyTitle: "Why links expire",
    why: [
      "A copied link, a screenshot or a forwarded message can't pass as a real check.",
      "Only a new tap on the real tag counts. It takes a second.",
    ],
  },

  /**
   * The same phone opened its check again within the ten minutes it may
   * (TAP-T10, decision D6). The result is shown once more and says it is an
   * earlier check: nothing on such a page may read as checked just now.
   */
  repeat: {
    /** Takes the place of "Checked just now with the brand's record". */
    line: "Checked with the brand's record",
    /** Whole minutes since the check was first opened. */
    note: (minutes: number) =>
      minutes < 1
        ? "You checked this a moment ago. Tap the tag again for a fresh check."
        : minutes === 1
          ? "You checked this 1 minute ago. Tap the tag again for a fresh check."
          : `You checked this ${minutes} minutes ago. Tap the tag again for a fresh check.`,
  },

  linkIncomplete: {
    tip: "Hold the top of your phone on the tag for a second.",
  },

  ourSide: {
    tip: "If it keeps happening, wait a minute and tap the tag again.",
  },

  /**
   * The browser tab's name and what a shared link shows as its preview, for
   * every route a tap can open (/sun, /01/…, /tag/…). Without it those pages
   * inherit the site's default description, which names the network.
   */
  linkPreview: {
    title: "Product check | TAG IT Verify",
    description: "Tap the tag on a product to check it with the brand's record.",
  },

  /**
   * After the sale, on a verified result (RESET-13, RESET-20). A button shows
   * only for what the brand has an address for; each opens the brand's own
   * site. `direct` always shows: the brand's normal way is never taken away.
   */
  afterSale: {
    title: "Need something for this product?",
    buttons: {
      return: "Start a return",
      warranty: "Check warranty",
      repair: "Book a repair",
      shop: "Shop again",
    },
    opens: "These open the brand's own site.",
    /** A button was pressed and could not be followed. The tap itself is fine. */
    later: "That didn't open just now. Try again in a moment, or ask the brand directly.",
    direct: "For a return, warranty help or a repair you can always ask the brand directly.",
  },

  /**
   * Another way to get service (RESET-14; PRD-RESET-001 §7: "A failed or
   * missing tap offers another way to get service. A lost tag does not remove
   * return or warranty rights"). Shown whenever the tap gave no answer.
   */
  otherWay: {
    title: "Need a return, warranty help or a repair?",
    body: "You can still ask the brand directly, the way you normally would. A tag we couldn't check doesn't change your rights with the brand.",
  },

  about: {
    title: "About this product",
    facts: {
      brand: "Brand",
      model: "Model",
      size: "Size",
      madeIn: "Made in",
      code: "Product code",
      batch: "Batch",
      madeOn: "Made on",
      bestBefore: "Best before",
      useWithin: "Use within",
      /**
       * The date the record carries is the day the item last changed (tag
       * attached, released, bought, reported, retired or handed to a new
       * owner), not the day it was first registered.
       */
      updated: "Last updated",
    },
    /** "12 months of opening", after the "Use within" label. */
    useWithinValue: (months: number) =>
      months === 1 ? "1 month of opening" : `${months} months of opening`,
    /** The brand's own longer texts (TAP-T09). Shown as plain text. */
    howToUse: "How to use",
    warnings: "Warnings",
    ingredients: "Ingredients",
  },

  /** Copy deck: the three trust points. */
  trust: {
    title: "How we know it's authentic",
    points: [
      {
        title: "The tag proves itself",
        body: "Each tap makes a one-time code that only this tag can produce. A copy fails.",
      },
      {
        title: "The brand registered this exact item",
        body: "It was recorded when it was made.",
        bodyWithBrand: (brand: string) => `${brand} recorded it when it was made.`,
      },
      {
        title: "The record can't be quietly changed",
        body: "It is kept on a public ledger that anyone can inspect.",
      },
    ],
  },

  /**
   * The same three ideas for pages where nothing was confirmed (a failed or
   * expired check, the record page): how a check works in general, without
   * saying that this item passed one.
   */
  howItWorks: {
    title: "How the check works",
    points: [
      {
        title: "Every tag proves itself",
        body: "Each tap makes a one-time code that only the real tag can produce. A copy fails.",
      },
      {
        title: "Brands register each item",
        body: "The check compares the tag with the brand's record of that exact item.",
      },
      {
        title: "Records can't be quietly changed",
        body: "They are kept on a public ledger that anyone can inspect.",
      },
    ],
  },

  reviews: {
    title: "Owner reviews",
    none: "No reviews yet.",
    count: (n: number) => `${n} verified owner ${n === 1 ? "review" : "reviews"}`,
    starsLabel: (value: number) => `${value.toFixed(1)} out of 5 stars`,
    onlyOwners:
      "Only people who own this product can review it, so every review is from a real buyer.",
    verifiedOwner: "Verified owner",
    /** Inside the reviews row, while the reviews are on their way. */
    loadingList: "Loading the reviews…",
    /** Inside the reviews row, when they could not be read. Not "no reviews": we do not know. */
    unavailable: "We couldn't load the reviews right now.",
    write: "Own it? Write a review",
    loading: "Opening the review form…",
    formTitle: (name: string) => `Review ${name}`,
    close: "Close",
    preparing: "Getting things ready…",
    signInBody:
      "Sign in with the email you used when you bought this item. Only its registered owner can review it.",
    signIn: "Sign in to review",
    starsGroup: "Your rating",
    starOption: (n: number) => `${n} ${n === 1 ? "star" : "stars"}`,
    placeholder: "Optional: a few words for other buyers (500 characters at most)",
    ownerNote: "We confirm you are the registered owner when you send your review.",
    sending: "Sending…",
    send: (n: number) => `Send ${n}-star review`,
    pickStars: "Choose a star rating",
    notOwner:
      "Only the registered owner of this item can review it. If you just bought it, finish registering it first.",
    failed: "We couldn't save your review. Please try again.",
    thanks: "Thank you. Your review is saved.",
  },

  history: {
    title: "Product history",
    loading: "Loading the product history…",
    unavailable: "We couldn't load the history right now. This says nothing about the item itself.",
    empty: "No history has been recorded for this item yet.",
    made: "Made and registered",
    madeBy: (brand: string) => `Made and registered by ${brand}`,
    tagAttached: "Tag attached",
    released: "Released for sale",
    bought: "Bought and registered to its owner",
    resold: "Sold to a new owner",
    reported: "Reported lost or stolen",
    reportClosed: "Report closed",
    retired: "Retired",
    updated: "Record updated",
  },

  help: {
    title: "Need help?",
    reportProblem: "Report a problem",
  },

  /**
   * Subject lines of the emails "Report a problem" opens, so support can see
   * what a message is about. The record number is added when the page has one.
   */
  mail: {
    tapHelp: (record?: string) => withRecord("Help with a product check", record),
    recordHelp: (record?: string) => withRecord("Help with a product record", record),
    sighting: (record?: string) => withRecord("I saw a reported product", record),
    checkFailed: "A product check did not pass",
    paymentNotFinished: (record?: string) =>
      withRecord("A demo payment was sent but the purchase did not finish", record),
  },

  /** Copy deck: the closed drawer at the bottom. */
  technical: {
    title: "Technical details",
    recordNumber: "Record number",
    timesChecked: "Times this tag was checked",
    network: "Network",
    networkValue: "Base Sepolia (test network)",
    tagId: "Tag ID",
    recordState: "Record state",
    /** Same date as about.facts.updated, with the time. */
    updated: "Last updated",
    productDetails: "Product details",
    detailsMatch: "Match the brand's public record",
    detailsPending: "Not on the public record yet",
    detailsMismatch: "Do not match the brand's public record",
    detailsUpdating: "A newer version is still being recorded",
    productNumber: "Product number (GTIN)",
    serial: "Serial number",
    recordFingerprint: "Record fingerprint",
    viewPublicRecord: "View the public record",
    recordPage: "Open this product's record page",
    machinePassport: "Machine-readable product passport",
  },

  /** Copy deck: on every page. */
  honestStatus:
    "Pilot version. Records are kept on a public test network, and the system has not completed an external security audit.",
  footerBrand: "TAG IT Network",

  /**
   * On every page a tap opens: what is written down about a tap, in one short
   * paragraph (TAP-T18). It must stay TRUE to what tagit-services stores
   * (src/insights: item, time, country, region, city, phone type, browser, a
   * monthly per-brand code; no IP address, no name; deleted after 12 months).
   * Change the storage and this text together.
   */
  privacy: {
    title: "What we keep when you tap",
    body: "Each tap is counted for the brand: which item, when, your country, region and city, your phone type and browser, and a code that tells one phone from another for a month. The record holds no IP address and nothing that names you, and it is deleted after 12 months.",
  },

  /** Copy deck: buying. The sheet lists the ways to pay the server offers (TAP-T13). */
  buy: {
    button: (price: string) => `Buy now · ${price}`,
    buttonNoPrice: "Buy now",
    /** "Pay by card, PayPal or crypto wallet": built by methodsLine() from what is offered. */
    payBy: "Pay by",
    or: "or",
    methodNames: { card: "card", paypal: "PayPal", crypto: "crypto wallet" },
    sheetTitle: "How would you like to pay?",
    sheetRows: {
      card: { title: "Card", line: "Visa, Mastercard, Amex or Apple Pay" },
      paypal: { title: "PayPal", line: "Pay with your PayPal account" },
      crypto: { title: "Crypto wallet", line: "Pay with USDC" },
    },
    sheetFooter: "Secure checkout. You become the registered owner as soon as your payment clears.",
    sheetClose: "Close",
    chooseAnother: "Choose another way to pay",
    /** A way to pay the server offers but this version of the page cannot take yet. */
    methodUnavailable: "That way to pay isn't available here yet. Choose another way to pay.",
    /** The server stopped offering a way to pay between the choice and the charge. */
    methodWithdrawn:
      "That way to pay is no longer offered for this item. You haven't been charged. Choose another way to pay.",
    signInNote: "You'll sign in with your email first.",
    demoNote: "Demo checkout. No real money is charged.",
    preparing: "Getting things ready…",
    paying: "Confirming your payment…",
    registering: "Registering you as the owner…",
    successTitle: "It's yours.",
    successBody: (name: string) => `${name} is now registered to you.`,
    viewRecord: "View the public record",
    paymentFailed:
      "Payment didn't go through. You haven't been charged. Try again or choose another way to pay.",
    noFunds:
      "There are no test funds in your demo account yet, so the payment didn't go through. You haven't been charged.",
    /** A closed note under that message: how to put test funds in the demo account. */
    addFundsTitle: "How to add test funds",
    addFundsBody:
      "This checkout is a demo. Your demo account needs test funds for the price, and a little more for the network fee. Get them free, then try again.",
    addFundsAccount: "Your demo account",
    addFundsLink: "Get free test funds",
    justSold: "Sorry, this item was just sold or taken off sale. You haven't been charged.",
    notReady: "Still getting things ready. Try again in a moment.",
    failed: "We couldn't finish the purchase. You haven't been charged. Try again.",
    /**
     * The same two failures when the demo payment had already been sent. They
     * must not say "you haven't been charged", and must not invite a second
     * payment.
     */
    justSoldAfterPayment:
      "This item was just sold or taken off sale, after your demo payment was sent. Please don't pay again. Report a problem and we'll put it right.",
    failedAfterPayment:
      "Your demo payment was sent, but we couldn't finish registering the item to you. Please don't pay again. Report a problem and we'll put it right.",

    /** Paying by card (TAP-T14): the step before the card page, and the way back from it. */
    card: {
      opening: "Opening the secure card page…",
      /** Under the button while the checkout is a demo: the card that works there. */
      demoCard:
        "Demo checkout: pay with the test card 4242 4242 4242 4242, any future date, any CVC.",
      unavailable:
        "Card payment isn't available right now. You haven't been charged. Try again or choose another way to pay.",
      cancelled: "You left the card page before paying. You haven't been charged.",
      confirming: "Confirming your payment…",
      receivedTitle: "Payment received.",
      registering: "Registering you as the owner…",
      /** Paid, and recorded only: the item was not put on the registry by this order. */
      recorded: (name: string) => `Your payment for ${name} was received.`,
      slow: "Your payment is taking longer than usual to confirm. Please don't pay again. Refresh this page in a minute, or report a problem.",
      problem:
        "Your payment was received, but we couldn't finish registering the item to you. Please don't pay again. Report a problem and we'll put it right.",
      expired: "This checkout ran out before a payment was made. You haven't been charged.",
      unknown:
        "We couldn't check this order just now. Please don't pay again. Refresh this page in a moment.",
    },
  },

  /** Read out while the record page loads. */
  recordLoading: "Loading the record…",

  home: {
    title: "Check a product",
    lead: "Hold your phone on the tag of a product and the result opens here.",
    lookupLabel: "Or look up a record by its number",
    placeholder: "For example 58",
    lookupButton: "Look up",
    notANumber: "Enter the record number as digits, like 58.",
  },
} as const;

/**
 * What to say when the last step of a purchase fails. `paid` is whether this
 * attempt had already sent its payment: only when it had not may the message
 * say "you haven't been charged", and only then does it invite another try.
 */
export function purchaseFailure(kind: "justSold" | "failed", paid: boolean): string {
  if (kind === "justSold") return paid ? COPY.buy.justSoldAfterPayment : COPY.buy.justSold;
  return paid ? COPY.buy.failedAfterPayment : COPY.buy.failed;
}

/** True for a failure that happened after the payment was sent. */
export function isFailureAfterPayment(message: string | null): boolean {
  return message === COPY.buy.justSoldAfterPayment || message === COPY.buy.failedAfterPayment;
}

/** Where "Report a problem" goes. Already the public contact on pro.tagit.network. */
export const SUPPORT_EMAIL = "info@tagit.network";

/** A mailto link with a subject line that tells support what it is about. */
export function supportMailto(subject: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}
