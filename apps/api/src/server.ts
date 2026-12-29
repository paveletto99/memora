import { createServer } from "node:http";
import type { Server as HttpServer, IncomingMessage, ServerResponse } from "node:http";
import { ValidationError } from "@memora/core/domain";
import { getLogger, initializeLogger } from "@memora/core/logger";
import { logTapeLoggerLayer } from "@memora/core/runtime";
import type { PersistenceError } from "@memora/db";
import { createDefaultDenseEmbeddingProvider } from "@memora/retrieval";
import type { DenseEmbeddingProvider, MemorySearchService } from "@memora/retrieval";
import { memoraGraphqlTypeDefs } from "@memora/schemas/graphql";
import type { GraphqlCallerIdentity } from "@memora/schemas/graphql";
import { Cause, Context, Effect, Exit, Layer, ManagedRuntime, Predicate, Scope } from "effect";
import { buildSchema, graphql } from "graphql";
import type { ExecutionResult, GraphQLArgs } from "graphql";
import { graphqlErrorStatus, toGraphqlError } from "./graphqlErrors.js";
import { GraphqlRepositories } from "./repositories.js";
import type { ApiRepositories, UnmigratedDatabaseError } from "./repositories.js";
import { apiMemorySearchLayer, injectedMemorySearchLayer } from "./search.js";
import { MemoraGraphqlServices } from "./services.js";
import type { MemoraGraphqlServicesShape } from "./services.js";

export { UnmigratedDatabaseError } from "./repositories.js";
export type { MemoraGraphqlServicesShape } from "./services.js";

const GRAPHQL_PATH = "/graphql";
const HEALTH_PATH = "/health";
export const MEMORA_API_SERVICE_NAME = "memora-api";

const logger = getLogger(["api", "http"]);

const memoraGraphqlSchema = buildSchema(memoraGraphqlTypeDefs);

type ApiRetrievalDependencies = {
  memorySearch?: MemorySearchService;
};

export type GetCaller = (request: IncomingMessage) => GraphqlCallerIdentity | Promise<GraphqlCallerIdentity>;

export type CreateMemoraGraphqlServerOptions = {
  databasePath?: string;
  embeddingProvider?: DenseEmbeddingProvider;
  getCaller?: GetCaller;
  now?: () => Date;
  repositories?: ApiRepositories;
  retrieval?: ApiRetrievalDependencies;
};

export type ExecuteMemoraGraphqlOperationInput = {
  caller: GraphqlCallerIdentity;
  operationName?: string;
  query: string;
  variables?: GraphQLArgs["variableValues"];
};

export type CreatedMemoraGraphqlServer = {
  close(): Promise<void>;
  executeOperation(input: ExecuteMemoraGraphqlOperationInput): Promise<ExecutionResult>;
  listen(options?: { host?: string; port?: number }): Promise<{ host: string; port: number; url: string }>;
  server: HttpServer;
  services: MemoraGraphqlServicesShape;
};

export type StartedMemoraGraphqlServer = CreatedMemoraGraphqlServer & {
  host: string;
  port: number;
  url: string;
};

/** A server from `makeMemoraGraphqlServer`, usable until the scope it was made in closes. */
export type MemoraGraphqlServer = {
  readonly executeOperation: (input: ExecuteMemoraGraphqlOperationInput) => Promise<ExecutionResult>;
  readonly server: HttpServer;
  readonly services: MemoraGraphqlServicesShape;
};

type GraphqlRuntime = ManagedRuntime.ManagedRuntime<MemoraGraphqlServices, UnmigratedDatabaseError | PersistenceError>;

type ListenOptions = { readonly host?: string; readonly port?: number };
type ListeningAddress = { host: string; port: number; url: string };

type IdArguments = { readonly id: unknown };
type ReviewArguments = { readonly id: unknown; readonly reviewNotes?: unknown };
type InputArguments = { readonly input: unknown };
type RunResolver = <A, E>(effect: Effect.Effect<A, E>) => Promise<A>;

/**
 * Builds the GraphQL server in the current scope, without listening yet. Its runtime holds the
 * services and opens the database unless `repositories` are injected, so an unmigrated database fails
 * here with UnmigratedDatabaseError. Closing the scope stops the HTTP server if it listens, then
 * disposes the runtime, which interrupts running resolvers and closes the database it opened.
 */
export const makeMemoraGraphqlServer: (
  options?: CreateMemoraGraphqlServerOptions,
) => Effect.Effect<MemoraGraphqlServer, UnmigratedDatabaseError, Scope.Scope> = Effect.fn("MemoraGraphqlServer.make")(
  function* (options: CreateMemoraGraphqlServerOptions = {}) {
    const runtime: GraphqlRuntime = yield* Effect.acquireRelease(
      Effect.sync(() => ManagedRuntime.make(graphqlRuntimeLayer(options))),
      (runtime) => runtime.disposeEffect,
    );
    const context = yield* runtime.contextEffect.pipe(
      // Startup has always rejected with the error opening the database threw, not a wrapper.
      Effect.catchTag("PersistenceError", (error) => Effect.die(error.cause)),
    );
    const services = Context.get(context, MemoraGraphqlServices);
    const getCaller = options.getCaller ?? (() => resolveCallerFromEnvironment());
    const run: RunResolver = (effect) => runResolver(runtime, effect);
    const executeOperation = (input: ExecuteMemoraGraphqlOperationInput): Promise<ExecutionResult> =>
      graphql({
        operationName: input.operationName,
        rootValue: createRootValue(services, input.caller, run),
        schema: memoraGraphqlSchema,
        source: input.query,
        variableValues: input.variables,
      });
    const server = createServer((request, response) => {
      void handleHttpRequest(request, response, { executeOperation, getCaller });
    });

    yield* Effect.addFinalizer(() => closeHttpServer(server));

    return { executeOperation, server, services };
  },
);

/** Starts accepting requests, on 127.0.0.1:4000 unless told otherwise, until the server's scope closes. */
export const listenMemoraGraphqlServer: (
  server: MemoraGraphqlServer,
  options?: ListenOptions,
) => Effect.Effect<ListeningAddress, Error> = Effect.fn("MemoraGraphqlServer.listen")(function* (
  server: MemoraGraphqlServer,
  options: ListenOptions = {},
) {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 4000;

  yield* listenHttpServer(server.server, port, host);

  return {
    host,
    port,
    url: `http://${host}:${port}${GRAPHQL_PATH}`,
  };
});

export async function createMemoraGraphqlServer(
  options: CreateMemoraGraphqlServerOptions = {},
): Promise<CreatedMemoraGraphqlServer> {
  const scope = Scope.makeUnsafe();
  const created = await Effect.runPromise(
    makeMemoraGraphqlServer(options).pipe(
      Scope.provide(scope),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
    ),
  );

  return {
    close: () => Effect.runPromise(Scope.close(scope, Exit.void)),
    executeOperation: created.executeOperation,
    listen: (listenOptions) => Effect.runPromise(listenMemoraGraphqlServer(created, listenOptions)),
    server: created.server,
    services: created.services,
  };
}

export async function startMemoraGraphqlServer(
  options: CreateMemoraGraphqlServerOptions & { host?: string; port?: number } = {},
): Promise<StartedMemoraGraphqlServer> {
  await initializeLogger({ serviceName: MEMORA_API_SERVICE_NAME });

  const createdServer = await createMemoraGraphqlServer(options);
  const listening = await createdServer.listen({
    host: options.host,
    port: options.port,
  });

  logger.info(`Memora GraphQL API listening on ${listening.url}`);

  return {
    ...createdServer,
    ...listening,
  };
}

function graphqlRuntimeLayer(
  options: CreateMemoraGraphqlServerOptions,
): Layer.Layer<MemoraGraphqlServices, UnmigratedDatabaseError | PersistenceError> {
  const repositories = options.repositories
    ? GraphqlRepositories.layerFromRepositories(options.repositories)
    : GraphqlRepositories.layerFromDatabase(options.databasePath);
  const memorySearch = options.retrieval?.memorySearch
    ? injectedMemorySearchLayer(options.retrieval.memorySearch)
    : apiMemorySearchLayer(options.embeddingProvider ?? createDefaultDenseEmbeddingProvider());

  return MemoraGraphqlServices.layer({ now: options.now }).pipe(
    Layer.provide(memorySearch),
    Layer.provide(repositories),
    Layer.provideMerge(logTapeLoggerLayer),
  );
}

// The root resolvers for one operation. graphql-js calls each with the field's arguments; every field
// of the operation runs as the same caller.
function createRootValue(services: MemoraGraphqlServicesShape, caller: GraphqlCallerIdentity, run: RunResolver) {
  return {
    approveMemory: ({ id, reviewNotes }: ReviewArguments) => run(services.approveMemory(id, caller, reviewNotes)),
    approveSkill: ({ id, reviewNotes }: ReviewArguments) => run(services.approveSkill(id, caller, reviewNotes)),
    auditEvents: ({ input }: InputArguments) => run(services.auditEvents(input, caller)),
    createMemoryArtifact: ({ input }: InputArguments) => run(services.createMemoryArtifact(input, caller)),
    createMemoryCandidate: ({ input }: InputArguments) => run(services.createMemoryCandidate(input, caller)),
    createSkillVersion: ({ input }: InputArguments) => run(services.createSkillVersion(input, caller)),
    deprecateMemory: ({ id }: IdArguments) => run(services.deprecateMemory(id, caller)),
    deprecateSkill: ({ id, reviewNotes }: ReviewArguments) => run(services.deprecateSkill(id, caller, reviewNotes)),
    dismissMemoryConflict: ({ input }: InputArguments) => run(services.dismissMemoryConflict(input, caller)),
    enqueueMemoryCandidateExtractionJob: ({ input }: InputArguments) =>
      run(services.enqueueMemoryCandidateExtractionJob(input, caller)),
    enqueueMemoryIndexingJobs: ({ input }: InputArguments) => run(services.enqueueMemoryIndexingJobs(input, caller)),
    jobRun: ({ id }: IdArguments) => run(services.jobRun(id, caller)),
    jobRuns: ({ input }: InputArguments) => run(services.jobRuns(input, caller)),
    memory: ({ id }: IdArguments) => run(services.memory(id, caller)),
    memoryArtifact: ({ id }: IdArguments) => run(services.memoryArtifact(id, caller)),
    memoryArtifacts: ({ input }: InputArguments) => run(services.memoryArtifacts(input, caller)),
    memoryConflict: ({ id }: IdArguments) => run(services.memoryConflict(id, caller)),
    memoryConflicts: ({ input }: InputArguments) => run(services.memoryConflicts(input, caller)),
    rejectMemory: ({ id, reviewNotes }: ReviewArguments) => run(services.rejectMemory(id, caller, reviewNotes)),
    rejectSkill: ({ id, reviewNotes }: ReviewArguments) => run(services.rejectSkill(id, caller, reviewNotes)),
    resolveMemoryConflict: ({ input }: InputArguments) => run(services.resolveMemoryConflict(input, caller)),
    retrievalTrace: ({ id }: IdArguments) => run(services.retrievalTrace(id, caller)),
    retrievalTraces: ({ input }: InputArguments) => run(services.retrievalTraces(input, caller)),
    searchMemories: ({ input }: InputArguments) => run(services.searchMemories(input, caller)),
    skill: ({ id }: IdArguments) => run(services.skill(id, caller)),
    skills: ({ input }: InputArguments) => run(services.skills(input, caller)),
    updateMemoryCandidate: ({ input }: InputArguments) => run(services.updateMemoryCandidate(input, caller)),
  };
}

// Runs a resolver's effect on the server runtime. A failure is thrown as the GraphQL error clients see.
async function runResolver<A, E>(runtime: GraphqlRuntime, effect: Effect.Effect<A, E>): Promise<A> {
  const exit = await runtime.runPromiseExit(effect);

  if (Exit.isFailure(exit)) {
    throw toGraphqlError(Cause.squash(exit.cause));
  }

  return exit.value;
}

async function handleHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: {
    executeOperation(input: ExecuteMemoraGraphqlOperationInput): Promise<ExecutionResult>;
    getCaller: GetCaller;
  },
): Promise<void> {
  const requestUrl = new URL(request.url ?? "/", "http://localhost");

  if (request.method === "GET" && requestUrl.pathname === HEALTH_PATH) {
    sendJson(response, 200, { status: "ok" });
    return;
  }

  if (requestUrl.pathname !== GRAPHQL_PATH) {
    sendJson(response, 404, {
      errors: [{ message: `Unknown endpoint ${requestUrl.pathname}.` }],
    });
    return;
  }

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, {
      errors: [{ message: "Only POST is supported for GraphQL requests." }],
    });
    return;
  }

  try {
    const body = await readRequestBody(request);
    const operation = parseGraphqlHttpRequest(body);
    const caller = await options.getCaller(request);
    const result = await options.executeOperation({ caller, ...operation });

    sendJson(response, 200, result);
  } catch (error) {
    const graphqlError = toGraphqlError(error);

    sendJson(response, graphqlErrorStatus(graphqlError), {
      errors: [
        {
          extensions: graphqlError.extensions,
          message: graphqlError.message,
        },
      ],
    });
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function listenHttpServer(server: HttpServer, port: number, host: string): Effect.Effect<void, Error> {
  return Effect.callback<void, Error>((resume) => {
    const handleError = (error: Error): void => {
      server.off("error", handleError);
      resume(Effect.fail(error));
    };

    server.once("error", handleError);
    server.listen(port, host, () => {
      server.off("error", handleError);
      resume(Effect.void);
    });
  });
}

// Stops accepting connections and waits for open requests to finish. A server that never listened
// has nothing to close.
function closeHttpServer(server: HttpServer): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    if (!server.listening) {
      resume(Effect.void);
      return;
    }

    server.close((error) => {
      resume(error ? Effect.die(error) : Effect.void);
    });
  });
}

function parseGraphqlHttpRequest(body: string): Omit<ExecuteMemoraGraphqlOperationInput, "caller"> {
  let parsedBody: unknown;

  try {
    parsedBody = JSON.parse(body);
  } catch {
    throw new ValidationError({ message: "GraphQL request body must be valid JSON." });
  }

  if (!Predicate.isObject(parsedBody)) {
    throw new ValidationError({ message: "GraphQL request body must be a JSON object." });
  }

  if (!isNonEmptyString(parsedBody.query)) {
    throw new ValidationError({ message: "GraphQL request body must include a query string." });
  }

  if (parsedBody.operationName !== undefined && !isNonEmptyString(parsedBody.operationName)) {
    throw new ValidationError({ message: "operationName must be a non-empty string when provided." });
  }

  if (parsedBody.variables !== undefined && !Predicate.isObject(parsedBody.variables)) {
    throw new ValidationError({ message: "variables must be a JSON object when provided." });
  }

  return {
    operationName: typeof parsedBody.operationName === "string" ? parsedBody.operationName.trim() : undefined,
    query: parsedBody.query.trim(),
    variables: parsedBody.variables,
  };
}

function readRequestBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";

    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      resolve(body);
    });
    request.on("error", reject);
  });
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.statusCode = statusCode;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(JSON.stringify(payload));
}

export function resolveCallerFromEnvironment(environment: NodeJS.ProcessEnv = process.env): GraphqlCallerIdentity {
  const userId =
    normalizeOptionalString(environment.MEMORA_API_USER_ID) ??
    normalizeOptionalString(environment.MEMORA_USER_ID) ??
    "graphql-user";

  return {
    projectIds: parseCommaSeparatedList(environment.MEMORA_API_PROJECT_IDS ?? environment.MEMORA_PROJECT_IDS),
    teamId:
      normalizeOptionalString(environment.MEMORA_API_TEAM_ID) ?? normalizeOptionalString(environment.MEMORA_TEAM_ID),
    userId,
  };
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const normalizedValue = value.trim();
  return normalizedValue.length > 0 ? normalizedValue : undefined;
}

function parseCommaSeparatedList(value: string | undefined): Array<string> {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}
