# Architecture Maps

These diagrams show logical authority and data flow. They do not imply separate services or deployments.

## System context

```mermaid
flowchart TD
    U[User / Client] --> I[Intelligence]
    I -->|structured proposal| R[Universal Runtime]
    R --> P[Policy + Approval]
    P -->|attenuated grant| C[Capability Contract]
    C --> X[Constrained Execution Adapter]
    X --> O[Observed Outcome]
    O --> E[Evidence + Artifact Store]
    E --> V[Independent Verification]
    V --> R
    R --> D[Delivery to User]
    R <--> S[(Event Journal + Materialized State)]
    X --> S
    V --> S
```

## Authority boundaries

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted proposal and content zone"]
      M[Model output]
      W[Websites / files / repositories]
      T[Tool results]
    end
    subgraph TrustedControl["Trusted control boundary"]
      R[Runtime]
      P[Policy enforcement]
      A[Exact-action approval]
      G[Grant attenuation]
      B[Budget / lease / fencing]
    end
    subgraph ConstrainedExecution["Constrained execution boundary"]
      C[Capability adapter]
      X[Sandbox / external API]
    end
    subgraph EvidenceBoundary["Evidence and verification"]
      E[Evidence records]
      V[Independent deterministic verifier]
    end
    M --> R
    W --> M
    T --> M
    R --> P
    P <--> A
    P --> G
    G --> B
    B --> C
    C --> X
    X --> E
    E --> V
    V --> R
```

## Work lifecycle

```mermaid
flowchart TD
    I[Intent] --> P[Plan proposal]
    P --> G{Runtime validation and policy}
    G -->|reject / clarify| H[Blocked or request input]
    G -->|accept| Q[Ready work graph]
    Q --> X[Execute eligible steps]
    X --> O[Observe outcomes]
    O --> R[Receipt + evidence]
    R --> D{Completion criteria met?}
    D -->|No, adapt| A[Replan within limits]
    A --> G
    D -->|Yes| V[Verify]
    V -->|Inconclusive| A
    V -->|Fail| F[Fail / repair proposal]
    V -->|Pass| L[Deliver artifacts and proof]
```

## Logical data responsibilities

```mermaid
flowchart LR
    J[Append-only Event Journal] --> S[Materialized Work State]
    J --> A[Artifact and Evidence References]
    A --> O[(Content-addressed Artifact Store)]
    S --> R[Runtime queries]
    O --> V[Verifier / Replay]
```

## Diagram invariants

- Intelligence never connects directly to an execution adapter.
- Every effect passes through trusted policy at the runtime boundary.
- A child grant is a strict subset of its parent's authority.
- Tokens do not replace enforcement at the resource boundary.
- Approval is bound to the exact action, target, parameters/version and expiry.
- Durable state is authoritative across process restarts.
- Event Journal, Materialized State and Artifact Store are separate logical responsibilities, not automatically separate services.
- Material transitions carry receipts linking authority, prior state, outcome and evidence.
- Verification can return PASS, FAIL or INCONCLUSIVE; it is not forced to pass.
- Deterministic verification can be replayed without an LLM.
- Adaptation is bounded by the original user constraints, budget and permissions.
