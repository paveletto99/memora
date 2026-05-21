---
name: typescript-union-types
description: Use when designing, reviewing, refactoring, or explaining TypeScript union types, especially discriminated unions, exhaustive checks, union-based state machines, API response unions, mutually exclusive props, and replacing boolean/optional-field state with safer tagged variants. Do not use for JavaScript-only tasks unless TypeScript union modeling is involved.
---

# TypeScript Union Types Skill

## Goal

Model values as precise finite possibilities. Prefer unions that make illegal states hard or impossible to represent, preserve inference, and force callers to handle every meaningful case.

Use this skill when a task involves any of these signals:

- `A | B`, literal unions, tagged unions, discriminated unions, `Extract`, `Exclude`, `never`
- async/load/error/success states
- API responses, domain events, action objects, commands, notifications, form states, payment states, auth states
- mutually exclusive object shapes or React/component props
- refactoring boolean soup such as `isLoading`, `hasError`, `data?`, `error?`
- exhaustiveness checking in `switch`, `if`, handler maps, or pattern matching libraries

Remember: TypeScript types are structural and erased at runtime. Validate unknown external data before trusting a union.

## Default workflow

1. Inspect the local style first:
   - `tsconfig.json`
   - ESLint config
   - existing discriminant names: commonly `type`, `kind`, `status`, `_tag`, or `state`
   - validation libraries such as Zod, Valibot, ArkType, io-ts, Effect Schema, or custom guards
2. Decide whether the domain is closed or open.
   - Closed: all cases are known inside this codebase. Use discriminated unions and exhaustive checks.
   - Open: new cases may arrive from plugins, external services, version-skewed clients, or unknown JSON. Use runtime validation and an explicit fallback/unknown case.
3. Pick a stable discriminant and keep it literal.
4. Encode each case with exactly the data available in that case.
5. Handle the union with narrowing and exhaustiveness checks. Avoid unsafe casts.
6. Run the closest available checks:
   - `npm run typecheck`, `pnpm typecheck`, `yarn typecheck`, or `tsc --noEmit`
   - `npm run lint` / `pnpm lint`
   - relevant tests
7. If checks cannot run, state the exact command attempted and why it failed.

## Recommended compiler and lint settings

Prefer these when introducing or hardening union-heavy code, unless the repository already has a different standard.

```jsonc
{
  "compilerOptions": {
    "strict": true,
    "strictNullChecks": true,
    "exactOptionalPropertyTypes": true,
    "noUncheckedIndexedAccess": true,
    "useUnknownInCatchVariables": true,
    "noFallthroughCasesInSwitch": true
  }
}
```

```js
// eslint.config.mjs
import tseslint from "typescript-eslint";

export default tseslint.config({
  rules: {
    "@typescript-eslint/switch-exhaustiveness-check": "error",
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-unsafe-assignment": "error",
    "@typescript-eslint/no-unsafe-member-access": "error",
    "@typescript-eslint/no-unsafe-call": "error",
    "@typescript-eslint/no-unsafe-return": "error"
  }
});
```

For exhaustive `switch` checks, prefer explicit `case` coverage. Do not rely on a broad `default` to hide missing cases. Use a `default` only when you need a runtime fallback for impossible or version-skewed values.

## Core principles

### 1. Prefer discriminated unions for object variants

Use a shared literal field to tell TypeScript and readers which variant they have.

```ts
export type RemoteData<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "success"; readonly data: T }
  | { readonly status: "error"; readonly error: Error };

export function renderUser(state: RemoteData<{ name: string }>): string {
  switch (state.status) {
    case "idle":
      return "Not started";
    case "loading":
      return "Loading...";
    case "success":
      return state.data.name;
    case "error":
      return state.error.message;
    default:
      return assertNever(state);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled union member: ${JSON.stringify(value)}`);
}
```

### 2. Replace boolean soup with one state field

Avoid combinations that should not exist.

```ts
// Avoid: this allows contradictory states, such as loading with data and error.
type BadAsyncState<T> = {
  isLoading: boolean;
  data?: T;
  error?: Error;
};

// Prefer: each state has only the data that makes sense for that state.
type AsyncState<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "success"; readonly data: T }
  | { readonly status: "failure"; readonly error: Error; readonly retryable: boolean };
```

### 3. Use `never` for exhaustiveness

When a union is fully handled, the remaining value narrows to `never`. Use that to make future additions fail at compile time.

```ts
type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

function paymentLabel(status: PaymentStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "paid":
      return "Paid";
    case "failed":
      return "Failed";
    case "refunded":
      return "Refunded";
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}
```

For a concise expression-only check, modern TypeScript projects can also use `satisfies never`:

```ts
function paymentLabel(status: PaymentStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "paid":
      return "Paid";
    case "failed":
      return "Failed";
    case "refunded":
      return "Refunded";
  }

  status satisfies never;
  throw new Error(`Unhandled status: ${status}`);
}
```

### 4. Use `as const` and `satisfies` to preserve literals

Use `as const` to derive literal unions from runtime lists.

```ts
export const ORDER_STATUSES = ["draft", "submitted", "fulfilled", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
```

Use `satisfies` when you want validation without widening the value.

```ts
const statusLabels = {
  draft: "Draft",
  submitted: "Submitted",
  fulfilled: "Fulfilled",
  cancelled: "Cancelled"
} satisfies Record<OrderStatus, string>;

export function labelOrder(status: OrderStatus): string {
  return statusLabels[status];
}
```

### 5. Prefer `unknown` at boundaries, then parse or narrow

Do not cast external JSON directly into a union.

```ts
type WebhookEvent =
  | { readonly type: "invoice.paid"; readonly invoiceId: string }
  | { readonly type: "invoice.failed"; readonly invoiceId: string; readonly reason: string };

function isWebhookEvent(value: unknown): value is WebhookEvent {
  if (!value || typeof value !== "object") return false;

  const event = value as Record<string, unknown>;

  if (event.type === "invoice.paid") {
    return typeof event.invoiceId === "string";
  }

  if (event.type === "invoice.failed") {
    return typeof event.invoiceId === "string" && typeof event.reason === "string";
  }

  return false;
}

export function handleWebhook(input: unknown): void {
  if (!isWebhookEvent(input)) {
    throw new Error("Invalid webhook event");
  }

  switch (input.type) {
    case "invoice.paid":
      markPaid(input.invoiceId);
      return;
    case "invoice.failed":
      markFailed(input.invoiceId, input.reason);
      return;
    default:
      assertNever(input);
  }
}

declare function markPaid(invoiceId: string): void;
declare function markFailed(invoiceId: string, reason: string): void;
```

### 6. Use mutually exclusive union branches for props and parameters

Use `never` to forbid fields in the wrong branch.

```ts
type ButtonProps =
  | {
      readonly kind: "button";
      readonly onClick: () => void;
      readonly href?: never;
    }
  | {
      readonly kind: "link";
      readonly href: string;
      readonly onClick?: never;
    };

function Button(props: ButtonProps) {
  if (props.kind === "link") {
    return `<a href="${props.href}">Open</a>`;
  }

  props.onClick();
  return "<button>Open</button>";
}
```

### 7. Use `Extract` and `Exclude` for union utilities

Use them to name a branch or remove a branch without duplicating shapes.

```ts
type CheckoutEvent =
  | { readonly type: "cart.updated"; readonly itemCount: number }
  | { readonly type: "payment.started"; readonly paymentId: string }
  | { readonly type: "payment.failed"; readonly paymentId: string; readonly reason: string }
  | { readonly type: "payment.succeeded"; readonly paymentId: string };

type PaymentEvent = Extract<CheckoutEvent, { readonly type: `payment.${string}` }>;
type NonPaymentEvent = Exclude<CheckoutEvent, PaymentEvent>;
type FailedPaymentEvent = Extract<CheckoutEvent, { readonly type: "payment.failed" }>;
```

### 8. Prefer constructor helpers for complex variants

Constructors preserve invariants and avoid scattered object literals.

```ts
type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

const Result = {
  ok<T>(value: T): Result<T, never> {
    return { ok: true, value };
  },

  err<E>(error: E): Result<never, E> {
    return { ok: false, error };
  }
};

function parsePositiveInt(input: string): Result<number, "empty" | "not_int" | "not_positive"> {
  if (input.length === 0) return Result.err("empty");

  const value = Number(input);
  if (!Number.isInteger(value)) return Result.err("not_int");
  if (value <= 0) return Result.err("not_positive");

  return Result.ok(value);
}
```

### 9. Be careful with handler maps over unions

Handler maps are excellent for mapping a literal union to simple values.

```ts
type Route = "home" | "settings" | "billing";

const routeTitles = {
  home: "Home",
  settings: "Settings",
  billing: "Billing"
} satisfies Record<Route, string>;
```

For branch-specific payload logic, prefer `switch` unless the repository already has a safe `match` helper. TypeScript can struggle to correlate a dynamic key with the exact union branch.

```ts
// Prefer for branch-specific payloads.
function describe(event: CheckoutEvent): string {
  switch (event.type) {
    case "cart.updated":
      return `${event.itemCount} items`;
    case "payment.started":
      return `Payment started: ${event.paymentId}`;
    case "payment.failed":
      return `Payment failed: ${event.reason}`;
    case "payment.succeeded":
      return `Payment succeeded: ${event.paymentId}`;
    default:
      return assertNever(event);
  }
}
```

### 10. Use pattern matching libraries intentionally

A library such as `ts-pattern` can be useful when:

- nested conditions are hard to read with `switch`
- you want expression-style matching
- the repository already accepts the dependency and compile-time cost

Prefer plain `switch` for simple discriminated unions because it is dependency-free, familiar to most TypeScript developers, and works well with ESLint exhaustiveness rules.

```ts
// Example only: use when ts-pattern already exists in the repo.
import { match } from "ts-pattern";

const message = match(state)
  .with({ status: "idle" }, () => "Not started")
  .with({ status: "loading" }, () => "Loading...")
  .with({ status: "success" }, ({ data }) => `Loaded ${data.name}`)
  .with({ status: "error" }, ({ error }) => error.message)
  .exhaustive();
```

## Naming guidance

Choose one discriminant naming style per domain:

- `status`: async/resource lifecycles: `idle`, `loading`, `success`, `error`
- `type`: events, actions, messages: `invoice.paid`, `user.created`
- `kind`: domain shapes: `circle`, `rectangle`, `text`, `image`
- `_tag`: functional TypeScript ecosystems such as Effect/fp-ts-style code
- `state`: finite state machines and workflow states

Prefer exact string literals over enums for lightweight local unions. Use enums only if the repository standard requires them or runtime enum objects are needed.

## Refactoring recipes

### Optional fields to discriminated union

Before:

```ts
type Session = {
  user?: User;
  token?: string;
  expired?: boolean;
};
```

After:

```ts
type Session =
  | { readonly status: "anonymous" }
  | { readonly status: "authenticated"; readonly user: User; readonly token: string }
  | { readonly status: "expired"; readonly user: User };
```

### Nullable aliases to local absence

Prefer keeping the base alias clean and adding absence at the use site.

```ts
// Avoid when absence is not universal to every use.
type UserLookup = User | undefined;

// Prefer.
type UserLookup = User;
function findUser(id: string): UserLookup | undefined {
  // ...
}
```

### Inheritance tree to union

Prefer a union when behavior is mostly data dispatch and the set of variants is known.

```ts
type Notification =
  | { readonly kind: "email"; readonly address: string; readonly subject: string }
  | { readonly kind: "sms"; readonly phone: string; readonly body: string }
  | { readonly kind: "push"; readonly deviceId: string; readonly title: string };
```

### Open event stream to validated known/unknown union

For external events, do not pretend the union is complete forever.

```ts
type KnownEvent =
  | { readonly type: "user.created"; readonly userId: string }
  | { readonly type: "user.deleted"; readonly userId: string };

type UnknownEvent = {
  readonly type: "unknown";
  readonly raw: unknown;
};

type Event = KnownEvent | UnknownEvent;
```

## Review checklist

When reviewing union type changes, verify:

- The union has a clear discriminant if branch-specific object fields exist.
- The discriminant is required, readonly where appropriate, and a literal type.
- Each branch contains only fields valid for that branch.
- There are no unsafe `as SomeUnion` casts at untrusted boundaries.
- External data starts as `unknown` and is parsed/validated/narrowed.
- `switch`/matching logic is exhaustive.
- New union members produce useful compile errors at all handling sites.
- Absence (`null`/`undefined`) is added at the narrowest useful location.
- Types are not over-modeled as unions when a simple primitive or interface is clearer.
- Public APIs distinguish closed domain unions from open external inputs.

## Common anti-patterns

### Optional discriminants

```ts
// Avoid: cannot reliably narrow.
type Shape =
  | { kind?: "circle"; radius: number }
  | { kind?: "square"; sideLength: number };
```

### Widened discriminants

```ts
// Avoid: `type: string` destroys useful narrowing.
type Event = {
  type: string;
  payload: unknown;
};
```

### Overlapping branches without a tag

```ts
// Avoid when branch-specific logic matters.
type ApiResponse<T> =
  | { data?: T; error?: string }
  | { data?: T; warning?: string };
```

### Papering over incomplete handling with `default`

```ts
// Avoid if this is a closed union: new cases silently fall into default.
switch (status) {
  case "paid":
    return "Paid";
  default:
    return "Unknown";
}
```

### Casting instead of constructing

```ts
// Avoid.
const state = { status: "success", data } as AsyncState<User>;

// Prefer.
const state: AsyncState<User> = { status: "success", data };
```

## My default recommendation

For most production TypeScript code, prefer this stack:

1. Discriminated unions with `status`/`type`/`kind`.
2. Plain `switch` for handling.
3. `assertNever` or `satisfies never` for exhaustiveness.
4. `@typescript-eslint/switch-exhaustiveness-check` in CI.
5. `unknown` plus runtime validation at external boundaries.
6. `as const` and `satisfies` for derived literal unions and complete lookup tables.

Reach for `ts-pattern`, Effect `Data.taggedEnum`, or a state-machine library only when the project already uses them or the complexity justifies the dependency.

## References

For references and further reading, see the [sources](./references/sources.md) document.
