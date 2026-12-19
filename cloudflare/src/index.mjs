import { WorkerEntrypoint } from "cloudflare:workers";
import worker from "./worker-core.mjs";
import {
  XaiGateway as XaiGatewayCore,
  JournalGateway as JournalGatewayCore,
  SnapshotGateway as SnapshotGatewayCore,
  ExecutionGateway as ExecutionGatewayCore,
  VerificationGateway as VerificationGatewayCore,
} from "./internal-gateways.mjs";
import { GitHubReadGateway as GitHubReadGatewayCore } from "./github-read-gateway.mjs";

export class XaiGateway extends WorkerEntrypoint {
  fetch(request) { return new XaiGatewayCore(this.ctx, this.env).fetch(request); }
}
export class JournalGateway extends WorkerEntrypoint {
  fetch(request) { return new JournalGatewayCore(this.ctx, this.env).fetch(request); }
}
export class SnapshotGateway extends WorkerEntrypoint {
  fetch(request) { return new SnapshotGatewayCore(this.ctx, this.env).fetch(request); }
}
export class ExecutionGateway extends WorkerEntrypoint {
  fetch(request) { return new ExecutionGatewayCore(this.ctx, this.env).fetch(request); }
}
export class VerificationGateway extends WorkerEntrypoint {
  fetch(request) { return new VerificationGatewayCore(this.ctx, this.env).fetch(request); }
}
export class GitHubReadGateway extends WorkerEntrypoint {
  fetch(request) { return new GitHubReadGatewayCore(this.ctx, this.env).fetch(request); }
}

export {
  NgenExecutionContainer,
  NgenVerificationContainer,
  NgenWorkJournal,
} from "./worker-core.mjs";
export { NgenWorkRuntime } from "./work-runtime-do.mjs";
export { NgenBrowserSession } from "./browser-session-do.mjs";

export default worker;
