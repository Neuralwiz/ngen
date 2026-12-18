# Architecture Maps

These diagrams show logical authority and data flow. They do not imply separate services or deployments.

## System context

```mermaid
flowchart TD
    U[User / Client] --> I[Intelligence]
    I -->|structured proposal| R[Universal Runtime]
    R --> P[Policy + Approval]
    P -->|authorized invocation| C[Capability Contract]
    C --> X[Constrained Execution Adapter]
    X --> O[Observed Outcome]
    O --> E[Evidence + Artifact Store]
    E --> V[Verification]
    V --> R
    R --> D[Delivery to User]
    R <--> S[(Durable Work State + Event History)]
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
      A[Approval record]
      B[Budget / lease / fencing]
    end
    subgraph ConstrainedExecution["Constrained execution boundary"]
      C[Capability adapter]
      X[Sandbox / external API]
    end
    subgraph EvidenceBoundary["Evidence and verification"]
      E[Evidence records]
      V[Independent verifier]
    end
    M --> R
    W --> M
    T --> M
    R --> P
    P <--> A
    P --> B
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
    O --> D{Completion criteria met?}
    D -->|No, adapt| A[Replan within limits]
    A --> G
    D -->|Yes| V[Verify evidence]
    V -->|Insufficient| A
    V -->|Verified| L[Deliver artifacts and proof]
```

## Diagram invariants

- Intelligence never connects directly to an execution adapter.
- Every effect passes through policy at the trusted runtime boundary.
- Approval is bound to the exact action and target.
- Durable state is authoritative across process restarts.
- Evidence is recorded before completion is claimed.
- Verification can return insufficient or unknown; it is not forced to pass.
- Adaptation is bounded by the original user constraints, budget and permissions.
