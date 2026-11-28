# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Public WhatsApp Redirect Override | `src/App.tsx`, `src/components/DirectOrderModal.tsx`, `server/app.ts` | `2846` | Customers could edit the restaurant's official WhatsApp dispatch number in the UI and submit `/api/settings/whatsapp-number` or `adminWhatsappNumber` in orders. | High | Fixed | Removed all customer-facing WhatsApp number edit inputs and `localStorage` overrides, blocked `POST /api/settings/whatsapp-number` (`403`), and enforced WhatsApp redirect URL generation from server `db.settings.whatsappNumber` (`PUT /api/admin/settings` restricted to Owner). |
| Unauthenticated Admin Demo Login & Passwordless Privileged Sign-In | `src/components/AuthModal.tsx`, `server/app.ts` | `1181` | Any user could click an instant Admin login button or submit the Owner email to `/api/auth/session-signin` without password verification. | High | Fixed | Removed 1-click Admin demo login, split Customer Sign-In from Owner & Staff Login, blocked privileged emails on `/api/auth/session-signin` (`403`), and required `scrypt` password verification on `/api/auth/admin-login` + one-time Owner setup (`POST /api/auth/owner-setup`). |
| Forged Visitor Identity Header | `server/app.ts`, `server/security.ts` | `85` | Anonymous endpoints trusted a raw `X-Visitor-Id` string header, enabling cross-visitor address and order access. | High | Fixed | Replaced raw visitor IDs with HMAC-SHA256 signed visitor tokens (`fvis1.<payload>.<sig>`) verified via `HttpOnly` cookies or `X-Visitor-Token`, plus strict ownership checks (`403`) on `/api/addresses*` and `/api/orders*`. |
| Client-Controlled Order Pricing & Payment Status | `server/app.ts` | `2468` | Order submission needed complete server-authoritative pricing, customization validation, and payment state locking. | High | Fixed | Ignored client-supplied prices/totals/payment statuses; computed line prices server-side from `db.dishes` + `SERVER_SPECIAL_ITEMS` + validated add-ons/portions; forced `paymentStatus: 'Pending Collection'` until Owner/authorized staff updates it. |
| Broad Admin Access Without Granular RBAC | `server/app.ts`, `server/db.ts`, `src/components/AdminDashboardView.tsx` | `2865` | Administrative actions lacked Owner-vs-Staff separation for location edits, WhatsApp config, staff management, payment verification, and audit viewing. | High | Fixed | Enforced Owner-only middleware on `/api/admin/delivery-origin`, `/api/admin/settings`, and `/api/owner/*`, and permission-gated staff actions (`canManageOrders`, `canVerifyPayments`, `canManageMenu`) with instant token revocation via `tokenEpoch`. |
| Browser-Only Session Token Storage & Wildcard `postMessage` | `src/App.tsx`, `server/app.ts` | `1132` | Session tokens were stored in `localStorage` and extracted from query params; OAuth popup posted tokens to `'*'`. | Medium | Fixed | Moved auth & visitor sessions to `HttpOnly` cookies + in-memory React state only, removed `?auth_token=` query extraction, and restricted OAuth `postMessage` to `window.location.origin` with HMAC-signed state verification. |
| Missing Server-Scheduled 72h Customer Data Retention | `server/db.ts`, `server/app.ts`, `vercel.json` | `460` | Expired customer records, addresses, and completed orders needed automated server-side deletion without touching active orders. | Medium | Fixed | Added `pruneExpiredDataFromDb` + `/api/cron/cleanup` triggered by Vercel Cron (`0 2 * * *` with `CRON_SECRET`) and Owner console to permanently purge >72h terminal orders, unreferenced addresses, and inactive customers while preserving active orders and anonymized `AccountingOrderSummary` totals. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Per-Customer Order & Address Isolation | `server/app.ts` | `GET /api/orders/:id`, `DELETE /api/orders/:id/history`, and `PUT`/`DELETE /api/addresses/:id` check `user.id`, verified email, or HMAC-signed visitor identity before returning data and log unauthorized cross-customer attempts (`403`). |
| Protected Restaurant Official Location | `server/app.ts` | `PUT /api/admin/delivery-origin` is guarded by `requireOwner` so customers and non-owner staff receive `403`, while GPS/road-distance calculations remain intact. |
| CSRF & Rate Limiting | `server/security.ts` | `verifySameOriginMutation` validates `Origin`/`Referer` hosts on cookie-authenticated mutations, alongside IP rate limiters on auth, geo, ordering, and admin endpoints and `Cache-Control: no-store` on `/api/*`. |
| Production Env & Secret Hygiene | `.env.example`, `server/db.ts` | All secrets (`SESSION_SECRET`, `ADMIN_PASSCODE`, `CRON_SECRET`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) are loaded server-side from `process.env` with safe preview setup fallback. |

---

## PoC Verification

### 1. Customer WhatsApp Dispatch Number Tampering Blocked

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthorized Settings & Order Redirect Manipulation |
| Impact | High |
| Affected File | `server/app.ts:2846`, `server/app.ts:2248`, `server/app.ts:2684` |
| Test Scenario | Customer sends `POST /api/settings/whatsapp-number` with `{ "whatsappNumber": "910000000001" }` and `POST /api/orders` with `{ "adminWhatsappNumber": "910000000000" }`. |

#### How It Was Fixed
Removed all customer-facing WhatsApp number editors in the UI, disabled the public settings endpoint (`403`), and changed order creation to ignore any client-supplied `adminWhatsappNumber` and build `whatsappUrl` exclusively from server `db.settings.whatsappNumber`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/settings/whatsapp-number` arrives with customer Bearer/cookie credentials (`server/app.ts:2846`) | Enters disabled endpoint handler |
| 2 | Server appends `PUBLIC_WHATSAPP_ENDPOINT_BLOCKED` to `db.auditLogs` and returns `403 Forbidden` | Request rejected |
| 3 | `POST /api/orders` receives injected `adminWhatsappNumber` (`server/app.ts:2248-2264`) | Override ignored and logged (`WHATSAPP_REDIRECT_OVERRIDE_IGNORED`) |
| 4 | Server builds `whatsappUrl` using `db.settings.whatsappNumber` (`server/app.ts:2684`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither public endpoints nor manipulated order payloads can redirect customer order chats away from the owner-verified WhatsApp number.

---

### 2. Order Price, Payment Status & Cross-Customer Isolation Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Order Price/Payment Tampering & Broken Object-Level Authorization |
| Impact | High |
| Affected File | `server/app.ts:2468`, `server/app.ts:2707`, `server/app.ts:2824` |
| Test Scenario | Customer B tampers `unitPrice: 1` & `paymentStatus: 'Paid Verified'` in `POST /api/orders`, then requests `GET /api/orders/<CustomerAOrderId>` and `DELETE /api/orders/<CustomerAOrderId>/history`. |

#### How It Was Fixed
Order totals are calculated solely from server-stored menu items and validated add-ons (`server/app.ts:2468-2628`), payment verification starts locked at `'Pending Collection'` (`2707`), and `canAccessOrder` (`176`) enforces per-customer ownership on all order and address routes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/orders` loops over `items` and ignores client `unitPrice` and `total` (`server/app.ts:2556`) | Uses server `calculateItemUnitPrice` (₹180 for Full Paneer Manchurian) |
| 2 | Server sets `paymentStatus: 'Pending Collection'` regardless of request body (`server/app.ts:2707`) | Client payment forgery discarded |
| 3 | Customer B calls `GET /api/orders/:id` (`server/app.ts:2824`) or `PUT /api/addresses/:id` (`1747`) | `canAccessOrder` / ownership check fails (`403` + audit entry) |

#### Conclusion
**Fix Verified** - Verified by `server/security.test.ts` that customers cannot alter dish prices, falsify UPI verification, or read/modify another customer's or guest's addresses and orders.

---

### 3. Owner-Protected Restaurant Location & 72-Hour Automatic Retention Cleanup

#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Escalation & Sensitive Data Retention |
| Impact | High |
| Affected File | `server/app.ts:2958`, `server/app.ts:3675`, `server/db.ts:460` |
| Test Scenario | Customer/staff attempts `PUT /api/admin/delivery-origin` and unauthenticated `GET /api/cron/cleanup`, followed by authorized Vercel Cron `GET /api/cron/cleanup` with 73h-old delivered order and 78h-old active `Preparing Food` order. |

#### How It Was Fixed
Added `requireOwner` middleware (`server/app.ts:2865`) protecting restaurant coordinates and settings, and implemented `pruneExpiredDataFromDb` (`server/db.ts:460`) invoked by `CRON_SECRET`-authenticated `/api/cron/cleanup`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Customer or staff calls `PUT /api/admin/delivery-origin` | `hasOwnerRole(user)` returns `false`, logs `OWNER_ONLY_ENDPOINT_DENIED`, returns `403` |
| 2 | Unauthenticated `GET /api/cron/cleanup` arrives | Neither `CRON_SECRET` nor Owner token matches; returns `401 Unauthorized` |
| 3 | Authorized Cron triggers `pruneExpiredDataFromDb` (`server/db.ts:478-585`) | Deletes 73h `'Delivered'` order, unreferenced address & inactive customer; archives non-PII `AccountingOrderSummary`; preserves active `'Preparing Food'` order |

#### Conclusion
**Fix Verified** - Official restaurant coordinates and settings are strictly Owner-controlled, and expired personal/order data is permanently deleted after 72 hours without interrupting active kitchen orders.
