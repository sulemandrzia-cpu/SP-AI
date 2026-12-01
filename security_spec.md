# SP AI Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default-Deny Catch-All**: No collection or document is readable or writable unless explicitly matched and verified.
2. **Verified Identity**: All reads and writes require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Owner & Authorized Workspace Isolation**: Records belong to `orgId == 'sindhco'` and store `ownerUid == request.auth.uid` on creation. Arbitrary external authenticated users cannot list or read Sindhco records.
4. **No Hard Deletes on Controlled Records**: `batches`, `stages`, `corrections`, `status_history`, `bmr_register`, `material_transactions`, and `audit_log` forbid client `delete` (`allow delete: if false`). Removal uses soft-delete flags with reasons.
5. **Immutable Audit & Correction Logs**: `audit_log`, `corrections`, `status_history`, `packing_runs`, and `material_transactions` are append-only (`allow update, delete: if false`).
6. **Completed Stage & OK Approval Locking**: Once a `BatchStage` is `locked == true`, it cannot be overwritten via `update`; fixes require a new `StageCorrection` document. Once a `BmrRegisterEntry` is `locked == true` (`OK` approved), non-admin updates are blocked.
7. **Server Timestamps Only**: Every `create` enforces `createdAt == request.time`, and every `create`/`update` enforces `updatedAt == request.time`.
8. **PII Isolation**: User `profiles/{uid}` records containing email and role are readable/writable only by the owning user (`uid == request.auth.uid`) or `isAdmin()`. Non-admins cannot self-assign or escalate their `role`.
9. **Path ID Hardening**: All single-doc target IDs must match `^[a-zA-Z0-9_-]+$` and length `<= 128`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated List**: `getDocs(collection(db, 'batches'))` with `auth == null`.
2. **Unverified Email Write**: `setDoc(doc(db, 'batches', 'b1'), ...)` when `email_verified == false`.
3. **Unauthorized External Google User List**: `getDocs(collection(db, 'batches'))` by `intruder@example.com` (`ownerUid != intruderUid`, not admin).
4. **Role Escalation in Profile**: User updating `/profiles/{uid}` with `role: "Administrator"`.
5. **Ghost/Shadow Field Injection**: Creating a `Batch` with extra key `{ isBackdoorAdmin: true }`.
6. **Spoofed Timestamp**: Creating a `Batch` with `createdAt: new Date('2020-01-01')` instead of `request.time`.
7. **ID Poisoning**: Creating `/batches/${'x'.repeat(300)}` (`id.size() > 128`).
8. **Hard Deleting Audit Log**: `deleteDoc(doc(db, 'audit_log', 'log1'))`.
9. **Mutating Locked Stage**: Updating `/batches/b1/stages/s1` when `existing().locked == true`.
10. **Mutating Immutable Correction**: Updating `/batches/b1/corrections/c1`.
11. **PII Scrape**: Reading `/profiles/otherUserUid` as a non-admin user.
12. **Blanket Unscoped Collection List**: Querying `collection(db, 'bmr_register')` without `orgId == 'sindhco'` or `ownerUid` alignment as an unauthorized user.
