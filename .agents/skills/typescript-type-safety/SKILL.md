---
name: typescript-type-safety
description: Use when designing, reviewing, refactoring, or explaining advanced TypeScript types: branded types, discriminated unions, generics, `satisfies`, utility types, mapped/conditional/template literal types, strict typing, and replacing unsafe `any`/assertions. Do not use for plain JavaScript-only tasks or runtime-only debugging unless TypeScript types are involved.
---

# TypeScript Type Safety Skill

## Goal

Produce TypeScript that is precise, maintainable, and runtime-honest. Prefer types that encode domain invariants, preserve inference, and make invalid states difficult or impossible to represent.

Remember: TypeScript types are structural and erased at runtime. Never assume a type alias, interface, brand, generic, or union exists at runtime unless code validates it.

## Default workflow

1. Inspect the local project style before changing types:
   - `package.json` scripts
   - `tsconfig.json`
   - ESLint configuration
   - existing type naming, validation libraries, and test patterns
2. Prefer the smallest type change that improves safety without making call sites noisy.
3. Replace unsafe casts with narrowing, parsing, validation, or generic constraints.
4. Preserve inference at public API boundaries. Avoid annotations that widen useful literals.
5. After edits, run the closest available checks, commonly:
   - `npm run typecheck`, `pnpm typecheck`, or `tsc --noEmit`
   - `npm run lint` / `pnpm lint`
   - relevant tests
6. If checks cannot run, state the exact command attempted and why it failed.

## Project defaults to prefer

For application code, prefer strict compiler settings unless the repo explicitly differs:

```jsonc
{
  "compilerOptions": {
    "strict": true,
    "noImplicitOverride": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "useUnknownInCatchVariables": true,
    "noFallthroughCasesInSwitch": true
  }
}
```

For linting, prefer type-aware safety rules when the repo can afford type-aware ESLint performance:

```js
// eslint.config.mjs
import tseslint from "typescript-eslint";

export default tseslint.config({
  rules: {
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-unsafe-assignment": "error",
    "@typescript-eslint/no-unsafe-member-access": "error",
    "@typescript-eslint/no-unsafe-call": "error",
    "@typescript-eslint/no-unsafe-return": "error",
    "@typescript-eslint/no-unsafe-type-assertion": "error"
  }
});
```

## Core rules

### 1. Prefer `unknown` over `any`

Use `unknown` at untrusted boundaries, then narrow.

```ts
function parseJson(input: string): unknown {
  return JSON.parse(input) as unknown;
}

type User = {
  id: string;
  email: string;
};

function isUser(value: unknown): value is User {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Record<string, unknown>).id === "string" &&
    typeof (value as Record<string, unknown>).email === "string"
  );
}

const data = parseJson('{"id":"u_1","email":"p@example.com"}');

if (!isUser(data)) {
  throw new Error("Invalid user payload");
}

// data is User here
sendWelcomeEmail(data.email);
```

Avoid:

```ts
const data: any = JSON.parse(input);
sendWelcomeEmail(data.email); // unchecked
```

### 2. Use discriminated unions for state

Prefer explicit variants over bags of optional fields.

```ts
type LoadState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; error: Error };

function renderUser(state: LoadState<User>): string {
  switch (state.status) {
    case "idle":
      return "Not started";
    case "loading":
      return "Loading...";
    case "success":
      return state.data.email;
    case "error":
      return state.error.message;
    default:
      return assertNever(state);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unexpected variant: ${JSON.stringify(value)}`);
}
```

Avoid:

```ts
type BadLoadState<T> = {
  loading?: boolean;
  data?: T;
  error?: Error;
};
```

The bad version allows impossible states such as `{ loading: true, data, error }`.

### 3. Use `satisfies` to validate shape without widening literals

Use `satisfies` for config maps, route tables, feature flags, translation keys, and registry objects.

```ts
type RouteName = "home" | "settings" | "profile";

type RouteConfig = {
  path: `/${string}`;
  requiresAuth: boolean;
};

const routes = {
  home: { path: "/", requiresAuth: false },
  settings: { path: "/settings", requiresAuth: true },
  profile: { path: "/users/me", requiresAuth: true }
} satisfies Record<RouteName, RouteConfig>;

// Preserves the literal "/settings", instead of widening everything too early.
const settingsPath = routes.settings.path;
```

Prefer this over annotating the whole value when callers benefit from literal inference.

### 4. Use brands for validated domain strings/numbers

Use a brand when two values share the same runtime type but must not be mixed.

```ts
type Brand<T, Name extends string> = T & { readonly __brand: Name };

type AbsolutePath = Brand<string, "AbsolutePath">;
type RelativePath = Brand<string, "RelativePath">;

function asAbsolutePath(path: string): AbsolutePath {
  if (!path.startsWith("/")) {
    throw new Error(`Expected absolute path, got: ${path}`);
  }
  return path as AbsolutePath;
}

function readProjectFile(path: AbsolutePath): string {
  return readFile(path);
}

readProjectFile(asAbsolutePath("/tmp/config.json"));

// @ts-expect-error plain strings are not known to be absolute
readProjectFile("tmp/config.json");
```

Branding rule: only construct a branded value in a small validator/parser/factory function. Do not scatter `as AbsolutePath` across business logic.

### 5. Prefer generics when the output depends on the input

Generics preserve relationships. `any` and broad unions lose them.

```ts
function first<T>(items: readonly T[]): T | undefined {
  return items[0];
}

const n = first([1, 2, 3]);
// n: number | undefined

const s = first(["a", "b"] as const);
// s: "a" | "b" | undefined
```

Use constraints when you need a capability:

```ts
function getById<T extends { id: string }>(items: readonly T[], id: string): T | undefined {
  return items.find((item) => item.id === id);
}
```

### 6. Prefer type derivation over duplicated types

Derive types from source-of-truth values or APIs when practical.

```ts
const roles = ["admin", "editor", "viewer"] as const;
type Role = (typeof roles)[number];

const permissions = {
  admin: ["read", "write", "delete"],
  editor: ["read", "write"],
  viewer: ["read"]
} as const satisfies Record<Role, readonly string[]>;

type Permission = (typeof permissions)[Role][number];
```

### 7. Use utility types, but do not hide intent

Built-ins are good for common transformations:

```ts
type CreateUserInput = Pick<User, "email" | "name">;
type UpdateUserInput = Partial<CreateUserInput>;
type PublicUser = Omit<User, "passwordHash">;
type UserId = User["id"];
type AsyncUser = Awaited<ReturnType<typeof fetchUser>>;
```

If a utility stack becomes cryptic, name the concept:

```ts
// Hard to read at every call site
type X = Partial<Omit<User, "id" | "createdAt">>;

// Better
type UserPatch = Partial<Omit<User, "id" | "createdAt">>;
```

### 8. Use mapped and template literal types for small, finite transformations

Good for event names, getter APIs, form fields, and route names.

```ts
type Events<T extends object> = {
  [K in keyof T & string as `${K}Changed`]: (value: T[K]) => void;
};

type UserEvents = Events<{
  email: string;
  age: number;
}>;

const handlers: UserEvents = {
  emailChanged: (email) => email.toLowerCase(),
  ageChanged: (age) => age.toFixed(0)
};
```

Avoid generating very large string unions in the type system. Prefer code generation for large route, translation, or schema unions.

### 9. Keep type-level programming readable

For conditional types, use clear names and constrain inputs.

```ts
type ElementOf<T> = T extends readonly (infer Item)[] ? Item : never;

type ApiResponse<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

type UnwrapApiResponse<T> = T extends { ok: true; value: infer Value }
  ? Value
  : never;
```

Avoid clever recursive types unless there is a strong payoff. They can slow the compiler and confuse maintainers.

### 10. Prefer narrowing over unsafe assertions

Use type guards and assertion functions.

```ts
function assertIsError(value: unknown): asserts value is Error {
  if (!(value instanceof Error)) {
    throw new Error("Expected Error");
  }
}

try {
  await runJob();
} catch (error) {
  assertIsError(error);
  logger.error(error.message);
}
```

Avoid:

```ts
catch (error) {
  logger.error((error as Error).message);
}
```

### 11. Use `as const` intentionally

Use `as const` for literal registries and readonly tuples.

```ts
const HTTP_METHODS = ["GET", "POST", "PUT", "DELETE"] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];
```

Do not use `as const` to silence legitimate mutability errors. If mutation is intended, model mutation explicitly.

### 12. Use interfaces and type aliases consistently

Common convention:

- Use `interface` for object shapes intended to be implemented or augmented.
- Use `type` for unions, intersections, mapped types, conditional types, tuples, brands, and aliases of primitives.
- Follow the repository's existing convention when it is consistent.

```ts
interface UserRepository {
  findById(id: UserId): Promise<User | null>;
}

type UserId = Brand<string, "UserId">;

type RepositoryResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "not_found" | "db_error" };
```

## Review checklist

When reviewing TypeScript type changes, check:

- Does this remove or reduce `any`?
- Are runtime boundaries validated before types are trusted?
- Are impossible states represented as impossible?
- Are brands constructed only through safe factories?
- Did `satisfies` preserve useful inference where object shape validation was needed?
- Are assertions replaced with guards where possible?
- Are generics preserving input/output relationships?
- Are mapped/conditional/template literal types small and understandable?
- Are new utilities named by domain concept rather than clever mechanics?
- Did typecheck/lint/tests run?

## Common refactor recipes

### Refactor optional-state object to discriminated union

Before:

```ts
type Payment = {
  status: "pending" | "paid" | "failed";
  transactionId?: string;
  failureReason?: string;
};
```

After:

```ts
type Payment =
  | { status: "pending" }
  | { status: "paid"; transactionId: string }
  | { status: "failed"; failureReason: string };
```

### Refactor unsafe dictionary access

Before:

```ts
const user = usersById[id];
return user.email;
```

After:

```ts
const user = usersById[id];
if (!user) {
  throw new Error(`Unknown user id: ${id}`);
}
return user.email;
```

### Refactor stringly API to template literal type

```ts
type Resource = "users" | "projects";
type ApiPath = `/api/${Resource}/${string}`;

function get(path: ApiPath) {
  return fetch(path);
}

get("/api/users/123");

// @ts-expect-error typo in resource name
get("/api/user/123");
```

### Refactor overloaded API to generic conditional type only when it improves clarity

```ts
type LabelInput = string | number;

type LabelFor<T extends LabelInput> = T extends number
  ? { id: number }
  : { name: string };

function createLabel<T extends LabelInput>(input: T): LabelFor<T> {
  if (typeof input === "number") {
    return { id: input } as LabelFor<T>;
  }
  return { name: input } as LabelFor<T>;
}
```

Use overloads instead if they are clearer at the public API boundary.

## Anti-patterns

Avoid these unless there is a documented reason:

```ts
// 1. Type assertion to avoid validation
const user = payload as User;

// 2. Double assertion
const user = payload as unknown as User;

// 3. Generic that does not relate values
function parse<T>(input: string): T {
  return JSON.parse(input) as T;
}

// 4. Broad object types that erase useful structure
function save(value: object) {}

// 5. Boolean flags that create invalid combinations
function request(url: string, isPost: boolean, hasBody: boolean) {}
```

Prefer:

```ts
function parseUser(input: string): User {
  const value: unknown = JSON.parse(input);
  if (!isUser(value)) {
    throw new Error("Invalid user");
  }
  return value;
}

type RequestOptions =
  | { method: "GET" }
  | { method: "POST"; body: unknown };
```

## Output style

When explaining changes:

- State the type-safety problem in one sentence.
- Show the minimal code change.
- Explain how the new type prevents a real bug.
- Mention any runtime validation added or still missing.
- Mention verification commands run.

When producing code:

- Keep examples compilable.
- Prefer `readonly` inputs when functions do not mutate arrays/objects.
- Use `// @ts-expect-error` for intentional negative type tests.
- Avoid adding dependencies for types alone unless the repo already uses them.
