# Unique Email Constraint Impact Analysis & Fix Plan

- **Date:** 2026-12-12
- **Target Migration:** `backend/src/main/resources/db/migration/V10__add_unique_users_email.sql`
- **Status:** Implemented (Option A Auto-Link Applied; Backend `./gradlew test` Pending JDK Environment)

---

## 1. PROD Pre-Check (Run Before Deploying `V10`)

Because `users.email` previously had only a non-unique index (`idx_users_email` in `V1__init.sql`), PROD may contain duplicate `email` rows (e.g., same user signed up via both `LOCAL` and `GOOGLE` without linking).

Run this query on PROD **before** applying `V10__add_unique_users_email.sql`:

```sql
SELECT LOWER(TRIM(email)) AS normalized_email,
       COUNT(*) AS cnt,
       ARRAY_AGG(id ORDER BY id) AS user_ids,
       ARRAY_AGG(auth_provider ORDER BY id) AS providers
FROM users
GROUP BY LOWER(TRIM(email))
HAVING COUNT(*) > 1;
```

If duplicates exist, resolve/merge `user_identities`, `music_file`, `playlist`, `extraction_job`, and `refresh_token` onto the primary `users.id` before running Flyway `V10`. (PostgreSQL runs `V10` inside a transaction, so if duplicates exist `V10` will roll back cleanly without partial changes.)

---

## 2. Issues Identified After Adding `UNIQUE` on `users.email`

### 2.1 Backend Issues

1. **`AuthService.requestSignupVerification` & `AuthService.register` (`AuthService.kt:75-126`)**
   - **Current behavior:** Only checks `AuthProvider.LOCAL` (`findByProviderAndProviderId(LOCAL, normalizedEmail)` and `findByAuthProviderAndProviderId(LOCAL, normalizedEmail)`).
   - **Failure with unique email:** If the email is already registered as a `GOOGLE` account, `requestSignupVerification` sends a verification code anyway, and `register` throws `DataIntegrityViolationException` on `userRepository.save(...)`, which `GlobalExceptionHandler` turns into **HTTP 500 Internal Server Error**.

2. **`AuthService.loginWithGoogle` — Cross-provider collision (`AuthService.kt:168-215`)**
   - **Current behavior:** Looks up only `(GOOGLE, googleSubject)`. If not found, inserts a new `User(authProvider = GOOGLE, email = payload.email, ...)`.
   - **Failure with unique email:** If a user already signed up with `LOCAL` using the same email and later clicks "Google 로그인" without linking first, `userRepository.save(...)` fails with `DataIntegrityViolationException` -> **HTTP 500**.

3. **`AuthService.loginWithGoogle` — Missing email normalization & unchecked email update (`AuthService.kt:174, 181, 189`)**
   - **Current behavior:** `val email = payload.email` is not normalized (`.trim().lowercase()`), and `user.email = email` unconditionally overwrites `user.email` on every login.
   - **Failure with unique email:**
     - Mixed-case Google email can fail `uq_users_email_lower` or mismatch `LOCAL` `providerId` (`user.email` used in `UserIdentityService.setPassword` L128 without lowercasing).
     - If a Google user changes their Google primary email to an email already used by another `users` row, `user.email = email` causes a DB unique violation (**HTTP 500**) on transaction commit.

4. **`GlobalExceptionHandler` (`GlobalExceptionHandler.kt`)**
   - **Current behavior:** No handler for `DataIntegrityViolationException`.
   - **Failure with unique email:** Concurrent duplicate signup/login requests racing past service-level checks result in **HTTP 500** instead of **HTTP 409 Conflict**.

5. **`User.kt` & `UserRepository.kt`**
   - `User.kt` `@Table(uniqueConstraints = ...)` does not declare `uq_users_email`.
   - `UserRepository` has `findByEmail(email)` (case-sensitive) instead of `findByEmailIgnoreCase` / `existsByEmailIgnoreCase`.

### 2.2 Frontend Issues

1. **`LoginPage.tsx` (`LoginPage.tsx:112-255`)**
   - No structural failure in forms, **but** when backend returns HTTP 500 (from issues 1 & 2 above), users see generic `"서버 내부 오류가 발생했습니다."` instead of actionable guidance.
   - **Recommended UX polish (optional depending on Policy choice):** When `/auth/signup/request-code`, `/auth/register`, or `/auth/google` returns HTTP 409 with guidance (e.g., existing Google/Local account), keep the clear error message visible and optionally guide the user to the corresponding login method or Account Security modal.

2. **`AccountSecurityModal.tsx` (`AccountSecurityModal.tsx`)**
   - Uses `userEmail` as the `LOCAL` login identifier and verification target. No breaking issues once `users.email` is unique and normalized.

---

## 3. Decision Required Before Implementation

Choose the policy for `AuthService.loginWithGoogle` when a `LOCAL` account with the same email already exists:

- **Option A (Recommended — Auto-link verified Google email):**
  - If `payload.emailVerified == true` and `userRepository.findByEmailIgnoreCase(normalizedEmail)` matches an existing `User`, automatically attach `UserIdentity(user, AuthProvider.GOOGLE, googleSubject)` and log the user in.
- **Option B (Strict — Block & guide):**
  - Reject with HTTP 409 (`IllegalStateException`): `"이미 이메일/비밀번호로 가입된 계정입니다. 이메일 로그인 후 [계정 보안]에서 Google 계정을 연결해 주세요."`

---

## 4. Modification Plan (After Approval)

### Milestone 1: Entity & Repository Alignment
- [x] Update `User.kt` `@Table(uniqueConstraints = ...)` to include `UniqueConstraint(name = "uq_users_email", columnNames = ["email"])`.
- [x] Add `findByEmailIgnoreCase(email: String): Optional<User>` and `existsByEmailIgnoreCase(email: String): Boolean` to `UserRepository.kt`.

### Milestone 2: Auth & Identity Backend Fixes
- [x] Update `AuthService.requestSignupVerification` and `AuthService.register`:
  - Check `userRepository.findByEmailIgnoreCase(normalizedEmail)` in addition to `LOCAL` identity checks.
  - Return clear `IllegalStateException` (409) distinguishing Google-registered emails from local duplicates.
- [x] Update `AuthService.loginWithGoogle`:
  - Normalize `val normalizedEmail = payload.email.trim().lowercase()`.
  - Apply Option A auto-link when `emailVerified == true`.
  - Guard `user.email = normalizedEmail` updates against collisions with another `user.id`.
- [x] Update `UserIdentityService.setPassword`:
  - Normalize `providerId = user.email.trim().lowercase()` when creating `AuthProvider.LOCAL` identity.
- [x] Add `DataIntegrityViolationException` handler in `GlobalExceptionHandler.kt` returning `409 Conflict`.

### Milestone 3: Frontend Error Handling Polish (If Needed)
- [x] Reviewed `LoginPage.tsx` and `client.ts`: `409` responses pass through `client.ts` and render `err.response.data.message` directly in `LoginPage.tsx`.

### Milestone 4: Tests & Verification
- [x] Extend `AuthServiceTest.kt` (duplicate email across `GOOGLE` -> `LOCAL` signup, `LOCAL` -> `GOOGLE` auto-link & unverified rejection, Google email change collision).
- [x] Extend `UserIdentityServiceTest.kt` (lowercase `providerId` on password setup).
- [x] Add `GlobalExceptionHandlerTest.kt` for `DataIntegrityViolationException` (`409 Conflict`).
- [ ] Run backend tests (`./gradlew test`) in a JDK 21 environment (not executed in current sandbox because Java/JDK is not installed).
