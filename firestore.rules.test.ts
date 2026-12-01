// Phase 0 Adversarial Security Spec Verification Suite (reference test cases for Firebase Emulator)
export const DIRTY_DOZEN_CASES = [
  { name: '1. Unauthenticated batch list', path: 'batches', auth: null, expected: 'PERMISSION_DENIED' },
  { name: '2. Unverified email batch create', path: 'batches/b1', auth: { uid: 'u1', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { name: '3. Unauthorized external user list', path: 'batches', auth: { uid: 'intruder', email: 'intruder@example.com', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: '4. Profile role self-escalation', path: 'profiles/u1', update: { role: 'Administrator' }, expected: 'PERMISSION_DENIED' },
  { name: '5. Shadow ghost field injection', path: 'batches/b2', payload: { isBackdoorAdmin: true }, expected: 'PERMISSION_DENIED' },
  { name: '6. Spoofed client createdAt timestamp', path: 'batches/b3', payload: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { name: '7. Path ID poisoning (>128 chars)', path: `batches/${'x'.repeat(200)}`, expected: 'PERMISSION_DENIED' },
  { name: '8. Hard deleting immutable audit_log', path: 'audit_log/log1', op: 'delete', expected: 'PERMISSION_DENIED' },
  { name: '9. Mutating locked batch stage', path: 'batches/b1/stages/s1', existing: { locked: true }, op: 'update', expected: 'PERMISSION_DENIED' },
  { name: '10. Mutating immutable correction record', path: 'batches/b1/corrections/c1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: '11. Reading another user PII profile', path: 'profiles/otherUid', auth: { uid: 'staff1', email: 'staff1@sindhco.local', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: '12. Unscoped register list by unapproved user', path: 'bmr_register', auth: { uid: 'outsider', email: 'outsider@gmail.com', email_verified: true }, expected: 'PERMISSION_DENIED' },
];
