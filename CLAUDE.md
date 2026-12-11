# TAG IT dashboard (tagit-dashboard)

One repository for the three web apps: `apps/verify` is the tap page (verify.tagit.network), `apps/business` is the brand app (pro.tagit.network) and `apps/admin` is the staff console. Shared code is in `packages/`. Notes on Turborepo are in `AGENTS.md`.

This repository is public. Keep secrets, customer names and prices out of this file, the code and pull requests.

## Company strategy and rules (Strategy on a Page v1.1, approved 2026-11-30)

The same section sits in the rules file of every active repo. The source is the Notion project STR-RESET-001. If this section and Notion disagree, Notion wins and this section needs a pull request.

### The job we build for

- Problem: after the sale, the brand loses sight of the item and the customer.
- Now: a digital ID for every item. One tap opens that item's page on the brand's own site: start a return, check warranty, book a repair or shop again.
- Customer: brands selling $100+ items that already handle returns, warranty or repairs, on any sales platform. Shopify is the first connection, not a requirement.
- Next: resale from the same page.
- Later: the same record readable by AI agents and connected devices.
- Cryptography and anti-counterfeiting are the built-in bonus, never the headline.

### Not now

- Device integrations, our own marketplace, agents as a product.

### Claims never to make

In page copy, interface text, documentation and API descriptions:

- A valid tag proves the whole product is genuine. Say the tag proves itself, never that the product does.
- Ownership transfer moves the warranty automatically. Warranty transfer follows each brand's own policy.
- Item identity for agents is unique to TAG IT.
- NFC guarantees a marketplace reimbursement.

Promises and facts (Artem, 2026-12-01):

- Promise the future with confidence, and never lie about today. A promise says what the product will do. A fact says what it does or has done, and it has to be true.
- Sales: say it plainly. The tap brings customers back to the brand's site, and that will increase sales. Do not invent a number or a result: a figure needs a pilot or a named outside source behind it.
- RFID: promise it as where the product is going, one tag read at a distance before the sale and tapped by phone after it. Do not say it works today until it does.

Always:

- Text for brands and shoppers is plain English, with no chain, token or protocol terms.

### Security rules for code

- Auto mode is OFF for code that changes what a security-scoped action does: contracts, deploy scripts, chain config, the private registry, and any logic that touches custody, transfers, keys or tag binding. Display-only changes on those screens (layout, colours, text, which button is primary, links between pages) may run in auto mode when no API call, role check, confirm step or action changes, and the pull request shows that the diff over the action code is empty (Artem, 2026-12-11).
- A task marked Security = Required gets its STRIDE before any code. A task marked Blocked is never passed.
- Default deny for every action a tap can trigger.
- Blocked until SEC-RESET-002 is signed off: storing consent or any contact detail, connecting a real store with real customer orders, any agent action that changes state, and any change to ownership claim or transfer.
- Nothing is sent, published, merged or deployed without Artem's explicit yes.
