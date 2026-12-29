import { startTelemetry } from "@memora/core/telemetry";

const DEFAULT_WORKER_SERVICE_NAME = "apps-worker";

export type StartWorkerTelemetryOptions = {
  serviceName?: string;
  serviceVersion?: string;
};

export function startWorkerTelemetry(options: StartWorkerTelemetryOptions = {}): void {
  if (process.env.MEMORA_WORKER_TELEMETRY_ENABLED === "false") {
    return;
  }

  startTelemetry({
    serviceName: resolveWorkerServiceName(options.serviceName),
    serviceVersion: options.serviceVersion ?? process.env.npm_package_version ?? "0.0.0",
  });
}

export function resolveWorkerServiceName(serviceName?: string): string {
  return (
    serviceName?.trim() ||
    process.env.OTEL_SERVICE_NAME?.trim() ||
    process.env.MEMORA_WORKER_SERVICE_NAME?.trim() ||
    DEFAULT_WORKER_SERVICE_NAME
  );
}
