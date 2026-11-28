# Fusion Restaurant Firestore Security Specification

## 1. Access Model & Data Invariants
- Customer-only architecture: there is NO Admin Panel, admin role, or staff role in Firestore.
- Fixed restaurant origin and official WhatsApp dispatch number are enforced strictly on the Express backend, never writable by clients in Firestore.
- Every document in `/users/{userId}/private/info`, `/users/{userId}/addresses/{addressId}`, and `/users/{userId}/orders/{orderId}` belongs exclusively to `userId`.
- All authenticated Firestore operations require `request.auth != null && request.auth.token.email_verified == true`.
- Client timestamps (`createdAt`, `updatedAt`) MUST equal `request.time`.
- `uid` / `userId` ownership fields are immutable on update.
- Financial totals, payment statuses, and order stages on `OrderRecord` are immutable by clients after creation; customers may only toggle `hiddenFromHistory` or delete expired (`>= 72h`) terminal orders (`Delivered` / `Rejected`).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Cross-user read/list on `/users/{otherUid}/orders/{orderId}` -> DENIED (`uid != request.auth.uid`).
2. Cross-user address write under `/users/{otherUid}/addresses/{id}` -> DENIED.
3. Unverified email user writing profile/orders -> DENIED (`email_verified != true`).
4. Shadow field injection (`{ role: "admin" }` or `{ isAdmin: true }`) on profile/address/order -> DENIED (`hasOnly` rejects unknown keys).
5. Client clock forgery (`createdAt` set to past/future timestamp) -> DENIED (`createdAt == request.time`).
6. Invalid document ID (`../etc/passwd` or >128 chars) -> DENIED (`isValidId`).
7. Negative or zero-tampered financial values (`total: -5`, `subtotal: NaN`) -> DENIED (`total >= 0`, `subtotal > 0`).
8. Client escalating `paymentStatus` to `'Paid Verified'` on creation or update -> DENIED (`paymentStatus == 'Pending Collection'` on create; immutable on update).
9. Client mutating order `total`, `items`, or `stage` on update -> DENIED (`affectedKeys().hasOnly(['hiddenFromHistory', 'updatedAt'])`).
10. Oversized payload strings (`formattedAddress` > 500 chars, `items` > 50 entries) -> DENIED (`size()` caps).
11. Cross-owner `userId` spoofing inside doc body (`userId: "other"`) -> DENIED (`data.userId == request.auth.uid`).
12. Deleting an active order (<72h or non-terminal) via Firestore delete -> Permitted only when `stage in ['Delivered', 'Rejected']` and `expiresAtMs <= request.time.toMillis()`, or via `hiddenFromHistory` soft-hide.
