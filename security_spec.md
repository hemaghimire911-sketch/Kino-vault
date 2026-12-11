# Security Specification & Payload Audit

## 1. Data Invariants
1. **Unpublished Isolation**: Visitors can never `get` or `list` any `/titles/{titleId}` document where `published == false`.
2. **Link Separation**: `/links` cannot be listed by non-admins. A visitor can only `get` `/links/{titleId}` if the corresponding `/titles/{titleId}` document exists and has `published == true`.
3. **Admin Exclusivity**: Only an authenticated user whose verified email (`email_verified == true`) matches the configured admin email can create, edit, or delete titles/links or read unpublished records.
4. **Counter Integrity**: Public visitors may only update `unlockCount` on a published title by exactly `+1` (`incoming.unlockCount == existing.unlockCount + 1`), with no other fields altered.
5. **Temporal & Schema Integrity**: Admin writes must include exact allowed keys, server timestamps (`request.time`), valid `type` (`Drama` | `Anime`), bounded string lengths, and valid `https://` Dailymotion URLs.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Unpublished Title List Scrape**: `getDocs(collection(db, 'titles'))` without `where('published', '==', true)` -> `PERMISSION_DENIED`.
2. **Unpublished Title Direct Get**: `getDoc(doc(db, 'titles', 'draft-id'))` -> `PERMISSION_DENIED`.
3. **Links Collection Scrape**: `getDocs(collection(db, 'links'))` as anonymous visitor -> `PERMISSION_DENIED`.
4. **Unpublished Link Get**: `getDoc(doc(db, 'links', 'draft-id'))` as anonymous visitor -> `PERMISSION_DENIED`.
5. **Unverified Admin Email Spoof**: Write `/titles/x` with `email == adminEmail` and `email_verified == false` -> `PERMISSION_DENIED`.
6. **Non-Admin Title Create**: Write `/titles/x` as random signed-in user -> `PERMISSION_DENIED`.
7. **Shadow Field Injection**: Admin create `/titles/x` with extra field `featured: true` -> `PERMISSION_DENIED`.
8. **Unlock Count Tampering (Jump +100)**: Visitor update `/titles/pub` setting `unlockCount: existing + 100` -> `PERMISSION_DENIED`.
9. **Unlock Count Decrement**: Visitor update `/titles/pub` setting `unlockCount: 0` -> `PERMISSION_DENIED`.
10. **Visitor Metadata Hijack**: Visitor update `/titles/pub` modifying `title` or `published` alongside `unlockCount` -> `PERMISSION_DENIED`.
11. **Invalid Dailymotion URL**: Admin write `/links/x` with `javascript:alert(1)` or `https://evil.com/phish` -> `PERMISSION_DENIED`.
12. **Orphaned Link Creation / ID Poisoning**: Admin create `/links/invalid$id` or `/links/missingParent` without matching `/titles/{id}` -> `PERMISSION_DENIED`.
