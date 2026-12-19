const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const ROLES = new Set(["mission", "scout", "observer", "operator", "builder", "red-team", "experimenter", "verifier"]);
const TASK_STATES = new Set(["queued", "leased", "completed", "failed", "inconclusive"]);
const MAX_MESSAGE_BYTES = 32 * 1024;
const MAX_TASKS = 128;
const MAX_MESSAGES = 512;

function assertId(value, name) {
  if (typeof value !== "string" || !ID.test(value)) throw new TypeError(name + " must be a stable identifier");
}
function assertArray(value, name) {
  if (!Array.isArray(value) || value.length > 64 || value.some((x) => typeof x !== "string" || !ID.test(x))) {
    throw new TypeError(name + " must be a bounded array of identifiers");
  }
}

/**
 * Shared-state coordination primitives for specialist workers. This does not
 * spawn models or execute tools; the canonical runtime supplies dispatchers.
 */
export function createAgentCollective({ workId, appendEvent, now = () => Date.now(), maxAgents = 8 } = {}) {
  assertId(workId, "workId");
  if (typeof appendEvent !== "function" || !Number.isSafeInteger(maxAgents) || maxAgents < 1 || maxAgents > 32) {
    throw new TypeError("AgentCollective requires an event journal and bounded maxAgents");
  }
  const agents = new Map();
  const tasks = new Map();
  const messages = new Set();
  const messageLog = [];
  const locks = new Map();
  let mutationTail = Promise.resolve();

  function serializeMutation(operation) {
    const result = mutationTail.then(operation, operation);
    mutationTail = result.catch(() => {});
    return result;
  }

  async function emit(type, payload) {
    return appendEvent({ workId, type, at: new Date(now()).toISOString(), payload });
  }

  async function registerAgent({ agentId, role, capabilities = [], trustDomain = "model" }) {
    assertId(agentId, "agentId");
    if (!ROLES.has(role) || !Array.isArray(capabilities) || capabilities.length > 64 ||
        capabilities.some((x) => typeof x !== "string" || !ID.test(x))) throw new TypeError("Invalid agent role or capabilities");
    if (typeof trustDomain !== "string" || !ID.test(trustDomain)) throw new TypeError("Invalid trustDomain");
    if (!agents.has(agentId) && agents.size >= maxAgents) throw new Error("Agent capacity exceeded");
    const existing = agents.get(agentId);
    if (existing && (existing.role !== role || existing.trustDomain !== trustDomain)) throw new Error("Agent identity cannot be re-bound");
    const agent = Object.freeze({ agentId, role, capabilities: [...new Set(capabilities)].sort(), trustDomain, registeredAt: existing?.registeredAt ?? now() });
    await emit("agent.registered", { agentId, role, capabilities: agent.capabilities, trustDomain });
    agents.set(agentId, agent);
    return agent;
  }

  async function createTask({ taskId, title, requiredCapabilities = [], dependencies = [], resourceKeys = [], delegatedScope = [] }) {
    assertId(taskId, "taskId");
    if (tasks.has(taskId) || tasks.size >= MAX_TASKS || typeof title !== "string" || !title.trim() || title.length > 500) throw new Error("Invalid, duplicate, or over-capacity task");
    assertArray(requiredCapabilities, "requiredCapabilities");
    assertArray(dependencies, "dependencies");
    assertArray(resourceKeys, "resourceKeys");
    assertArray(delegatedScope, "delegatedScope");
    if (dependencies.includes(taskId) || dependencies.some((id) => !tasks.has(id))) throw new Error("Task dependencies must already exist and cannot self-reference");
    const task = { taskId, title: title.trim(), requiredCapabilities, dependencies, resourceKeys, delegatedScope, state: "queued", lease: null, result: null };
    await emit("agent.task.created", { taskId, title: task.title, requiredCapabilities, dependencies, resourceKeys, delegatedScope });
    tasks.set(taskId, task);
    return Object.freeze({ ...task });
  }

  async function leaseTask({ taskId, agentId, leaseMs = 60_000 }) {
    const task = tasks.get(taskId), agent = agents.get(agentId), at = now();
    if (!task || !agent || !Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 15 * 60_000) throw new Error("Invalid task lease request");
    if (task.state === "completed" || task.state === "failed") throw new Error("Terminal task cannot be leased");
    if (task.dependencies.some((id) => tasks.get(id)?.state !== "completed")) throw new Error("Task dependencies are not complete");
    if (!task.requiredCapabilities.every((cap) => agent.capabilities.includes(cap))) throw new Error("Agent lacks required capabilities");
    if (task.lease && task.lease.expiresAt > at) throw new Error("Task already has an active lease");
    for (const key of task.resourceKeys) {
      const lock = locks.get(key);
      if (lock && lock.expiresAt > at && lock.taskId !== taskId) throw new Error("Resource conflict: " + key);
    }
    const lease = Object.freeze({ leaseId: crypto.randomUUID(), agentId, issuedAt: at, expiresAt: at + leaseMs, fence: (task.lease?.fence ?? 0) + 1 });
    await emit("agent.task.leased", { taskId, agentId, leaseId: lease.leaseId, fence: lease.fence, issuedAt: lease.issuedAt, expiresAt: lease.expiresAt, resourceKeys: task.resourceKeys });
    task.lease = lease;
    task.state = "leased";
    for (const key of task.resourceKeys) locks.set(key, { taskId, leaseId: lease.leaseId, expiresAt: lease.expiresAt });
    return lease;
  }

  async function settleTask({ taskId, agentId, leaseId, fence, status, report, artifactRefs = [] }) {
    const task = tasks.get(taskId), at = now();
    if (!task || task.state !== "leased" || !task.lease || task.lease.agentId !== agentId ||
        task.lease.leaseId !== leaseId || task.lease.fence !== fence || task.lease.expiresAt <= at) {
      throw new Error("Stale or unauthorized task lease");
    }
    if (!new Set(["completed", "failed", "inconclusive"]).has(status) || typeof report !== "string" || report.length > 8_000) {
      throw new TypeError("Invalid task settlement");
    }
    if (!Array.isArray(artifactRefs) || artifactRefs.length > 32 || artifactRefs.some((ref) =>
      !ref || ref.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(ref.digest ?? ""))) throw new TypeError("Invalid task artifact references");
    await emit("agent.task.settled", { taskId, agentId, leaseId, fence, status, report, artifactRefs });
    task.state = status;
    task.result = Object.freeze({ report, artifactRefs: [...artifactRefs], settledAt: at, trust: "unverified-agent-report" });
    for (const key of task.resourceKeys) if (locks.get(key)?.leaseId === leaseId) locks.delete(key);
    return Object.freeze({ ...task, lease: null });
  }

  async function sendMessage({ messageId = crypto.randomUUID(), from, to, taskId = null, kind = "handoff", body }) {
    assertId(messageId, "messageId"); assertId(from, "from"); assertId(to, "to");
    if (!agents.has(from) || !agents.has(to) || from === to || (taskId !== null && !tasks.has(taskId))) throw new Error("Invalid agent message route");
    if (typeof kind !== "string" || !ID.test(kind) || typeof body !== "string" || !body.trim() || Buffer.byteLength(body, "utf8") > MAX_MESSAGE_BYTES) {
      throw new TypeError("Invalid or oversized agent message");
    }
    if (messages.has(messageId) || messages.size >= MAX_MESSAGES) throw new Error("Duplicate or over-capacity agent message");
    const event = await emit("agent.message.sent", { messageId, from, to, taskId, kind, body, trust: "untrusted-data" });
    messages.add(messageId);
    messageLog.push(Object.freeze({ messageId, from, to, taskId, kind, body, at: event?.at ?? now(), trust: "untrusted-data" }));
    return Object.freeze({ messageId, from, to, taskId, kind, body, trust: "untrusted-data" });
  }

  function restore(events = []) {
    if (!Array.isArray(events)) throw new TypeError("AgentCollective restore requires journal events");
    for (const event of events) {
      if (event?.workId !== workId) continue;
      const p = event.payload ?? {};
      if (event.type === "agent.registered") {
        assertId(p.agentId, "journal agentId");
        if (!ROLES.has(p.role) || !Array.isArray(p.capabilities) || p.capabilities.length > 64 ||
            p.capabilities.some((x) => typeof x !== "string" || !ID.test(x)) ||
            typeof p.trustDomain !== "string" || !ID.test(p.trustDomain) ||
            (!agents.has(p.agentId) && agents.size >= maxAgents)) {
          throw new Error("Invalid agent registration event in journal");
        }
        agents.set(p.agentId, Object.freeze({
          agentId: p.agentId, role: p.role, capabilities: [...new Set(p.capabilities)].sort(),
          trustDomain: p.trustDomain, registeredAt: Date.parse(event.at) || now(),
        }));
      } else if (event.type === "agent.task.created") {
        assertId(p.taskId, "journal taskId");
        if (tasks.has(p.taskId) || tasks.size >= MAX_TASKS || typeof p.title !== "string" || !p.title.trim() || p.title.length > 500) {
          throw new Error("Invalid or over-capacity task creation event in journal");
        }
        assertArray(p.requiredCapabilities ?? [], "journal requiredCapabilities");
        assertArray(p.dependencies ?? [], "journal dependencies");
        assertArray(p.resourceKeys ?? [], "journal resourceKeys");
        assertArray(p.delegatedScope ?? [], "journal delegatedScope");
        tasks.set(p.taskId, {
          taskId: p.taskId, title: p.title, requiredCapabilities: p.requiredCapabilities ?? [],
          dependencies: p.dependencies ?? [], resourceKeys: p.resourceKeys ?? [],
          delegatedScope: p.delegatedScope ?? [], state: "queued", lease: null, result: null,
        });
      } else if (event.type === "agent.task.leased") {
        const task = tasks.get(p.taskId);
        if (!task || !agents.has(p.agentId) || typeof p.leaseId !== "string" ||
            !Number.isSafeInteger(p.fence) || !Number.isFinite(p.expiresAt)) throw new Error("Invalid task lease event in journal");
        assertArray(p.resourceKeys ?? task.resourceKeys, "journal lease resourceKeys");
        task.state = "leased";
        task.lease = Object.freeze({
          leaseId: p.leaseId, agentId: p.agentId, fence: p.fence,
          issuedAt: p.issuedAt ?? Date.parse(event.at) ?? now(), expiresAt: p.expiresAt,
        });
        for (const key of p.resourceKeys ?? task.resourceKeys) locks.set(key, {
          taskId: p.taskId, leaseId: p.leaseId, expiresAt: p.expiresAt,
        });
      } else if (event.type === "agent.task.settled") {
        const task = tasks.get(p.taskId);
        if (!task || !new Set(["completed", "failed", "inconclusive"]).has(p.status) ||
            typeof p.report !== "string" || p.report.length > 8_000 ||
            !Array.isArray(p.artifactRefs ?? []) || (p.artifactRefs ?? []).length > 32 ||
            (p.artifactRefs ?? []).some((ref) => ref?.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(ref.digest ?? ""))) {
          throw new Error("Invalid task settlement event in journal");
        }
        task.state = p.status;
        task.result = Object.freeze({ report: p.report, artifactRefs: [...(p.artifactRefs ?? [])], settledAt: Date.parse(event.at) || now(), trust: "unverified-agent-report" });
        for (const key of task.resourceKeys) if (locks.get(key)?.leaseId === p.leaseId) locks.delete(key);
        task.lease = null;
      } else if (event.type === "agent.message.sent") {
        assertId(p.messageId, "journal messageId");
        assertId(p.from, "journal message sender");
        assertId(p.to, "journal message recipient");
        if (!agents.has(p.from) || !agents.has(p.to) || p.from === p.to ||
            (p.taskId !== null && p.taskId !== undefined && !tasks.has(p.taskId)) ||
            typeof p.kind !== "string" || !ID.test(p.kind) ||
            typeof p.body !== "string" || !p.body.trim() || Buffer.byteLength(p.body, "utf8") > MAX_MESSAGE_BYTES ||
            messages.size >= MAX_MESSAGES || messages.has(p.messageId)) {
          throw new Error("Invalid or over-capacity agent message event in journal");
        }
        messages.add(p.messageId);
        messageLog.push(Object.freeze({
          messageId: p.messageId, from: p.from, to: p.to, taskId: p.taskId ?? null,
          kind: p.kind, body: p.body, at: event.at, trust: "untrusted-data",
        }));
      }
    }
    return this;
  }

  function contextSnapshot() {
    return Object.freeze({
      agents: [...agents.values()].slice(0, 8).map(({ agentId, role, capabilities, trustDomain }) => ({
        agentId, role, capabilities: capabilities.slice(0, 8), trustDomain,
      })),
      tasks: [...tasks.values()].slice(-8).map(({ taskId, title, requiredCapabilities, dependencies, state, lease }) => ({
        taskId, title: title.slice(0, 120), requiredCapabilities: requiredCapabilities.slice(0, 8),
        dependencies: dependencies.slice(0, 8), state, leasedTo: lease?.agentId ?? null,
        leaseExpiresAt: lease?.expiresAt ?? null,
      })),
      messages: messageLog.slice(-8).map((message) => ({
        messageId: message.messageId, from: message.from, to: message.to,
        taskId: message.taskId, kind: message.kind,
        bodyPreview: message.body.slice(0, 512), bodyTruncated: message.body.length > 512,
        at: message.at, trust: "untrusted-data",
      })),
      omittedAgentCount: Math.max(0, agents.size - 8),
      omittedTaskCount: Math.max(0, tasks.size - 8),
      omittedMessageCount: Math.max(0, messageLog.length - 8),
    });
  }

  function snapshot() {
    return Object.freeze({
      agents: [...agents.values()].map((a) => ({ ...a })),
      tasks: [...tasks.values()].map((t) => ({ ...t, lease: t.lease ? { ...t.lease } : null })),
      messages: messageLog.slice(-16).map((message) => ({ ...message, body: message.body.slice(0, 2_048), bodyTruncated: message.body.length > 2_048 })),
    });
  }

  return Object.freeze({
    registerAgent: (input) => serializeMutation(() => registerAgent(input)),
    createTask: (input) => serializeMutation(() => createTask(input)),
    leaseTask: (input) => serializeMutation(() => leaseTask(input)),
    settleTask: (input) => serializeMutation(() => settleTask(input)),
    sendMessage: (input) => serializeMutation(() => sendMessage(input)),
    snapshot,
    contextSnapshot,
    restore,
  });
}
