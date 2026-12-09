# Baanto Product Specification

## Product summary

**Baanto** is a Pakistan-first, free-only local giving platform. It helps people pass on useful items they no longer need to nearby people who can use them.

Baanto is not a marketplace, charity directory, courier, or payment app. No item may be sold, no money changes hands inside Baanto, and the platform does not promise delivery. Its job is to make giving and receiving simple, local, safe, and dignified.

**Working tagline:** _Free things, close by._

**Roman Urdu supporting line:** _Jo kaam ka nahi, kisi ke kaam aa sakta hai._

## Problem

Pakistanis regularly have usable furniture, clothing, books, appliances, baby items, and household goods that they no longer need. Today these items are disposed of, sold at a low value, sent through scattered WhatsApp or Facebook groups, or donated through informal networks with little visibility or follow-up.

People who need these items struggle to find what is available nearby, assess whether a listing is genuine, contact the giver safely, and arrange collection without being scammed or exposed.

Existing local options are fragmented, early-stage, or mix selling, donations, swapping, and free items. Baanto wins by staying focused: **everything listed is free, local, and intended for collection.**

## Vision and product principles

### Vision

Make it normal and easy for useful goods to move from one nearby household to another instead of becoming waste.

### Principles

1. **Free means free.** No sales, bidding, deposits, delivery advances, or hidden charges.
2. **Dignity over charity.** Users can give and request without being publicly labelled as donors or recipients.
3. **Local first.** A useful item nearby is better than a larger but impractical national feed.
4. **Safety by design.** Private addresses, in-product communication, clear reporting, and human moderation.
5. **Simple enough for WhatsApp users.** Fast posting, Roman Urdu and Urdu support, and minimal forms.
6. **Trust is the product.** Growth must not outrun moderation and local supply quality.

## Users

### Giver

A person, household, student, family, office, or small business with usable items to pass on.

Needs: quick posting, private home details until comfortable, choice of recipient, protection from no-shows and harassment, and proof that an item was collected.

### Claimer

A nearby person who needs or wants an available item.

Needs: relevant nearby items, a respectful way to request them, a clear acceptance outcome, safe collection coordination, and a way to report bad behaviour.

### Community partner

A housing society, university, employer, masjid or community group, NGO, or local reuse organisation running an approved local giving drive. This is a future distribution and trust channel, not an MVP requirement.

### Moderator

An internal operator who checks reports, suspicious activity, restricted items, and harmful messages.

## Launch scope

### Geography

Launch in one dense, manageable city cluster. Recommended first city: **Karachi**.

Begin with selected neighbourhoods or trusted communities, not all of Karachi. Potential launch areas include DHA and Clifton, Gulshan, PECHS, North Nazimabad, university networks, or participating housing societies. Expand only after proving local supply, collection success, and safe moderation.

### Permitted launch categories

- Furniture and home goods
- Clothing and shoes
- Books and study material
- Baby and children’s items
- Small appliances
- Electronics and accessories
- Kitchen items
- Sports and hobby items
- Pet supplies

### Prohibited at launch

- Cash, gift cards, vouchers, coupons, or anything exchangeable for money
- Delivery fees, deposits, advance payments, or “shipping only” listings
- Medicines, prescription products, medical devices requiring professional advice, and supplements
- Alcohol, tobacco, vapes, controlled substances, weapons, ammunition, or unsafe tools
- Animals and pet sales or rehoming in the first release
- Food in MVP, except through a separately reviewed future programme
- Counterfeit, stolen, recalled, dangerous, or adult items
- Personal data, official documents, SIM cards, or financial instruments

## MVP user journeys

### Browse and request

1. A visitor opens the app and selects a city and area or grants approximate location.
2. They browse available items by category, distance, and newest listings.
3. They open an item with photos, condition, rough area, collection window, and giver rules.
4. They create an account before submitting a request.
5. They tap **Request item**, choose a short template or write a brief message, and submit.
6. The giver sees a private request queue and accepts one claimant, declines, or keeps requests pending.
7. After acceptance, the two parties use in-app chat to arrange collection. Exact address and optional contact sharing stay under giver control.
8. The giver marks the item collected. The claimer confirms collection or reports a problem.

### Give an item

1. A signed-in user taps **Give something**.
2. They add one to six photos, title, category, condition, description, pickup area, availability, and collection notes.
3. Baanto checks prohibited content, blocks money-related language, and asks the giver to confirm the item is free and safe to pass on.
4. The listing publishes immediately for trusted users, or waits for review for a new or flagged user.
5. The giver receives request notifications and selects one recipient.
6. The item changes from `available` to `reserved`, then `collected` or back to `available` if collection fails.

### Report an issue

1. Any signed-in user taps **Report** from an item, request, or message.
2. They choose a reason and optionally describe the problem.
3. The report enters the moderation queue. High-risk reports can temporarily limit visibility or messaging.
4. A moderator records an outcome: no action, warning, content removal, listing removal, restriction, or suspension.

## MVP features

### Discovery

- City and neighbourhood selection
- Approximate nearby results without public home addresses
- Search by title and category
- Filters for category, condition, distance or area, newest, and available now
- Item cards with photo, title, condition, rough area, and posted time
- Detail page with gallery, description, availability, safety guidance, and report action

### Accounts

- Email/password and Google sign-in
- Phone verification before requests or new listings
- Optional profile photo and display name
- Profile area and city, never public full address
- Account status: `active`, `restricted`, `suspended`
- Account deletion and data export request path

### Items

- Create, edit, pause, re-publish, and delete items
- One physical item or set per listing and no price field
- Client-side photo resizing, compression, rotation, and reordering
- Category, condition, title, description, pickup area, and availability fields
- Statuses: `draft`, `pending_review`, `available`, `reserved`, `collected`, `paused`, `removed`
- My items page with request count and status controls

### Requests and collection

- One request per user per item
- Short request templates plus an optional message
- Private request queue for the giver and moderators only
- Accept, decline, withdraw, mark no-show, and re-list actions
- Reserved state with configurable collection expiry
- Collection confirmation from both people
- Private contact-sharing approval controlled by the giver

### Messaging and notifications

- One conversation per accepted request
- Image attachments only after acceptance
- In-app and push alerts for request, acceptance, message, reminder, and moderation action
- Block phone numbers, URLs, payment requests, and off-platform contact initially
- Controlled contact reveal only after explicit giver acceptance

### Trust and safety

- Reports for unsafe item, prohibited item, payment scam, misleading details, harassment, no-show, and other
- User block function
- Rate limits for listing creation, requests, messages, and reports
- Human-review queue and admin audit trail
- First-time listing review or risk-based moderation
- Safety content before request acceptance and pickup

### Administration

- Dashboard for new items, request volume, reports, active users, and successful collections
- Item moderation queue
- User search plus restriction and suspension controls
- Report review with notes and audit records
- Configurable categories and prohibited-item guidance

## Data model

Firebase Authentication, Firestore, and Firebase Storage are suitable for MVP.

### `users/{uid}`

```ts
{
  displayName: string,
  photoUrl: string,
  email: string,
  phoneVerified: boolean,
  city: string,
  area: string,
  accountStatus: "active" | "restricted" | "suspended",
  trustLevel: "new" | "standard" | "trusted",
  createdAt: Timestamp,
  updatedAt: Timestamp
}
```

### `items/{itemId}`

```ts
{
  giverId: string,
  giverDisplayName: string,
  slug: string,
  title: string,
  category: string,
  condition: "new" | "like_new" | "good" | "used",
  description: string,
  city: string,
  area: string,
  geohashPrefix: string,
  imageUrls: string[],
  mediumImageUrls: string[],
  thumbnailImageUrls: string[],
  availability: "flexible" | "today" | "this_week" | "by_arrangement",
  pickupNotes: string,
  status: "draft" | "pending_review" | "available" | "reserved" | "collected" | "paused" | "removed",
  moderationState: "clear" | "held" | "hidden",
  selectedRequestId: string | null,
  createdAt: Timestamp,
  updatedAt: Timestamp,
  reservedAt: Timestamp | null,
  collectedAt: Timestamp | null
}
```

### `itemRequests/{requestId}`

```ts
{
  itemId: string,
  giverId: string,
  claimantId: string,
  message: string,
  status: "pending" | "accepted" | "declined" | "withdrawn" | "expired" | "no_show" | "collected",
  createdAt: Timestamp,
  respondedAt: Timestamp | null,
  expiresAt: Timestamp | null
}
```

### Additional collections

- `conversations/{conversationId}` and message subcollections, created only after a request is accepted
- `reports/{reportId}` for users, items, and messages
- `adminAuditLogs/{auditId}` for all privileged actions

## Privacy and safety requirements

1. Never show exact home addresses publicly.
2. Do not collect CNIC in MVP. Phone verification is the lower-friction trust layer.
3. State clearly that money must never be requested for an item, delivery, reservation, or release.
4. Prevent public phone numbers, payment details, and external links in listings and early messages.
5. Let givers decide whether contact information is revealed after acceptance.
6. Explain that Baanto does not inspect items, guarantee safety, provide insurance, or mediate collection disputes.
7. Provide public-place pickup guidance and recommend not meeting alone where practical.
8. Publish a Privacy Policy, Community Guidelines, prohibited-items policy, reporting path, and account-deletion process before launch.
9. Collect only the information required for the service. Store media privately and issue authorised access URLs.
10. Add human moderation before expanding outside the controlled pilot.

## Out of scope for MVP

- Payments, wallets, escrow, delivery payment, and commissions
- Courier integration or platform-managed logistics
- Nationwide launch
- Formal charity verification or aid-eligibility scoring
- Cash donation campaigns
- Swaps, selling, auctions, rentals, and lending
- Food redistribution and animal rehoming
- Social feed, follower graph, public comments, or public recipient profiles
- Native iOS app, unless the Flutter app is expanded after Android validation

## Technical approach

The existing ecommerce project is a strong seed, but Baanto should have its own repository and Firebase project.

### Reuse

- Next.js web app foundation
- Flutter Android app foundation
- Firebase Auth, Firestore, Storage, push notifications, App Check, and rate limiting
- Browse, image upload and optimisation, saved items, location lookup, messaging, reports, admin tools, and audit logs

### Exclude

- Stripe and checkout routes
- Cart, orders, returns, coupons, vendor roles, payouts, and inventory variants
- Price, postage, shipping, and quantity requirements
- Ecommerce branding and marketplace copy

### Recommended architecture

- **Web:** Next.js and TypeScript for discovery, moderation, administration, SEO, and shareable item pages
- **Mobile:** Flutter Android app for launch, with iOS later if the service model is proven
- **Backend:** Firebase Authentication, Firestore, Storage, Cloud Messaging, App Check, and server-side API routes for all state-changing actions
- **Media:** private object storage with generated thumbnails and authorised access
- **Observability:** error tracking, moderation metrics, and structured audit logs

All status changes, request acceptance, conversation creation, contact sharing, and moderation actions must run through server-side APIs. The client must not directly write to security-sensitive collections.

## Success metrics

### North-star metric

**Successful collections per active neighbourhood per week.**

### Pilot metrics

- Active available items per neighbourhood
- Percentage of listings receiving at least one request within seven days
- Request-to-acceptance rate
- Acceptance-to-confirmed-collection rate
- Median time from item listing to collection
- Repeat giver and claimer rates
- Reports per 100 listings
- No-show rate
- Payment-scam and unsafe-message block rate
- Items reused and estimated kilograms diverted from disposal

### Expansion thresholds

Do not expand to another area until the initial area has at least 100 active listings over a rolling month, 50% of available items receive a request within seven days, 60% of accepted requests become confirmed collections, moderation responds within 24 hours, and no severe unresolved safety incident remains.

## Rollout plan

### Phase 0: preparation

- Confirm brand, domain, social handles, and trade-mark availability
- Draft policies and incident-response process
- Create a separate Firebase project with development, staging, and production environments
- Recruit a small set of pilot givers from one trusted community

### Phase 1: closed pilot

- Web app plus Android test build
- Invite-only access in one Karachi community
- Manual moderation of every listing
- No contact sharing until the request flow is validated
- Weekly interviews with givers and claimers

### Phase 2: public local launch

- Expand inside the selected Karachi cluster
- Move to risk-based listing review
- Add referral sharing and neighbourhood waitlists
- Enable controlled contact reveal and collection confirmations

### Phase 3: partner and city expansion

- Add more Karachi areas when density and safety targets are met
- Partner with universities, housing societies, employers, and community organisations
- Consider iOS, optional collection partners, and verified bulk-decluttering drives

## Decisions needed before build

1. Which Karachi neighbourhood or community is the closed-pilot area?
2. Will access be invite-only, waitlist-based, or public?
3. What identity verification is acceptable after phone verification?
4. Will contact details ever be revealed, or will coordination remain in-app?
5. Who moderates reports during the pilot, including weekends?
6. Which languages ship on day one: English, Urdu, Roman Urdu, or a combination?
7. Is Android first with web as a companion, or is mobile web the public MVP?

## MVP delivery sequence

1. Brand, policies, Firebase project, and design system
2. Authentication, profile, city/area selection, and public browse
3. Create/edit item flow with photos and moderation state
4. Request queue, acceptance, reservation, and collection status
5. Messaging, notifications, and controlled contact reveal
6. Reports, blocks, moderation console, and audit logs
7. Closed-pilot testing, security review, policy review, and launch checklist

## Product definition

> Baanto is a free, local, trust-first app that helps Pakistanis give useful items to nearby people who can use them.
