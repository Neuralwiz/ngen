const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const ROLES = new Set(["mission", "scout", "observer", "builder", "red-team", "experimenter", "verifier"]);
const TASK_STATES = new Set(["queued", "leased", "completed", "failed", "inconclusive"]);
const MAX_MESSAGE_BYTES = 32 * 1024;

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
  const locks = new Map();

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
    agents.set(agentId, agent);
    await emit("agent.registered", { agentId, role, capabilities: agent.capabilities, trustDomain });
    return agent;
  }

  async function createTask({ taskId, title, requiredCapabilities = [], dependencies = [], resourceKeys = [], delegatedScope = [] }) {
    assertId(taskId, "taskId");
    if (tasks.has(taskId) || typeof title !== "string" || !title.trim() || title.length > 500) throw new Error("Invalid or duplicate task");
    assertArray(requiredCapabilities, "requiredCapabilities");
    assertArray(dependencies, "dependencies");
    assertArray(resourceKeys, "resourceKeys");
    assertArray(delegatedScope, "delegatedScope");
    if (dependencies.includes(taskId) || dependencies.some((id) => !tasks.has(id))) throw new Error("Task dependencies must already exist and cannot self-reference");
    const task = { taskId, title: title.trim(), requiredCapabilities, dependencies, resourceKeys, delegatedScope, state: "queued", lease: null, result: null };
    tasks.set(taskId, task);
    await emit("agent.task.created", { taskId, title: task.title, requiredCapabilities, dependencies, resourceKeys, delegatedScope });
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
    task.lease = lease;
    task.state = "leased";
    for (const key of task.resourceKeys) locks.set(key, { taskId, leaseId: lease.leaseId, expiresAt: lease.expiresAt });
    await emit("agent.task.leased", { taskId, agentId, leaseId: lease.leaseId, fence: lease.fence, expiresAt: lease.expiresAt, resourceKeys: task.resourceKeys });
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
    task.state = status;
    task.result = Object.freeze({ report, artifactRefs: [...artifactRefs], settledAt: at });
    for (const key of task.resourceKeys) if (locks.get(key)?.leaseId === leaseId) locks.delete(key);
    await emit("agent.task.settled", { taskId, agentId, leaseId, fence, status, report, artifactRefs });
    return Object.freeze({ ...task, lease: null });
  }

  async function sendMessage({ messageId = crypto.randomUUID(), from, to, taskId = null, kind = "handoff", body }) {
    assertId(messageId, "messageId"); assertId(from, "from"); assertId(to, "to");
    if (!agents.has(from) || !agents.has(to) || from === to || (taskId !== null && !tasks.has(taskId))) throw new Error("Invalid agent message route");
    if (typeof kind !== "string" || !ID.test(kind) || typeof body !== "string" || !body.trim() || Buffer.byteLength(body, "utf8") > MAX_MESSAGE_BYTES) {
      throw new TypeError("Invalid or oversized agent message");
    }
    if (messages.has(messageId)) throw new Error("Duplicate agent message");
    messages.add(messageId);
    await emit("agent.message.sent", { messageId, from, to, taskId, kind, body, trust: "untrusted-data" });
    return Object.freeze({ messageId, from, to, taskId, kind, body, trust: "untrusted-data" });
  }

  function snapshot() {
    return Object.freeze({
      agents: [...agents.values()].map((a) => ({ ...a })),
      tasks: [...tasks.values()].map((t) => ({ ...t, lease: t.lease ? { ...t.lease } : null })),
    });
  }

  return Object.freeze({ registerAgent, createTask, leaseTask, settleTask, sendMessage, snapshot });
}
