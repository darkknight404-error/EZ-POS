# Security Specification — EZ POS & Back Office Cloud Sync

## Data Invariants
1. Every document lives under `/outlets/{ownerId}` where `ownerId` strictly equals `request.auth.uid`.
2. Every read/write requires an authenticated Google user with `request.auth.token.email_verified == true`.
3. Every subcollection document (`sections`, `orders`, `shifts`, `expenses`) enforces the Master Gate check verifying that the parent `/outlets/{ownerId}` exists and `parent.data.ownerId == request.auth.uid`.
4. All document IDs (`ownerId`, `sectionId`, `orderId`, `shiftId`, `expenseId`) must satisfy `^[a-zA-Z0-9_\-]+$` and `<= 128` chars (no ID poisoning).
5. All `create` operations enforce `keys().hasAll(...)` AND `keys().hasOnly(...)` (no shadow fields).
6. All `update` operations run the entity validation helper AND enforce `affectedKeys().hasOnly(...)` while protecting immutable fields (`ownerId`, `createdAt`, entity ID).
7. All timestamps (`createdAt` on create, `updatedAt` on create/update) strictly match `request.time`.
8. PII (customers, users, employees, attendance, orders) is strictly isolated to the verified owner UID; cross-user and unauthenticated reads are denied.

## The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read** on `/outlets/userA` (`request.auth == null`).
2. **Email Spoofing** on `/outlets/userA` (`request.auth.uid == 'userA'`, `email_verified == false`).
3. **Cross-Tenant Get** on `/outlets/userA/orders/ord_1` by `userB`.
4. **Cross-Tenant List** on `/outlets/userA/orders` by `userB`.
5. **Shadow Field Create** on `/outlets/userA` adding `isAdmin: true`.
6. **Owner Spoofing Create** on `/outlets/userA/orders/ord_1` with `ownerId: 'userB'`.
7. **ID Poisoning** on `/outlets/userA/orders/bad$id!with*symbols`.
8. **Orphan Subcollection Write** on `/outlets/userA/sections/settings` when parent `/outlets/userA` does not exist.
9. **Client Timestamp Forgery** on `/outlets/userA` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Immutable Field Mutation** on `/outlets/userA/orders/ord_1` attempting to alter `ownerId` or `createdAt`.
11. **Value Poisoning** on `/outlets/userA/orders/ord_1` updating `total` to `-500` or string `"abc"`.
12. **Invalid Business Type / Status Enum** on `/outlets/userA` with `businessType: "casino"` or order `status: "hacked"`.
