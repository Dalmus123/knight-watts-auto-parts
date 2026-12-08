# Role-Based Access Control

Admin portal role-based dashboards for Knight Watts Auto Parts.

## Roles and Permissions

Access is enforced by **Row Level Security (RLS)** policies in Supabase. Sidebar visibility is UX-only filtering.

### Available Roles

| Role | Description |
|------|-------------|
| `ceo` | Chief Executive Officer - Full access to all company data and operations |
| `cfo` | Chief Financial Officer - Finance, revenue, commissions, stock valuation |
| `coo` | Chief Operating Officer - Operations, orders, fulfillment, inventory |
| `cos` | Chief of Staff - Sales team management and leadership |
| `chief_of_sales` | Head of Sales - Sales team oversight |
| `sales_rep` | Sales Representative - Own attributed sales and telemetry |

### Permission Matrix

| Area | ceo | cfo | coo | cos | chief_of_sales | sales_rep |
|------|-----|-----|-----|-----|----------------|-----------|
| Company dashboard | ✓ | tailored | tailored | tailored | tailored | tailored |
| Products / catalogue / 3D | manage | read / valuation | manage | — | read | read (sell) |
| Orders | ✓ | revenue read | fulfil | sales read | team | own attributed |
| Custom requests / print / deliveries | ✓ | — | ✓ | — | — | — |
| Telemetry | ✓ | — | ✓ | ✓ | — | — |
| Analytics | ✓ | ✓ | — | ✓ | — | — |
| Reports / exports | ✓ | ✓ | — | — | — | — |
| User Management | ceo + cos (scoped) | — | — | sales roles | — | — |
| My Sales | ✓ | ✓ | — | ✓ | ✓ | own |
| Sales Team / commissions | ✓ | ✓ | — | ✓ | ✓ | — |
| Sales Tasks | ✓ | — | ✓ | ✓ | ✓ | assigned |
| Commission Rules | ✓ | ✓ | — | ✓ | — | — |
| Sales Reps roster | ✓ | — | — | ✓ | — | — |
| Security (passkeys) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

### Home Routes After Sign-In

- **CEO** → Company dashboard
- **CFO** → Finance desk
- **COO** → Operations desk
- **COS / Head of Sales** → Sales Team overview
- **sales_rep** → My Sales

## Passkey Authentication

The admin portal uses **WebAuthn passkeys** (Face ID / Touch ID) for secure authentication.

### Setup Requirements

1. **Supabase Configuration**
   - Enable Passkey authentication in Dashboard
   - Set Relying Party ID to your domain
   - Configure allowed origins

2. **Client Requirements**
   - `@supabase/supabase-js` version ≥ 2.105
   - HTTPS required (enforced in production)

3. **User Flow**
   - Initial sign-in with password
   - Register passkey from Security settings
   - Subsequent logins can use passkey

### Domain Configuration

For custom domains, passkeys are bound to the **Relying Party ID**. When switching domains:

1. Update Supabase Passkeys RP ID to match new domain
2. Users must re-register passkeys on new domain
3. Old passkeys will not work across domains

**Example Configuration:**
```
Relying Party Display Name: Knight Watts Admin
Relying Party ID: example.com (no scheme/path)
Origins: https://example.com and https://www.example.com
```

## Role Assignment

**Security Note:** Role assignment is handled through secure admin functions and RLS policies. Never assign roles directly in client code.

Example role assignment (server-side only):
```sql
-- Set user role
UPDATE public.users 
SET role = 'sales_rep'
WHERE email = 'newrep@example.com';
```

### Seed Helper Function

A seed helper function is available for initial role setup:
```sql
SELECT * FROM seed_csuite_roles_by_email();
```

**Important:** This helper:
- Does NOT create Auth users (handle Auth separately)
- Does NOT overwrite existing roles that were manually set
- Should only be used for initial setup or migrations

## Database Migrations

Role-related migrations:
1. `20261125190000_csuite_roles_enums.sql` - Role enum types
2. `20261125190001_csuite_roles_rls.sql` - RLS policies
3. `20261125210000_staff_mgmt_rls.sql` - Staff management and password reset policies

Apply these in order on new instances.

## Implementation Details

### RLS Enforcement

All permissions are enforced through **Row Level Security** policies:
- Users can only read/write data their role permits
- Attempts to access unauthorized data return empty results
- No client-side permission checks are needed

### Sidebar Navigation

The admin sidebar dynamically shows/hides sections based on the user's role. This is UX-only - actual access control is enforced by RLS.

### Role Changes

When a user's role changes:
- Refresh the session to get updated permissions
- RLS policies will automatically reflect new access levels
- No manual permission cache clearing needed
